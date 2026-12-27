import { bundledFormula, applyNeovimRecipe, describeNeovimRecipe } from './neovim/recipe.mjs';
import { applyOmpRecipe, describeOmpRecipe } from './omp/recipe.mjs';
import { applyColimaRecipe, bundledFormulae, describeColimaRecipe } from './colima/recipe.mjs';

export const recipes = {
  'neovim-stack': { bundle: [bundledFormula], apply: applyNeovimRecipe, describe: describeNeovimRecipe },
  'omp-config': { bundle: [], apply: applyOmpRecipe, describe: describeOmpRecipe },
  'colima-stack': { bundle: bundledFormulae, apply: applyColimaRecipe, describe: describeColimaRecipe },
};

function brewArgs(program, action) {
  const kindFlag = program.kind === 'cask' ? '--cask' : '--formula';
  if (action === 'remove') return ['uninstall', kindFlag, program.package];
  return [action, kindFlag, ...(program.appdir ? [`--appdir=${program.appdir}`] : []), program.package];
}

/**
 * Status of a plan step:
 * - run: Homebrew runs `args`, then the recipe, then `staleApps` are deleted.
 * - installed / absent: Homebrew has nothing to do for the program, but its recipe still runs.
 * - unknown / not-reinstallable: nothing runs; the step is reported as a failure.
 */
function stepStatus(operation, entry) {
  if (typeof entry?.installed !== 'boolean') return 'unknown';
  if (operation === 'install' && entry.installed && !entry.appdirOutdated) return 'installed';
  if (['reinstall', 'upgrade'].includes(operation) && !entry.installed) return 'not-reinstallable';
  if (operation === 'remove' && !entry.installed) return 'absent';
  return 'run';
}

/** Decides everything an operation will do. `executePlan` runs the result; `describePlan` displays it. */
export function planOperation(operation, programs, { programs: entries, installedFormulae }) {
  const entryById = new Map(entries.map((entry) => [entry.id, entry]));
  const steps = programs.map((program) => {
    const entry = entryById.get(program.id);
    const status = stepStatus(operation, entry);
    const relocate = status === 'run' && operation !== 'remove' && entry.appdirOutdated;
    const action = relocate ? 'reinstall' : operation;
    // Homebrew upgrades only the package; the bundle and configuration of its recipe stay as they are.
    const hasRecipe = !['unknown', 'not-reinstallable'].includes(status) && action !== 'upgrade';
    const recipe = hasRecipe ? recipes[program.recipe] : undefined;
    const bundle = recipe?.bundle ?? [];
    return {
      program,
      status,
      action,
      args: status === 'run' ? brewArgs(program, action) : null,
      recipe,
      packages: action === 'remove' ? bundle.filter((name) => installedFormulae?.has(name)) : bundle,
      versions: operation === 'upgrade' ? entry?.outdated ?? null : null,
      staleApps: relocate ? entry.outdatedAppTargets ?? [] : [],
    };
  });
  return { operation, steps };
}

function stepLabel({ status, action, staleApps, versions }) {
  if (status === 'unknown') return 'cannot run: installed state is unknown';
  if (status === 'not-reinstallable') return 'cannot run: not installed';
  if (status === 'installed') return 'already installed';
  if (status === 'absent') return 'not installed';
  const change = versions ? ` ${versions.installed} → ${versions.available}` : '';
  return `${staleApps.length ? 'reinstall in the new location' : action}${change}`;
}

/** One heading per program followed by every command, file change and deletion of its step. */
export function describePlan({ steps }, { root }) {
  return steps.flatMap((step) => {
    const removing = step.action === 'remove';
    const details = [
      ...(step.args ? [{ text: `run: brew ${step.args.join(' ')}`, destructive: removing }] : []),
      ...(step.recipe?.describe(step.action, { root, packages: step.packages }) ?? [])
        .map((text) => ({ text, destructive: removing })),
      ...step.staleApps.map((target) => ({
        text: `DELETE after a successful reinstall: ${target}`,
        destructive: true,
      })),
    ];
    return [
      { text: `${step.program.name} · ${stepLabel(step)}`, heading: true },
      ...(details.length ? details : [{ text: 'nothing to do' }]),
    ];
  });
}

export function summarizePlan({ steps }) {
  const packages = { install: 0, reinstall: 0, upgrade: 0, remove: 0 };
  let deletions = 0;
  let blocked = 0;
  for (const step of steps) {
    if (step.args) packages[step.action] += 1;
    packages[step.action === 'remove' ? 'remove' : 'install'] += step.packages.length;
    deletions += step.staleApps.length;
    if (['unknown', 'not-reinstallable'].includes(step.status)) blocked += 1;
  }
  return { ...packages, deletions, blocked };
}
