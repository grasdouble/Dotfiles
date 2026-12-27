import { categories, manifest } from '../../lib/programs/manager.mjs';
import { planOperation } from '../../lib/programs/plan.mjs';
import { resolveReinstallSelection } from '../../lib/programs/reinstall-selection.mjs';
import { canRetry } from './results.mjs';
import { stripControls } from './text.mjs';

const pendingInventory = {
  programs: manifest.programs.map((program) => ({ ...program, installed: null, version: null, appdirOutdated: false })),
  errors: [],
  appdirError: null,
};

/**
 * `loading` is true while the inventory is read; `inventory.installedFormulae` is absent until the first read.
 * `pendingReview` is the operation to plan once it is loaded: `{ operation, ids }`, without ids for a new selection.
 */
export function createState({ showDetails }) {
  return {
    inventory: pendingInventory,
    loading: true,
    pendingReview: null,
    confirmation: null,
    report: null,
    showDetails,
    categoryIndex: 0,
    cursor: 0,
    selected: new Set(),
    query: '',
    filtering: false,
    view: 'catalog',
    message: 'Ready · select programs to install or remove',
  };
}

export function visiblePrograms({ inventory, view, categoryIndex, query }) {
  const category = categories[categoryIndex];
  const normalizedQuery = query.toLowerCase();
  return inventory.programs.filter((program) =>
    (view !== 'installed' || program.installed === true) &&
    (category === 'All' || program.category === category) &&
    `${program.id} ${program.name} ${program.package} ${program.appdirOutdated ? 'appdir changed' : ''}`
      .toLowerCase().includes(normalizedQuery));
}

export function activeProgram(state) {
  const visible = visiblePrograms(state);
  return visible[Math.min(state.cursor, Math.max(0, visible.length - 1))];
}

function scrollBy(scroll, key, { viewport, maxScroll }) {
  const step = key.downArrow ? 1 : key.upArrow ? -1 : key.pageDown ? viewport : key.pageUp ? -viewport : 0;
  return Math.max(0, Math.min(maxScroll, Math.min(scroll, maxScroll) + step));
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

function reduceConfirmation(state, letter, key, scrollArea) {
  const { confirmation } = state;
  if (letter === 'y') return { state, effect: { type: 'execute', confirmation } };
  if (letter === 'n' || key.escape) {
    return { state: { ...state, confirmation: null, message: 'Cancelled · nothing was changed' } };
  }
  return { state: { ...state, confirmation: { ...confirmation, scroll: scrollBy(confirmation.scroll, key, scrollArea) } } };
}

function reduceResults(state, letter, key, scrollArea) {
  const { report } = state;
  if (letter === 'q') return { state, effect: { type: 'exit' } };
  if (key.return || key.escape) return { state: { ...state, report: null } };
  const retry = report.results.filter(canRetry);
  if (letter === 'r' && retry.length) {
    return requestReview(state, { operation: report.operation, ids: retry.map(({ program }) => program.id) });
  }
  return { state: { ...state, report: { ...report, scroll: scrollBy(report.scroll, key, scrollArea) } } };
}

function reduceFilter(state, input, key) {
  if (key.escape || key.return) return { state: { ...state, filtering: false, cursor: 0 } };
  const query = key.backspace || key.delete
    ? [...state.query].slice(0, -1).join('')
    : state.query + stripControls(input);
  return { state: { ...state, query, cursor: 0 } };
}

function selectCategory(state) {
  const category = categories[state.categoryIndex];
  if (state.view !== 'catalog' || category === 'All') {
    return { ...state, message: 'Choose a specific category in the catalog before selecting all its programs.' };
  }
  const ids = state.inventory.programs.filter((program) => program.category === category).map(({ id }) => id);
  return {
    ...state,
    selected: new Set([...state.selected, ...ids]),
    message: `Selected all ${ids.length} programs in ${category}. Press Enter to review the installation.`,
  };
}

/**
 * Applies one key press. Side effects are returned, never run:
 * exit, load (read the inventory) or execute (run a confirmed plan).
 * `scrollArea` is the `{ viewport, maxScroll }` of the confirmation or results screen.
 */
export function reduceKey(state, input, key, scrollArea) {
  // Ink also sets `meta` for a plain Escape.
  if (key.ctrl || (key.meta && !key.escape)) return { state };
  const letter = input.length === 1 ? input.toLowerCase() : '';
  if (state.pendingReview) return reducePendingReview(state, letter, key);
  if (state.confirmation) return reduceConfirmation(state, letter, key, scrollArea);
  if (state.report) return reduceResults(state, letter, key, scrollArea);
  if (state.filtering) return reduceFilter(state, input, key);

  if (letter === 'q' || key.escape) return { state, effect: { type: 'exit' } };
  if (letter === 'u') {
    return state.loading ? { state }
      : { state: { ...state, loading: true, message: 'Inventory refreshed' }, effect: { type: 'load' } };
  }
  if (letter === 'i') return requestReview(state, { operation: 'reinstall' });
  if (letter === 'r' && state.selected.size) return requestReview(state, { operation: 'remove' });
  if (key.return && state.selected.size) return requestReview(state, { operation: 'install' });

  if (letter === '/') return { state: { ...state, filtering: true } };
  if (letter === 'd') return { state: { ...state, showDetails: !state.showDetails } };
  if (letter === 'a') return { state: selectCategory(state) };
  if (key.tab) {
    return { state: { ...state, view: state.view === 'catalog' ? 'installed' : 'catalog', cursor: 0 } };
  }
  if (key.leftArrow || key.rightArrow) {
    const step = key.rightArrow ? 1 : categories.length - 1;
    return { state: { ...state, categoryIndex: (state.categoryIndex + step) % categories.length, cursor: 0 } };
  }
  if (key.upArrow || key.downArrow) {
    const total = Math.max(1, visiblePrograms(state).length);
    const cursor = Math.min(state.cursor, total - 1);
    return { state: { ...state, cursor: (cursor + (key.downArrow ? 1 : total - 1)) % total } };
  }
  if (letter === ' ' || letter === 'x') {
    const active = activeProgram(state);
    if (!active) return { state };
    const selected = new Set(state.selected);
    if (!selected.delete(active.id)) selected.add(active.id);
    return { state: { ...state, selected } };
  }
  return { state };
}

function reinstallRefusal(selected, active) {
  if (selected.size) {
    return 'No selected program is confirmed installed; resolve any Homebrew errors or select an installed program.';
  }
  if (!active) return 'No program is available to reinstall.';
  return active.installed === null
    ? `Cannot determine whether ${active.name} is installed; resolve the Homebrew error and press U.`
    : `${active.name} is not installed; focus an installed program to reinstall it.`;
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
  const cursor = visiblePrograms(next).findIndex(({ id }) => id === activeId);
  if (cursor !== -1) next.cursor = cursor;
  else if (state.pendingReview?.operation === 'reinstall' && !state.pendingReview.ids && !state.selected.size) {
    return { ...next, message: 'The highlighted program is no longer listed; select another one to reinstall it.' };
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
      ? `${retry.length} program(s) failed or did not run and are still selected`
      : 'Operation completed',
  };
}
