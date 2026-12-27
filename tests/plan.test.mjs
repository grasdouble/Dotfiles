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
function withFakeBrew(t, { formulae = [], fail = 'none' }, work) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dotfiles-plan-'));
  const calls = path.join(home, 'calls');
  fs.writeFileSync(path.join(home, 'brew'), `#!/bin/sh
case "$1" in
  --prefix) echo /opt/homebrew; exit 0 ;;
  list) printf '%s 1.0\\n' ${formulae.join(' ')}; exit 0 ;;
esac
printf '%s|%s\\n' "$*" "$HOMEBREW_NO_AUTOREMOVE" >> '${calls}'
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
  const result = work(home);
  return { result, calls: fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').trim().split('\n') : [] };
}

const textOf = (value) => describePlan(value, { root: '/repo' }).map(({ text }) => text).join('\n');

test('removing an absent bundle lists and uninstalls exactly its installed packages', (t) => {
  const removal = plan('remove', ['colima'], { formulae: ['docker', 'qemu'] });
  const lines = describePlan(removal, { root: '/repo' });
  assert.match(lines[0].text, /Colima · not installed/);
  assert.ok(lines.some(({ text, destructive }) => text === 'run: brew uninstall --formula qemu docker' && destructive));
  assert.equal(summarizePlan(removal).remove, 2);

  const { result, calls } = withFakeBrew(t, { formulae: ['docker', 'qemu', 'docker-buildx'] }, () =>
    executePlan(removal, { env: { HOMEBREW_NO_AUTOREMOVE: '1' } }));
  assert.deepEqual(result, []);
  assert.deepEqual(calls, ['uninstall --formula qemu docker|1']);
});

test('installing an already installed bundle lists the packages its recipe installs', () => {
  const text = textOf(plan('install', ['colima'], { installed: ['colima'] }));
  assert.match(text, /Colima · already installed/);
  assert.match(text, /brew install --formula qemu docker docker-buildx/);
  assert.match(text, /\.docker\/config\.json/);
});

test('installing a relocated app lists every old bundle and deletes exactly those', (t) => {
  withFakeBrew(t, {}, (home) => {
    const old = ['A', 'B'].map((name) => path.join(home, name, 'LM Studio.app'));
    for (const target of old) fs.mkdirSync(target, { recursive: true });
    const kept = path.join(home, 'C', 'LM Studio.app');
    fs.mkdirSync(kept, { recursive: true });
    const relocation = plan('install', ['lm-studio'], { installed: ['lm-studio'], staleApps: { 'lm-studio': old } });
    const text = textOf(relocation);
    assert.match(text, /brew reinstall --cask --appdir=\/Applications\/AI lm-studio/);
    for (const target of old) assert.ok(text.includes(`DELETE after a successful reinstall: ${target}`));
    assert.deepEqual(executePlan(relocation), []);
    assert.deepEqual(old.map((target) => fs.existsSync(target)), [false, false]);
    assert.equal(fs.existsSync(kept), true);
  });
});

test('programs with an unknown state are shown as skipped and never reach Homebrew', (t) => {
  const removal = plan('remove', ['colima', 'jq'], { installed: null, formulae: ['docker'] });
  assert.equal(summarizePlan(removal).skipped, 2);
  assert.doesNotMatch(textOf(removal), /brew /);
  const { result, calls } = withFakeBrew(t, {}, () => executePlan(removal));
  assert.equal(result.length, 2);
  assert.deepEqual(calls, []);
});

test('a throwing recipe fails its program and the batch continues', (t) => {
  const { result, calls } = withFakeBrew(t, {}, (home) => {
    fs.writeFileSync(path.join(home, '.config'), 'a file where Neovim needs a directory');
    return executePlan(plan('install', ['neovim', 'rust']));
  });
  assert.deepEqual(result.map(({ program }) => program.id), ['neovim']);
  assert.match(result[0].reason, /ENOTDIR/);
  assert.equal(calls.at(-1), 'install --formula rust|');
});

test('a failed bundle deletion fails its program and the batch continues', (t) => {
  const { result, calls } = withFakeBrew(t, {}, (home) => {
    const old = path.join(home, 'Old', 'LM Studio.app');
    fs.mkdirSync(old, { recursive: true });
    t.mock.method(fs, 'rmSync', () => { throw new Error('operation not permitted'); }, { times: 1 });
    return executePlan(plan('install', ['lm-studio', 'rust'], {
      installed: ['lm-studio'], staleApps: { 'lm-studio': [old] },
    }));
  });
  assert.deepEqual(result.map(({ program }) => program.id), ['lm-studio']);
  assert.match(result[0].reason, /operation not permitted/);
  assert.equal(calls.at(-1), 'install --formula rust|');
});
