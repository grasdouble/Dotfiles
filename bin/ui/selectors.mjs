import { categories } from '../../lib/programs/manager.mjs';
import { isLoaded, needsAttention } from './program-status.mjs';

const viewFilters = {
  catalog: () => true,
  available: (program) => program.installed === false,
  installed: (program) => program.installed === true,
  attention: (program, { inventory }) => isLoaded(inventory) && needsAttention(program),
  selected: (program, { selected }) => selected.has(program.id),
};
export const views = Object.keys(viewFilters);

export function visiblePrograms(state) {
  const { inventory, view, categoryIndex, query } = state;
  const category = categories[categoryIndex];
  const normalizedQuery = query.toLowerCase();
  return inventory.programs.filter((program) =>
    viewFilters[view](program, state) &&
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

/** Programs an upgrade would apply to: the outdated ones of the selection, or the highlighted one. */
export function upgradeCandidates(state) {
  const { inventory, selected } = state;
  const candidates = selected.size
    ? inventory.programs.filter(({ id }) => selected.has(id))
    : [activeProgram(state)].filter(Boolean);
  const programs = candidates.filter(({ outdated }) => outdated);
  return { programs, skipped: candidates.length - programs.length };
}
