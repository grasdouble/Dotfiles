import { packageKey } from '../../lib/programs/homebrew-info.mjs';
import { manifest } from '../../lib/programs/manager.mjs';
import { inventoryErrors } from './program-status.mjs';
import { canRetry } from './results.mjs';
import { reviewOperation } from './review.mjs';
import { activeProgram, visiblePrograms } from './selectors.mjs';

const pendingInventory = {
  programs: manifest.programs.map((program) => ({ ...program, installed: null, version: null, appdirOutdated: false })),
  errors: [],
  appdirError: null,
  outdatedError: null,
};

/**
 * `loading` is true while the inventory is read; `inventory.installedFormulae` is absent until the first read.
 * `outdated` is pending, loading or ready; the versions themselves are merged into `inventory.programs`.
 * `metadata` maps program ids to descriptions and homepages already read; `homepageRequest` is the id to open next.
 * `overlay` is a `{ name, scroll, cursor }` screen above the catalog, see `view.mjs`.
 * `drift` is null while the drift report loads, then `{ report }` or `{ error }`.
 * `pendingReview` is the operation to plan once it is loaded: `{ operation, ids }`, without ids for a new selection.
 * `confirmation` holds a `plan` or a maintenance `task`; `report` is the outcome of either.
 */
export function createState() {
  return {
    inventory: pendingInventory,
    loading: true,
    outdated: 'pending',
    metadata: new Map(),
    homepageRequest: null,
    drift: null,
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

/** Changed statuses can change the list; keep the cursor on the same program and close what no longer applies. */
function withInventory(state, inventory) {
  const activeId = activeProgram(state)?.id;
  const next = { ...state, inventory };
  const cursor = visiblePrograms(next).findIndex(({ id }) => id === activeId);
  if (cursor !== -1) next.cursor = cursor;
  if (state.overlay?.name === 'error' && !inventoryErrors(inventory).length) next.overlay = null;
  if (state.overlay?.name === 'details' && !activeProgram(next)) next.overlay = null;
  return next;
}

/** Applies a loaded inventory, then opens the review that was waiting for it. */
export function applyInventory(state, inventory) {
  const { pendingReview } = state;
  const outdatedById = new Map(state.inventory.programs.map(({ id, outdated }) => [id, outdated]));
  const programs = inventory.programs.map((program) => ({
    ...program, outdated: program.installed ? outdatedById.get(program.id) ?? null : null,
  }));
  const activeId = activeProgram(state)?.id;
  const next = {
    ...withInventory(state, { ...inventory, programs, outdatedError: state.inventory.outdatedError }),
    loading: false,
    pendingReview: null,
  };
  if (!pendingReview) return next;
  const usesHighlighted = ['reinstall', 'upgrade'].includes(pendingReview.operation)
    && !pendingReview.ids && !state.selected.size;
  if (usesHighlighted && activeProgram(next)?.id !== activeId) {
    return { ...next, message: 'The highlighted program is no longer listed' };
  }
  return reviewOperation(next, pendingReview);
}

/** Adds the available versions. A confirmation keeps the plan it was opened with. */
export function applyOutdated(state, { versions, error }) {
  const programs = state.inventory.programs.map((program) => ({
    ...program, outdated: program.installed ? versions.get(packageKey(program)) ?? null : null,
  }));
  return { ...withInventory(state, { ...state.inventory, programs, outdatedError: error }), outdated: 'ready' };
}

/** Stores what was read about a program, and returns its homepage in `open` when the user asked for it. */
export function applyMetadata(state, id, metadata) {
  const next = { ...state, metadata: new Map(state.metadata).set(id, metadata) };
  if (state.homepageRequest !== id) return { state: next };
  return openHomepage({ ...next, homepageRequest: null }, metadata);
}

export function openHomepage(state, { homepage, unavailable }) {
  return homepage
    ? { state: { ...state, message: `Opening ${homepage}` }, open: homepage }
    : { state: { ...state, message: `No homepage: ${unavailable ?? 'Homebrew has none'}` } };
}

function forgetOutdated(inventory) {
  return { ...inventory, outdatedError: null, programs: inventory.programs.map((program) => ({ ...program, outdated: null })) };
}

/** Forgets everything Homebrew reported and could report differently now. */
export function refresh(state) {
  const metadata = new Map([...state.metadata].filter(([, { unavailable }]) => !unavailable));
  return { ...state, metadata, loading: true, outdated: 'pending' };
}

/** Shows a finished batch while its inventory is refreshed. Failed and not-run programs stay selected. */
export function showResults(state, { operation }, report) {
  const retry = report.results.filter(canRetry);
  return {
    ...refresh(state),
    confirmation: null,
    overlay: null,
    inventory: forgetOutdated(state.inventory),
    report: { ...report, operation, scroll: 0 },
    selected: new Set(retry.map(({ program }) => program.id)),
    message: retry.length
      ? `${retry.length} failed or not run · still selected`
      : 'Operation completed',
  };
}

/** Shows a finished maintenance task. It can have changed tools, so the inventory is refreshed too. */
export function showTaskReport(state, task, report) {
  return {
    ...refresh(state),
    confirmation: null,
    overlay: null,
    report: { ...report, task, scroll: 0 },
    message: `${task.name} ${report.failed ? 'failed' : 'finished'}`,
  };
}
