import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { describePlan, planOperation, recipes } from './plan.mjs';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const recipeLabels = JSON.parse(fs.readFileSync(path.join(root, 'config/programs/recipes.json'), 'utf8'));

function loadManifest() {
  const index = JSON.parse(fs.readFileSync(path.join(root, 'config/programs.json'), 'utf8'));
  if (index.version !== 1 || !Array.isArray(index.categories)) throw new Error('Invalid programs catalog index');
  const catalogDirectory = path.join(root, 'config/programs/catalog');
  const seenCategories = new Set();
  const programs = index.categories.flatMap(({ file, name }) => {
    if (typeof name !== 'string' || seenCategories.has(name) || !/^[a-z0-9]+(?:-[a-z0-9]+)*\.json$/.test(file)) {
      throw new Error(`Invalid catalog category entry: ${file}`);
    }
    seenCategories.add(name);
    const catalog = JSON.parse(fs.readFileSync(path.join(catalogDirectory, file), 'utf8'));
    if (!catalog || Array.isArray(catalog) || !Array.isArray(catalog.cask) || !Array.isArray(catalog.formula)) {
      throw new Error(`Invalid category catalog: ${file}`);
    }
    for (const kind of ['cask', 'formula']) {
      if (catalog[kind].some((entry) => !entry || typeof entry !== 'object' || Array.isArray(entry))) {
        throw new Error(`Invalid ${kind} entries in category catalog: ${file}`);
      }
    }
    return [
      ...catalog.cask.map((entry) => ({ ...entry, category: name, kind: 'cask' })),
      ...catalog.formula.map((entry) => ({ ...entry, category: name, kind: 'formula' })),
    ];
  });
  const profiles = JSON.parse(fs.readFileSync(path.join(root, 'config/programs/profiles.json'), 'utf8'));
  return { version: index.version, programs, profiles };
}
const sourceManifest = loadManifest();
const idPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function validateManifest(data) {
  if (data.version !== 1 || !Array.isArray(data.programs) || !data.profiles || typeof data.profiles !== 'object') {
    throw new Error('Invalid programs catalog structure');
  }
  const ids = new Set();
  for (const program of data.programs) {
    if (!idPattern.test(program.id) || ids.has(program.id)) throw new Error(`Invalid or duplicate program id: ${program.id}`);
    if (typeof program.active !== 'boolean') throw new Error(`Program active must be boolean: ${program.id}`);
    if (!program.name || !program.category || !['cask', 'formula'].includes(program.kind) || !program.package) {
      throw new Error(`Incomplete catalog entry: ${program.id}`);
    }
    if (program.appdir && !path.isAbsolute(program.appdir)) throw new Error(`appdir must be absolute: ${program.id}`);
    ids.add(program.id);
  }
  for (const [name, idsInProfile] of Object.entries(data.profiles)) {
    if (!Array.isArray(idsInProfile) || idsInProfile.some((id) => !ids.has(id))) throw new Error(`Invalid profile: ${name}`);
  }

  if (!recipeLabels || Array.isArray(recipeLabels) || typeof recipeLabels !== 'object') {
    throw new Error('Invalid recipe labels catalog');
  }
  const usedRecipes = new Set();
  for (const program of data.programs) {
    if (!program.recipe) continue;
    if (typeof recipeLabels[program.recipe] !== 'string') throw new Error(`Missing label for recipe: ${program.recipe}`);
    usedRecipes.add(program.recipe);
  }
  for (const recipe of Object.keys(recipeLabels)) {
    if (!usedRecipes.has(recipe)) throw new Error(`Unused recipe label: ${recipe}`);
  }
}
validateManifest(sourceManifest);

export function buildActiveManifest(data) {
  const programs = data.programs.filter(({ active }) => active);
  const activeIds = new Set(programs.map(({ id }) => id));
  const profiles = Object.fromEntries(Object.entries(data.profiles).map(([name, ids]) => [
    name,
    ids.filter((id) => activeIds.has(id)),
  ]));
  return { ...data, programs, profiles };
}

export const manifest = buildActiveManifest(sourceManifest);
const allPrograms = sourceManifest.programs;
const programById = new Map(allPrograms.map((entry) => [entry.id, entry]));

/** Homebrew would otherwise also remove dependencies the plan did not list. */
export const brewEnvironment = { HOMEBREW_NO_AUTOREMOVE: '1' };

export function command(commandName, args, { capture = false, env } = {}) {
  return spawnSync(commandName, args, {
    cwd: root,
    env: { ...process.env, ...env },
    encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
  });
}

export function brewFailure(args, result) {
  const reason = result.error?.message || result.stderr?.trim()
    || (result.signal ? `Terminated by ${result.signal}.` : `Exited with status ${result.status}.`);
  return `brew ${args.join(' ')} failed:\n${reason}`;
}

async function installedPackages(kind, run) {
  const args = ['list', kind === 'cask' ? '--cask' : '--formula', '--versions'];
  const result = await run('brew', args, { capture: true });
  if (result.error || result.status !== 0) {
    return { packages: null, entries: [], error: brewFailure(args, result) };
  }
  const packages = new Map();
  const entries = [];
  for (const line of (result.stdout || '').split(/\r?\n/).map((value) => value.trim()).filter(Boolean)) {
    const separator = line.search(/\s/);
    const name = separator === -1 ? line : line.slice(0, separator);
    const version = separator === -1 ? null : line.slice(separator).trim() || null;
    packages.set(name, version);
    packages.set(name.split('/').at(-1), version);
    entries.push({ kind, package: name, version });
  }
  return { packages, entries, error: null };
}

async function readCaskInfo(casks, programs, run) {
  const needsCaskInfo = casks && programs.some((program) => {
    if (program.kind !== 'cask' || !program.appdir) return false;
    const shortName = program.package.split('/').at(-1);
    return casks.has(program.package) || casks.has(shortName);
  });
  if (!needsCaskInfo) return { caskInfo: new Map(), error: null };
  const args = ['info', '--json=v2', '--installed'];
  const result = await run('brew', args, { capture: true });
  if (result.error || result.status !== 0) return { caskInfo: new Map(), error: brewFailure(args, result) };
  try {
    const data = JSON.parse(result.stdout || '{}');
    return { caskInfo: new Map((data.casks || []).map((cask) => [cask.token, cask])), error: null };
  } catch (error) {
    return { caskInfo: new Map(), error: `brew ${args.join(' ')} returned invalid JSON:\n${error.message}` };
  }
}

/** A folder that does not exist yet keeps its configured path. */
function realFolder(folder) {
  try {
    return fs.realpathSync.native(folder);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return path.resolve(folder);
  }
}

/** Whether `target` is the app inside `appdir`, even when its path differs by a symlink or letter case. */
function isInAppdir(target, appdir) {
  if (realFolder(path.dirname(target)) === realFolder(appdir)) return true;
  const options = { bigint: true, throwIfNoEntry: false };
  const recorded = fs.statSync(target, options);
  const expected = fs.statSync(path.join(appdir, path.basename(target)), options);
  return Boolean(recorded && expected) && recorded.dev === expected.dev && recorded.ino === expected.ino;
}

function inventoryFromPackages(programs, formulae, casks, caskInfo, { includeAppTargets = false } = {}) {
  return programs.map((program) => {
    const inventory = program.kind === 'cask' ? casks : formulae;
    const shortName = program.package.split('/').at(-1);
    const packageName = inventory?.has(program.package) ? program.package : shortName;
    const installed = inventory === null ? null : inventory.has(packageName);
    const artifacts = program.kind === 'cask' && installed && program.appdir
      ? caskInfo.get(shortName)?.artifacts || []
      : [];
    const appTargets = artifacts
      .filter((artifact) => Array.isArray(artifact.app)
        && typeof artifact.target === 'string'
        && path.isAbsolute(artifact.target)
        && path.extname(artifact.target).toLowerCase() === '.app'
        && artifact.app.includes(path.basename(artifact.target)))
      .map((artifact) => path.resolve(artifact.target));
    const outdatedAppTargets = appTargets.filter((target) => !isInAppdir(target, program.appdir));
    return {
      ...program,
      installed,
      version: installed ? inventory.get(packageName) : null,
      appdirOutdated: outdatedAppTargets.length > 0,
      ...(includeAppTargets ? { outdatedAppTargets } : {}),
    };
  });
}

/**
 * Reads the installed state from Homebrew. `errors` make a package kind unknown;
 * `appdirError` only means that changed app destinations could not be detected.
 */
export async function getInventory({ includeInactive = false, includeAppTargets = false, run = command } = {}) {
  const programs = includeInactive ? allPrograms : manifest.programs;
  const [formulae, casks] = await Promise.all([installedPackages('formula', run), installedPackages('cask', run)]);
  const { caskInfo, error: appdirError } = await readCaskInfo(casks.packages, programs, run);
  return {
    programs: inventoryFromPackages(programs, formulae.packages, casks.packages, caskInfo, { includeAppTargets }),
    installedFormulae: formulae.packages,
    errors: [formulae.error, casks.error].filter(Boolean),
    appdirError,
  };
}

export async function getDrift({ run = command } = {}) {
  const formulae = await installedPackages('formula', run);
  const casks = await installedPackages('cask', run);
  const errors = [formulae.error, casks.error].filter(Boolean);
  if (errors.length) throw new Error(errors.join('\n\n'));
  const leavesResult = await run('brew', ['leaves'], { capture: true });
  if (leavesResult.error || leavesResult.status !== 0) throw new Error(brewFailure(['leaves'], leavesResult));
  const leaves = new Set((leavesResult.stdout || '').split(/\r?\n/).map((name) => name.trim()).filter(Boolean));

  const { caskInfo, error: appdirError } = await readCaskInfo(casks.packages, manifest.programs, run);
  const inventory = inventoryFromPackages(manifest.programs, formulae.packages, casks.packages, caskInfo);
  const knownPackages = new Set([
    'git',
    'zsh',
    'asdf',
    ...Object.values(recipes).flatMap(({ bundle }) => bundle),
    ...allPrograms.flatMap((program) => [
      program.package,
      program.package.split('/').at(-1),
    ]),
  ]);
  const unmanagedFormulae = formulae.entries.filter(({ package: name }) =>
    (leaves.has(name) || leaves.has(name.split('/').at(-1)))
      && !knownPackages.has(name) && !knownPackages.has(name.split('/').at(-1)));
  const unmanagedCasks = casks.entries.filter(({ package: name }) =>
    !knownPackages.has(name) && !knownPackages.has(name.split('/').at(-1)));
  const unmanaged = [...unmanagedFormulae, ...unmanagedCasks];
  return {
    missing: inventory.filter(({ installed }) => installed === false)
      .map(({ id, name, kind, package: packageName }) => ({ id, name, kind, package: packageName })),
    unmanaged,
    appdirOutdated: inventory.filter(({ appdirOutdated }) => appdirOutdated)
      .map(({ id, name, appdir, kind, package: packageName }) => ({ id, name, kind, package: packageName, appdir })),
    appdirError,
  };
}


export function resolvePrograms(ids, { includeInactive = false } = {}) {
  const result = [];
  const seen = new Set();
  for (const id of ids) {
    const program = programById.get(id);
    if (!program) throw new Error(`Unknown program '${id}'. Run 'dotfiles list' to see available IDs.`);
    if (!program.active && !includeInactive) {
      throw new Error(`Program '${id}' is inactive. Set active to true to install it.`);
    }
    if (!seen.has(id)) result.push(program);
    seen.add(id);
  }
  if (!result.length) throw new Error('Select at least one program.');
  return result;
}

function deleteStaleApp(target, appdir) {
  if (!fs.lstatSync(target, { throwIfNoEntry: false })) return;
  // The reinstall can have created the folder that makes both paths the same app.
  if (isInAppdir(target, appdir)) {
    console.log(`Kept ${target}: it is the app installed in ${appdir}`);
    return;
  }
  fs.rmSync(target, { recursive: true });
  console.log(`Removed old app bundle: ${target}`);
}

function announceStep({ status, action, program }) {
  if (status !== 'run') return;
  const label = action === 'install' ? 'Installing' : action === 'reinstall' ? 'Reinstalling' : 'Removing';
  console.log(`${label} ${program.name}…`);
}

/** Runs one plan step and returns the reasons it failed. */
async function executeStep(step, { dryRun, run, printError }) {
  const { program, status, action, args, recipe, packages, staleApps } = step;
  if (status === 'unknown') {
    console.error(`Cannot determine whether ${program.name} is installed; resolve the Homebrew inventory error before retrying.`);
    return ['installed state is unknown'];
  }
  if (status === 'not-reinstallable') {
    console.error(`Cannot reinstall ${program.name}: it is not installed. Use 'install' instead.`);
    return ['not installed'];
  }
  if (status === 'installed') console.log(`Already installed: ${program.name}`);
  else if (status === 'absent') console.log(`Not installed: ${program.name}`);
  else if (dryRun) {
    console.log(`Would run: brew ${args.map((arg) => JSON.stringify(arg)).join(' ')}`);
    for (const target of staleApps) console.log(`Would remove old app bundle after successful reinstall: ${target}`);
  } else {
    const result = await run('brew', args);
    if (result.error || result.status !== 0) {
      console.error(`Failed to ${action} ${program.name}.`);
      return [`brew ${args[0]} ${result.error?.message ?? (result.signal ? `terminated by ${result.signal}` : `exited with status ${result.status}`)}`];
    }
  }
  if (recipe && !await recipe.apply(action, dryRun, { root, command: run, packages, printError })) {
    console.error(`The ${action} recipe failed for ${program.name}.`);
    return [`${action} recipe failed`];
  }
  if (dryRun) return [];
  const reasons = [];
  for (const target of staleApps) {
    try {
      deleteStaleApp(target, program.appdir);
    } catch (error) {
      console.error(`Could not remove old app bundle ${target}: ${error.message}`);
      reasons.push(`could not remove ${target}: ${error.message}`);
    }
  }
  return reasons;
}

/**
 * Runs every step, even after a failure, until `stopReason` returns a reason.
 * Returns one `{ program, status, reason }` per step; status is succeeded, failed, skipped or not-run.
 */
export async function executePlan({ steps }, {
  dryRun = false,
  run = command,
  onStep = dryRun ? () => {} : announceStep,
  onResult = () => {},
  stopReason = () => '',
  printError = console.error,
} = {}) {
  const results = [];
  for (const [index, step] of steps.entries()) {
    const { program, status, recipe } = step;
    let result;
    if (stopReason()) result = { program, status: 'not-run', reason: '' };
    else {
      onStep(step, index, steps.length);
      let reasons;
      try {
        reasons = await executeStep(step, { dryRun, run, printError });
      } catch (error) {
        console.error(`Failed to ${step.action} ${program.name}: ${error.message}`);
        reasons = [error.message];
      }
      if (reasons.length) result = { program, status: 'failed', reason: stopReason() || reasons.join('; ') };
      else if (status === 'run' || recipe) result = { program, status: 'succeeded', reason: '' };
      else result = { program, status: 'skipped', reason: status === 'installed' ? 'already installed' : 'not installed' };
    }
    results.push(result);
    onResult(result, index);
  }
  return results;
}

async function loadPlan(operation, programs) {
  const inventory = await getInventory({
    includeInactive: operation === 'remove',
    includeAppTargets: operation !== 'remove',
  });
  for (const error of inventory.errors) console.error(error);
  return planOperation(operation, programs, inventory);
}

/** Describes what `perform` would do, one line per program and action. */
export async function previewPlan(operation, programs) {
  return describePlan(await loadPlan(operation, programs), { root })
    .map(({ text, heading }) => (heading ? text : `  ${text}`)).join('\n');
}

export async function perform(operation, programs, { dryRun = false } = {}) {
  const results = await executePlan(await loadPlan(operation, programs), {
    dryRun,
    run: (commandName, args, options) => command(commandName, args, { ...options, env: brewEnvironment }),
  });
  return results.some(({ status }) => status === 'failed') ? 1 : 0;
}

export async function listPrograms({ category, json = false } = {}) {
  const { programs, errors } = await getInventory();
  for (const error of errors) console.error(error);
  const entries = programs.filter((program) => !category || program.category.toLowerCase() === category.toLowerCase());
  if (json) {
    console.log(JSON.stringify(entries, null, 2));
    return errors.length ? 1 : 0;
  }
  for (const categoryName of [...new Set(entries.map(({ category: name }) => name))]) {
    console.log(`\n${categoryName}`);
    for (const program of entries.filter((item) => item.category === categoryName)) {
      const status = program.installed === null ? 'unknown' : program.installed ? 'installed' : 'not installed';
      const version = program.installed && program.version ? ` · ${program.version}` : '';
      const appdir = program.appdirOutdated ? ' · appdir changed; reinstall needed' : '';
      console.log(`  ${program.id.padEnd(24)} ${program.name} (${status}${version}${appdir})`);
    }
  }
  return errors.length ? 1 : 0;
}

export const categories = ['All', ...new Set(manifest.programs.map(({ category }) => category))];
export function categoryProgramIds(name) {
  const matches = manifest.programs.filter((program) => program.category.toLowerCase() === name.toLowerCase());
  if (!matches.length) throw new Error(`Unknown category '${name}'. Available: ${categories.slice(1).join(', ')}`);
  return matches.map(({ id }) => id);
}
