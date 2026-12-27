import { categories } from '../../lib/programs/manager.mjs';
import { windowStart } from './layout.mjs';
import { menuEntries, profiles } from './menus.mjs';
import { inventoryErrors, isLoaded } from './program-status.mjs';
import { canRetry } from './results.mjs';
import { reviewOperation } from './review.mjs';
import { activeProgram, upgradeCandidates, views, visiblePrograms } from './selectors.mjs';
import { openHomepage, refresh } from './state.mjs';
import { stripControls } from './text.mjs';

/** Moves an index by the pressed navigation key and keeps it between 0 and `last`. */
function navigate(index, input, key, { page, last }) {
  const letter = input.toLowerCase();
  let next = index;
  if (key.downArrow || letter === 'j') next += 1;
  else if (key.upArrow || letter === 'k') next -= 1;
  else if (key.pageDown) next += page;
  else if (key.pageUp) next -= page;
  else if (key.home || input === 'g') next = 0;
  else if (key.end || input === 'G') next = last;
  return Math.max(0, Math.min(last, next));
}

function scroll(target, input, key, { viewport, maxScroll }) {
  const current = Math.min(target.scroll, maxScroll);
  return { ...target, scroll: navigate(current, input, key, { page: viewport, last: maxScroll }) };
}

const openOverlay = (state, name) => ({ ...state, overlay: { name, scroll: 0, cursor: 0 } });

/** Tasks that change the system are confirmed first; the others run at once. */
function startTask(state, task) {
  const confirmation = { task, scroll: 0 };
  const next = { ...state, overlay: null };
  return task.confirm ? { state: { ...next, confirmation } } : { state: next, effect: { type: 'execute', confirmation } };
}

function requestHomepage(state) {
  const active = activeProgram(state);
  if (!active || !isLoaded(state.inventory)) return { state };
  const metadata = state.metadata.get(active.id);
  if (!metadata) return { state: { ...state, homepageRequest: active.id, message: `Looking up the homepage of ${active.name}…` } };
  const { state: next, open } = openHomepage(state, metadata);
  return { state: next, effect: open ? { type: 'open', url: open } : undefined };
}

/** Plans the operation once a fresh inventory is available, reusing a load already in progress. */
function requestReview(state, pendingReview) {
  const next = { ...state, pendingReview, loading: true };
  return state.loading ? { state: next } : { state: next, effect: { type: 'load' } };
}

function reducePendingReview(state, letter, key) {
  if (letter === 'q') return { state, effect: { type: 'exit' } };
  if (letter === 'n' || key.escape) return { state: { ...state, pendingReview: null, message: 'Cancelled · nothing was changed' } };
  return { state };
}

function reduceConfirmation(state, input, letter, key, layout) {
  const { confirmation } = state;
  if (letter === 'y') return { state, effect: { type: 'execute', confirmation } };
  if (letter === 'n' || key.escape) {
    return { state: { ...state, confirmation: null, message: 'Cancelled · nothing was changed' } };
  }
  return { state: { ...state, confirmation: scroll(confirmation, input, key, layout) } };
}

function reduceResults(state, input, letter, key, layout) {
  const { report } = state;
  if (letter === 'q') return { state, effect: { type: 'exit' } };
  if (key.return || key.escape) return { state: { ...state, report: null } };
  if (report.task) {
    if (letter === 'r' && report.failed) return startTask({ ...state, report: null }, report.task);
    return { state: { ...state, report: scroll(report, input, key, layout) } };
  }
  const retry = report.results.filter(canRetry);
  if (letter === 'r' && retry.length) {
    return requestReview(state, { operation: report.operation, ids: retry.map(({ program }) => program.id) });
  }
  return { state: { ...state, report: scroll(report, input, key, layout) } };
}

/** Selects programs and lists the selection; the usual keys then review it. */
function showSelection(state, programs, source) {
  return {
    ...state,
    overlay: null,
    selected: new Set([...state.selected, ...programs.map(({ id }) => id)]),
    view: 'selected',
    categoryIndex: 0,
    query: '',
    cursor: 0,
    message: `Selected ${programs.length} missing from ${source} · Enter installs`,
  };
}

function chooseProfile(state) {
  const profile = profiles(state)[state.overlay.cursor];
  if (!profile || !isLoaded(state.inventory)) return { state };
  if (!profile.missing.length) {
    const message = profile.unknown.length ? `${profile.name}: some states are unknown` : `${profile.name} is fully installed`;
    return { state: { ...state, overlay: null, message } };
  }
  return { state: showSelection(state, profile.missing, profile.name) };
}

function chooseMenuEntry(state) {
  const { id, task } = menuEntries[state.overlay.cursor];
  if (id === 'drift') return { state: { ...openOverlay(state, 'drift'), drift: null }, effect: { type: 'drift' } };
  return startTask(state, task);
}

const menus = {
  profiles: { count: (state) => profiles(state).length, choose: chooseProfile },
  menu: { count: () => menuEntries.length, choose: chooseMenuEntry },
};
const overlayKeys = { help: '?', details: 'd', error: 'e', profiles: 'p', menu: 'm' };

function reduceOverlay(state, input, letter, key, layout) {
  const { overlay, drift } = state;
  const menu = menus[overlay.name];
  if (letter === 'q') return { state, effect: { type: 'exit' } };
  if (key.return && menu) return menu.choose(state);
  if (key.escape || key.return || letter === overlayKeys[overlay.name]) return { state: { ...state, overlay: null } };
  if (letter === 'h' && overlay.name === 'details') return requestHomepage(state);
  if (letter === 'a' && overlay.name === 'drift' && drift?.report?.missing.length) {
    return { state: showSelection(state, drift.report.missing, 'the catalog') };
  }
  if (menu) {
    const last = menu.count(state) - 1;
    return { state: { ...state, overlay: { ...overlay, cursor: navigate(overlay.cursor, input, key, { page: last, last }) } } };
  }
  return { state: { ...state, overlay: scroll(overlay, input, key, layout) } };
}

function reduceFilter(state, input, key) {
  if (key.escape) return { state: { ...state, filtering: false, query: '', cursor: 0 } };
  if (key.return) return { state: { ...state, filtering: false, cursor: 0 } };
  const query = key.backspace || key.delete
    ? [...state.query].slice(0, -1).join('')
    : state.query + stripControls(input);
  return { state: { ...state, query, cursor: 0 } };
}

function selectPrograms(state, programs, label) {
  if (!programs.length) return { ...state, message: 'No program to select' };
  return {
    ...state,
    selected: new Set([...state.selected, ...programs.map(({ id }) => id)]),
    message: `Selected ${programs.length} programs · ${label}`,
  };
}

/** Selects a whole category of the catalog, or the programs listed by a status view. */
function selectAll(state) {
  const category = categories[state.categoryIndex];
  if (state.view === 'selected') return { ...state, message: 'These programs are already selected' };
  if (state.view !== 'catalog') return selectPrograms(state, visiblePrograms(state), 'listed');
  if (category === 'All') return { ...state, message: 'Choose a category with ←→ first.' };
  return selectPrograms(state, state.inventory.programs.filter((program) => program.category === category), category);
}

function clearNext(state) {
  if (state.query) return { ...state, query: '', cursor: 0, message: 'Filter cleared' };
  if (state.selected.size) return { ...state, selected: new Set(), message: 'Selection cleared' };
  return { ...state, message: 'Press Q to quit.' };
}

function reduceCatalog(state, input, letter, key, layout) {
  if (letter === 'q') return { state, effect: { type: 'exit' } };
  if (key.escape) return { state: clearNext(state) };
  if (letter === 'u') {
    return state.loading ? { state } : { state: { ...refresh(state), message: 'Inventory refreshed' }, effect: { type: 'load' } };
  }
  if (letter === 'i') return requestReview(state, { operation: 'reinstall' });
  if (letter === 'o') {
    // Without a known update there is nothing to review, so Homebrew is not asked again.
    return upgradeCandidates(state).programs.length
      ? requestReview(state, { operation: 'upgrade' }) : { state: reviewOperation(state, { operation: 'upgrade' }) };
  }
  if (letter === 'h') return requestHomepage(state);
  if (letter === 'p') return { state: openOverlay(state, 'profiles') };
  if (letter === 'm') return { state: openOverlay(state, 'menu') };
  if (key.return || letter === 'r') {
    if (state.selected.size) return requestReview(state, { operation: key.return ? 'install' : 'remove' });
    return { state: { ...state, message: `Nothing selected · Space selects, then ${key.return ? 'Enter installs' : 'R removes'}` } };
  }

  if (letter === '?') return { state: openOverlay(state, 'help') };
  if (letter === 'e' && inventoryErrors(state.inventory).length) {
    return { state: openOverlay(state, 'error') };
  }
  if (letter === 'd') {
    if (layout.canShowDetails) return { state: { ...state, showDetails: !state.showDetails } };
    return activeProgram(state) ? { state: openOverlay(state, 'details') } : { state };
  }
  if (letter === '/') return { state: { ...state, filtering: true } };
  if (letter === 'a') return { state: selectAll(state) };
  if (letter === 'c') return { state: { ...state, selected: new Set(), message: 'Selection cleared' } };
  if (letter === 's') return { state: { ...state, view: 'selected', categoryIndex: 0, query: '', cursor: 0 } };
  if (key.tab) {
    const step = key.shift ? views.length - 1 : 1;
    return { state: { ...state, view: views[(views.indexOf(state.view) + step) % views.length], cursor: 0 } };
  }
  if (key.leftArrow || key.rightArrow) {
    const step = key.rightArrow ? 1 : categories.length - 1;
    return { state: { ...state, categoryIndex: (state.categoryIndex + step) % categories.length, cursor: 0 } };
  }
  const active = activeProgram(state);
  if (!active) return { state };
  if (letter === ' ' || letter === 'x') {
    const selected = new Set(state.selected);
    if (!selected.delete(active.id)) selected.add(active.id);
    return { state: { ...state, selected } };
  }
  const last = visiblePrograms(state).length - 1;
  const current = Math.min(state.cursor, last);
  // Single steps wrap around; pages stop at the ends.
  let cursor = navigate(current, input, key, { page: layout.viewport, last });
  if (cursor === current && (key.downArrow || letter === 'j')) cursor = 0;
  else if (cursor === current && (key.upArrow || letter === 'k')) cursor = last;
  return { state: { ...state, cursor } };
}

function followCursor(state, { viewport }) {
  const total = visiblePrograms(state).length;
  const cursor = Math.min(state.cursor, Math.max(0, total - 1));
  const homepageRequest = visiblePrograms(state)[cursor]?.id === state.homepageRequest ? state.homepageRequest : null;
  return { ...state, cursor, homepageRequest, top: windowStart({ top: state.top, cursor, total, viewport }) };
}

/**
 * Applies one key press. Side effects are returned, never run:
 * exit, load (read the inventory), drift (read the drift report), open (a homepage),
 * or execute (run the plan or task of `effect.confirmation`).
 * `layout` belongs to the current view: a scrollable screen or the catalog.
 */
export function reduceKey(state, input, key, { tooSmall, layout }) {
  // Ink also sets `meta` for a plain Escape.
  if (key.ctrl || (key.meta && !key.escape)) return { state };
  const letter = input.length === 1 ? input.toLowerCase() : '';
  // Nothing may be confirmed or changed while it cannot be seen.
  if (tooSmall) return letter === 'q' && !state.filtering ? { state, effect: { type: 'exit' } } : { state };
  if (state.pendingReview) return reducePendingReview(state, letter, key);
  if (state.confirmation) return reduceConfirmation(state, input, letter, key, layout);
  if (state.report) return reduceResults(state, input, letter, key, layout);
  if (state.overlay) return reduceOverlay(state, input, letter, key, layout);
  const result = state.filtering ? reduceFilter(state, input, key) : reduceCatalog(state, input, letter, key, layout);
  return { ...result, state: followCursor(result.state, layout) };
}
