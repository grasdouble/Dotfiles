import { planOperation } from '../../lib/programs/plan.mjs';
import { resolveReinstallSelection } from '../../lib/programs/reinstall-selection.mjs';
import { activeProgram, upgradeCandidates } from './selectors.mjs';

function reinstallRefusal(selected, active) {
  if (selected.size) {
    return 'No selected program is confirmed installed';
  }
  if (!active) return 'No program to reinstall';
  return active.installed === null
    ? `${active.name}: installed state unknown · see E error`
    : `${active.name} is not installed`;
}

function upgradeRefusal({ outdated, selected }, active) {
  if (outdated !== 'ready') return 'Still checking for updates; try again in a moment';
  if (selected.size) return 'No selected program is outdated';
  return active ? `${active.name} has no known update` : 'No program to upgrade';
}

/** A failed reinstall or upgrade can leave a program uninstalled; retrying it must then install it. */
function planRetry(operation, programs, inventory) {
  if (!['reinstall', 'upgrade'].includes(operation)) return planOperation(operation, programs, inventory);
  return {
    operation,
    steps: programs.flatMap((program) =>
      planOperation(program.installed === false ? 'install' : operation, [program], inventory).steps),
  };
}

/** Opens the confirmation of `{ operation, ids }`, or explains why there is nothing to confirm. */
export function reviewOperation(state, { operation, ids }) {
  const { inventory, selected } = state;
  const active = activeProgram(state);
  const confirm = (plan, ignored = 0) => ({
    ...state, report: null, confirmation: { plan, ignored, appdirError: inventory.appdirError, scroll: 0 },
  });
  if (ids) return confirm(planRetry(operation, inventory.programs.filter(({ id }) => ids.includes(id)), inventory));
  if (operation === 'upgrade') {
    const { programs, skipped } = upgradeCandidates(state);
    return programs.length
      ? confirm(planOperation(operation, programs, inventory), skipped)
      : { ...state, message: upgradeRefusal(state, active) };
  }
  if (operation === 'reinstall') {
    const { programs, skipped } = resolveReinstallSelection(selected, active, inventory.programs);
    return programs.length
      ? confirm(planOperation(operation, programs, inventory), skipped)
      : { ...state, message: reinstallRefusal(selected, active) };
  }
  return confirm(planOperation(operation, inventory.programs.filter(({ id }) => selected.has(id)), inventory));
}
