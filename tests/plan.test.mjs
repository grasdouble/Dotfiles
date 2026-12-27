import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { executePlan, resolvePrograms } from '../lib/programs/manager.mjs';
import { describePlan, planOperation, summarizePlan } from '../lib/programs/plan.mjs';

function inventoryOf(ids, { installed = [], formulae = [], staleApps = {} } = {}) {
  return {
    programs: resolvePrograms(ids).map((program) => ({
      ...program,
      installed: installed === null ? null : installed.includes(program.id),
      appdirOutdated: Boolean(staleApps[program.id]),
      outdatedAppTargets: staleApps[program.id] ?? [],
    })),
    installedFormulae: new Map(formulae.map((name) => [name, '1.0'])),
  };
}

function plan(operation, ids, options) {
  return planOperation(operation, resolvePrograms(ids), inventoryOf(ids, options));
}

/** Runs `work` with a fake brew that records its calls, then returns them. */
async function withFakeBrew(t, { formulae = [], fail = 'none' }, work) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dotfiles-plan-'));
  const calls = path.join(home, 'calls');
  fs.writeFileSync(path.join(home, 'brew'), `#!/bin/sh
case "$1" in
  --prefix) echo /opt/homebrew; exit 0 ;;
  list) printf '%s 1.0\\n' ${formulae.join(' ')}; exit 0 ;;
esac
printf '%s\\n' "$*" >> '${calls}'
case "$*" in *${fail}*) exit 1 ;; esac
`, { mode: 0o755 });
  const { PATH, HOME } = process.env;
  process.env.PATH = `${home}:${PATH}`;
  process.env.HOME = home;
  t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'error', () => {});
  t.after(() => {
    process.env.PATH = PATH;
    process.env.HOME = HOME;
    fs.rmSync(home, { recursive: true, force: true });
  });
  const result = await work(home);
  return { result, calls: fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').trim().split('\n') : [] };
}

const textOf = (value) => describePlan(value, { root: '/repo' }).map(({ text }) => text).join('\n');

test('removing an absent bundle lists and uninstalls exactly its installed packages', async (t) => {
  const removal = plan('remove', ['colima'], { formulae: ['docker', 'qemu'] });
  const lines = describePlan(removal, { root: '/repo' });
  assert.match(lines[0].text, /Colima · not installed/);
  assert.ok(lines.some(({ text, destructive }) => text === 'run: brew uninstall --formula qemu docker' && destructive));
  assert.equal(summarizePlan(removal).remove, 2);

  const { result, calls } = await withFakeBrew(t, { formulae: ['docker', 'qemu', 'docker-buildx'] }, () =>
    executePlan(removal));
  assert.deepEqual(result.map(({ status }) => status), ['succeeded']);
  assert.deepEqual(calls, ['uninstall --formula qemu docker']);
});

test('installing an already installed bundle lists the packages its recipe installs', () => {
  const text = textOf(plan('install', ['colima'], { installed: ['colima'] }));
  assert.match(text, /Colima · already installed/);
  assert.match(text, /brew install --formula qemu docker docker-buildx/);
  assert.match(text, /\.docker\/config\.json/);
});

test('installing a relocated app lists every old bundle and deletes exactly those', async (t) => {
  await withFakeBrew(t, {}, async (home) => {
    const old = ['A', 'B'].map((name) => path.join(home, name, 'LM Studio.app'));
    for (const target of old) fs.mkdirSync(target, { recursive: true });
    const kept = path.join(home, 'C', 'LM Studio.app');
    fs.mkdirSync(kept, { recursive: true });
    const relocation = plan('install', ['lm-studio'], { installed: ['lm-studio'], staleApps: { 'lm-studio': old } });
    const text = textOf(relocation);
    assert.match(text, /brew reinstall --cask --appdir=\/Applications\/AI lm-studio/);
    for (const target of old) assert.ok(text.includes(`DELETE after a successful reinstall: ${target}`));
    assert.deepEqual((await executePlan(relocation)).map(({ status }) => status), ['succeeded']);
    assert.deepEqual(old.map((target) => fs.existsSync(target)), [false, false]);
    assert.equal(fs.existsSync(kept), true);
  });
});

test('an old path that leads to the new bundle once reinstalled is kept', async (t) => {
  await withFakeBrew(t, {}, async (home) => {
    const appdir = path.join(home, 'Apps');
    const bundle = path.join(appdir, 'LM Studio.app');
    fs.mkdirSync(bundle, { recursive: true });
    fs.symlinkSync(appdir, path.join(home, 'Old'));
    const relocation = plan('install', ['lm-studio'], {
      installed: ['lm-studio'], staleApps: { 'lm-studio': [path.join(home, 'Old', 'LM Studio.app')] },
    });
    relocation.steps[0].program = { ...relocation.steps[0].program, appdir };
    assert.deepEqual((await executePlan(relocation)).map(({ status }) => status), ['succeeded']);
    assert.equal(fs.existsSync(bundle), true);
  });
});

test('programs with an unknown state are shown as blocked and never reach Homebrew', async (t) => {
  const removal = plan('remove', ['colima', 'jq'], { installed: null, formulae: ['docker'] });
  assert.equal(summarizePlan(removal).blocked, 2);
  assert.doesNotMatch(textOf(removal), /brew /);
  const { result, calls } = await withFakeBrew(t, {}, () => executePlan(removal));
  assert.deepEqual(result.map(({ status }) => status), ['failed', 'failed']);
  assert.deepEqual(calls, []);
});

test('a throwing recipe fails its program and the batch continues', async (t) => {
  const { result, calls } = await withFakeBrew(t, {}, (home) => {
    fs.writeFileSync(path.join(home, '.config'), 'a file where Neovim needs a directory');
    return executePlan(plan('install', ['neovim', 'rust']));
  });
  assert.deepEqual(result.map(({ program, status }) => [program.id, status]), [['neovim', 'failed'], ['rust', 'succeeded']]);
  assert.match(result[0].reason, /ENOTDIR/);
  assert.equal(calls.at(-1), 'install --formula rust');
});

test('a failed bundle deletion fails its program and the batch continues', async (t) => {
  const { result, calls } = await withFakeBrew(t, {}, (home) => {
    const old = path.join(home, 'Old', 'LM Studio.app');
    fs.mkdirSync(old, { recursive: true });
    t.mock.method(fs, 'rmSync', () => { throw new Error('operation not permitted'); }, { times: 1 });
    return executePlan(plan('install', ['lm-studio', 'rust'], {
      installed: ['lm-studio'], staleApps: { 'lm-studio': [old] },
    }));
  });
  assert.deepEqual(result.map(({ program, status }) => [program.id, status]), [['lm-studio', 'failed'], ['rust', 'succeeded']]);
  assert.match(result[0].reason, /operation not permitted/);
  assert.equal(calls.at(-1), 'install --formula rust');
});
