import { categories } from '../../lib/programs/manager.mjs';
import { planOperation } from '../../lib/programs/plan.mjs';
import { resolveReinstallSelection } from '../../lib/programs/reinstall-selection.mjs';
import { stripControls } from './text.mjs';

export function createState({ inventory, showDetails }) {
  return {
    inventory,
    showDetails,
    categoryIndex: 0,
    cursor: 0,
    selected: new Set(),
    query: '',
    filtering: false,
    view: 'catalog',
    message: 'Ready · select programs to install or remove',
    confirmation: null,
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

function reduceConfirmation(state, letter, key, { viewport, maxScroll }) {
  if (letter === 'y') return { state, effect: { type: 'execute', confirmation: state.confirmation } };
  if (letter === 'n' || key.escape) {
    return { state: { ...state, confirmation: null, message: 'Cancelled · nothing was changed' } };
  }
  const step = key.downArrow ? 1 : key.upArrow ? -1 : key.pageDown ? viewport : key.pageUp ? -viewport : 0;
  if (!step) return { state };
  const scroll = Math.max(0, Math.min(maxScroll, Math.min(state.confirmation.scroll, maxScroll) + step));
  return { state: { ...state, confirmation: { ...state.confirmation, scroll } } };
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
 * exit, refresh, review (plan an operation) or execute (run a confirmed plan).
 * `scrollArea` is the confirmation's `{ viewport, maxScroll }`.
 */
export function reduceKey(state, input, key, scrollArea) {
  // Ink also sets `meta` for a plain Escape.
  if (key.ctrl || (key.meta && !key.escape)) return { state };
  const letter = input.length === 1 ? input.toLowerCase() : '';
  if (state.confirmation) return reduceConfirmation(state, letter, key, scrollArea);
  if (state.filtering) return reduceFilter(state, input, key);

  if (letter === 'q' || key.escape) return { state, effect: { type: 'exit' } };
  if (letter === 'u') return { state, effect: { type: 'refresh' } };
  if (letter === 'i') return { state, effect: { type: 'review', operation: 'reinstall' } };
  if (letter === 'r' && state.selected.size) return { state, effect: { type: 'review', operation: 'remove' } };
  if (key.return && state.selected.size) return { state, effect: { type: 'review', operation: 'install' } };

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

/** Plans an operation from a fresh inventory and asks for confirmation. */
export function reviewOperation(state, operation, inventory) {
  // Resolve the focused program before the fresh inventory can move the cursor to another one.
  const activeId = activeProgram(state)?.id;
  const refreshed = { ...state, inventory };
  let programs = inventory.programs.filter(({ id }) => state.selected.has(id));
  let ignored = 0;
  if (operation === 'reinstall') {
    const active = inventory.programs.find(({ id }) => id === activeId);
    const resolved = resolveReinstallSelection(state.selected, active, inventory.programs);
    if (!resolved.programs.length) return { ...refreshed, message: reinstallRefusal(state.selected, active) };
    programs = resolved.programs;
    ignored = resolved.skipped;
  }
  return { ...refreshed, confirmation: { plan: planOperation(operation, programs, inventory), ignored, scroll: 0 } };
}

const operationNames = { install: 'Installation', reinstall: 'Reinstallation', remove: 'Removal' };

export function finishOperation(state, { plan, ignored }, failures, inventory) {
  const name = operationNames[plan.operation];
  const message = failures.length
    ? `${name} failed for ${failures.map(({ program, reason }) => `${program.name} (${reason})`).join(', ')}`
    : `${name} completed${ignored ? ` · skipped ${ignored} selection(s) not confirmed installed` : ''}`;
  return { ...state, inventory, message, confirmation: null, selected: new Set() };
}
