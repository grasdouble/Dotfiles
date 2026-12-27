import { categories, manifest } from '../../lib/programs/manager.mjs';
import { planOperation } from '../../lib/programs/plan.mjs';
import { resolveReinstallSelection } from '../../lib/programs/reinstall-selection.mjs';
import { windowStart } from './layout.mjs';
import { inventoryErrors } from './program-status.mjs';
import { canRetry } from './results.mjs';
import { stripControls } from './text.mjs';

export const views = ['catalog', 'installed', 'selected'];

const pendingInventory = {
  programs: manifest.programs.map((program) => ({ ...program, installed: null, version: null, appdirOutdated: false })),
  errors: [],
  appdirError: null,
};

/**
 * `loading` is true while the inventory is read; `inventory.installedFormulae` is absent until the first read.
 * `overlay` is a `{ name, scroll }` screen above the catalog: help, details or error.
 * `pendingReview` is the operation to plan once it is loaded: `{ operation, ids }`, without ids for a new selection.
 */
export function createState() {
  return {
    inventory: pendingInventory,
    loading: true,
    pendingReview: null,
    confirmation: null,
    report: null,
    overlay: null,
    showDetails: true,
    categoryIndex: 0,
    cursor: 0,
    top: 0,
    selected: new Set(),
    query: '',
    filtering: false,
    view: 'catalog',
    message: 'Press Space to select programs, then Enter to install.',
  };
}

export function visiblePrograms({ inventory, view, categoryIndex, query, selected }) {
  const category = categories[categoryIndex];
  const normalizedQuery = query.toLowerCase();
  return inventory.programs.filter((program) =>
    (view !== 'installed' || program.installed === true) &&
    (view !== 'selected' || selected.has(program.id)) &&
    (category === 'All' || program.category === category) &&
    `${program.id} ${program.name} ${program.package} ${program.appdirOutdated ? 'appdir changed' : ''}`
      .toLowerCase().includes(normalizedQuery));
}

export function hiddenSelectionCount(state) {
  return state.selected.size - visiblePrograms(state).filter(({ id }) => state.selected.has(id)).length;
}

export function activeProgram(state) {
  const visible = visiblePrograms(state);
  return visible[Math.min(state.cursor, Math.max(0, visible.length - 1))];
}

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
  const retry = report.results.filter(canRetry);
  if (letter === 'r' && retry.length) {
    return requestReview(state, { operation: report.operation, ids: retry.map(({ program }) => program.id) });
  }
  return { state: { ...state, report: scroll(report, input, key, layout) } };
}

const overlayKeys = { help: '?', details: 'd', error: 'e' };

function reduceOverlay(state, input, letter, key, layout) {
  const { overlay } = state;
  if (letter === 'q') return { state, effect: { type: 'exit' } };
  if (key.escape || key.return || letter === overlayKeys[overlay.name]) return { state: { ...state, overlay: null } };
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

function selectCategory(state) {
  const category = categories[state.categoryIndex];
  if (state.view !== 'catalog' || category === 'All') {
    return { ...state, message: 'Choose a category with ←→ in the catalog view first.' };
  }
  const ids = state.inventory.programs.filter((program) => program.category === category).map(({ id }) => id);
  return {
    ...state,
    selected: new Set([...state.selected, ...ids]),
    message: `Selected all ${ids.length} programs in ${category}`,
  };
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
    return state.loading ? { state }
      : { state: { ...state, loading: true, message: 'Inventory refreshed' }, effect: { type: 'load' } };
  }
  if (letter === 'i') return requestReview(state, { operation: 'reinstall' });
  if (key.return || letter === 'r') {
    if (state.selected.size) return requestReview(state, { operation: key.return ? 'install' : 'remove' });
    return { state: { ...state, message: `Nothing selected · Space selects, then ${key.return ? 'Enter installs' : 'R removes'}` } };
  }

  if (letter === '?') return { state: { ...state, overlay: { name: 'help', scroll: 0 } } };
  if (letter === 'e' && inventoryErrors(state.inventory).length) {
    return { state: { ...state, overlay: { name: 'error', scroll: 0 } } };
  }
  if (letter === 'd') {
    if (layout.canShowDetails) return { state: { ...state, showDetails: !state.showDetails } };
    return activeProgram(state) ? { state: { ...state, overlay: { name: 'details', scroll: 0 } } } : { state };
  }
  if (letter === '/') return { state: { ...state, filtering: true } };
  if (letter === 'a') return { state: selectCategory(state) };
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
  return { ...state, cursor, top: windowStart({ top: state.top, cursor, total, viewport }) };
}

/**
 * Applies one key press. Side effects are returned, never run:
 * exit, load (read the inventory) or execute (run a confirmed plan).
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

function reinstallRefusal(selected, active) {
  if (selected.size) {
    return 'No selected program is confirmed installed';
  }
  if (!active) return 'No program to reinstall';
  return active.installed === null
    ? `${active.name}: installed state unknown · see E error`
    : `${active.name} is not installed`;
}

/** A failed reinstall can leave a program uninstalled; retrying it must then install it. */
function planRetry(operation, programs, inventory) {
  if (operation !== 'reinstall') return planOperation(operation, programs, inventory);
  return {
    operation,
    steps: programs.flatMap((program) =>
      planOperation(program.installed === false ? 'install' : 'reinstall', [program], inventory).steps),
  };
}

function reviewOperation(state, { operation, ids }) {
  const { inventory } = state;
  const confirm = (plan, ignored = 0) => ({
    ...state, report: null, confirmation: { plan, ignored, appdirError: inventory.appdirError, scroll: 0 },
  });
  if (ids) return confirm(planRetry(operation, inventory.programs.filter(({ id }) => ids.includes(id)), inventory));
  if (operation === 'reinstall') {
    const active = activeProgram(state);
    const { programs, skipped } = resolveReinstallSelection(state.selected, active, inventory.programs);
    return programs.length
      ? confirm(planOperation(operation, programs, inventory), skipped)
      : { ...state, message: reinstallRefusal(state.selected, active) };
  }
  return confirm(planOperation(operation, inventory.programs.filter(({ id }) => state.selected.has(id)), inventory));
}

/** Applies a loaded inventory, then opens the review that was waiting for it. */
export function applyInventory(state, inventory) {
  // The fresh inventory can change the Installed view; keep the cursor on the same program.
  const activeId = activeProgram(state)?.id;
  const next = { ...state, inventory, loading: false, pendingReview: null };
  if (state.overlay?.name === 'error' && !inventoryErrors(inventory).length) next.overlay = null;
  if (state.overlay?.name === 'details' && !activeProgram(next)) next.overlay = null;
  const cursor = visiblePrograms(next).findIndex(({ id }) => id === activeId);
  if (cursor !== -1) next.cursor = cursor;
  else if (state.pendingReview?.operation === 'reinstall' && !state.pendingReview.ids && !state.selected.size) {
    return { ...next, message: 'The highlighted program is no longer listed' };
  }
  return state.pendingReview ? reviewOperation(next, state.pendingReview) : next;
}

/** Shows a finished batch while its inventory is refreshed. Failed and not-run programs stay selected. */
export function showResults(state, { operation }, report) {
  const retry = report.results.filter(canRetry);
  return {
    ...state,
    confirmation: null,
    loading: true,
    report: { ...report, operation, scroll: 0 },
    selected: new Set(retry.map(({ program }) => program.id)),
    message: retry.length
      ? `${retry.length} failed or not run · still selected`
      : 'Operation completed',
  };
}
