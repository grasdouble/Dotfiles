import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { errorExcerpt, runBatch } from '../lib/programs/batch.mjs';
import { getInventory, resolvePrograms } from '../lib/programs/manager.mjs';
import { planOperation } from '../lib/programs/plan.mjs';

function setup(t, script) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dotfiles-batch-'));
  fs.writeFileSync(path.join(home, 'brew'), `#!/bin/sh\nprintf '%s|%s\\n' "$*" "$HOMEBREW_NO_AUTOREMOVE" >> "$HOME/calls"\n${script}\n`, { mode: 0o755 });
  const { PATH, HOME } = process.env;
  process.env.PATH = `${home}:${PATH}`;
  process.env.HOME = home;
  t.after(() => {
    process.env.PATH = PATH;
    process.env.HOME = HOME;
    fs.rmSync(home, { recursive: true, force: true });
  });
  const output = [];
  t.mock.method(console, 'log', (text) => output.push(text));
  t.mock.method(console, 'error', (text) => output.push(text));
  t.mock.method(process.stderr, 'write', (text) => { output.push(String(text)); return true; });
  return {
    home,
    output,
    calls: () => fs.readFileSync(path.join(home, 'calls'), 'utf8').trim().split('\n'),
  };
}

function installPlan(...ids) {
  const programs = resolvePrograms(ids);
  return planOperation('install', programs, {
    programs: programs.map((program) => ({ ...program, installed: false })), installedFormulae: new Map(),
  });
}

test('a batch reports each outcome with its error, and logs it', async (t) => {
  const { home, output, calls } = setup(t, 'case "$*" in *go*) echo "Warning: noise" >&2; echo "Error: permission denied" >&2; exit 1;; esac');
  const logDirectory = path.join(home, 'logs');
  const report = await runBatch(installPlan('jq', 'go', 'rust'), { discardInput: () => '', logDirectory });
  assert.deepEqual(report.results.map(({ status }) => status), ['succeeded', 'failed', 'succeeded']);
  assert.deepEqual(report.results[1].excerpt, ['Error: permission denied']);
  assert.equal(report.stopped, false);
  assert.match(output.join('\n'), /2\/3 · Installing Go/);
  assert.match(output.join('\n'), /Error: permission denied/);
  assert.equal(path.dirname(report.logFile), logDirectory);
  const log = fs.readFileSync(report.logFile, 'utf8');
  assert.match(log, /brew install --formula go\nWarning: noise\nError: permission denied\nGo: failed/);
  assert.equal(calls()[0], 'install --formula jq|1');
});

test('an interrupted batch stops: the current program fails and the others are not run', async (t) => {
  // The terminal sends SIGINT to the whole foreground group: Node and its child.
  const { home, calls } = setup(t, 'case "$*" in *go*) kill -INT "$PPID"; exit 1;; esac');
  const report = await runBatch(installPlan('jq', 'go', 'rust', 'colima'), { discardInput: () => '', logDirectory: home });
  assert.deepEqual(report.results.map(({ status, reason }) => [status, reason]), [
    ['succeeded', ''], ['failed', 'interrupted'], ['not-run', ''], ['not-run', ''],
  ]);
  assert.equal(report.stopped, true);
  assert.equal(calls().length, 2);
  assert.equal(process.listenerCount('SIGINT'), 0);
});

test("declining Homebrew's prompt, which exits silently with status 1, stops the batch", async (t) => {
  const { home, calls } = setup(t, 'case "$*" in *go*) echo "Warning: noise" >&2; exit 1;; esac');
  const report = await runBatch(installPlan('jq', 'go', 'rust'), { discardInput: () => '', logDirectory: home });
  assert.deepEqual(report.results.map(({ status, reason }) => [status, reason]), [
    ['succeeded', ''], ['failed', "cancelled at Homebrew's prompt, or failed without an error message"], ['not-run', ''],
  ]);
  assert.equal(report.stopped, true);
  assert.equal(calls().length, 2);
});

test('an interruption between Homebrew and a recipe prevents the recipe commands', async (t) => {
  const { home, calls } = setup(t, 'case "$*" in *colima*) kill -INT "$PPID"; sleep 0.1;; esac');
  const report = await runBatch(installPlan('colima'), { discardInput: () => '', logDirectory: home });
  assert.equal(report.results[0].reason, 'interrupted');
  assert.deepEqual(calls(), ['install --formula colima|1']);
});

test('typed keys are discarded before every child, and a typed Ctrl-C stops the batch', async (t) => {
  const { home, calls } = setup(t, ':');
  const typed = ['y\n', 'y\u0003'];
  const report = await runBatch(installPlan('jq', 'go', 'rust'), { discardInput: () => typed.shift() ?? '', logDirectory: home });
  assert.deepEqual(report.results.map(({ status }) => status), ['succeeded', 'failed', 'not-run']);
  assert.equal(calls().length, 1);
});

test('a batch still runs when its log cannot be written', async (t) => {
  const { home } = setup(t, ':');
  fs.writeFileSync(path.join(home, 'file'), '');
  const report = await runBatch(installPlan('jq'), { discardInput: () => '', logDirectory: path.join(home, 'file') });
  assert.equal(report.results[0].status, 'succeeded');
  assert.equal(report.logFile, undefined);
  assert.match(report.logError, /EEXIST|ENOTDIR/);
});

test('a recipe error explains the failure in the excerpt', async (t) => {
  const { home } = setup(t, '[ "$1" = --prefix ] && echo /opt/homebrew; exit 0');
  fs.mkdirSync(path.join(home, '.docker'));
  fs.writeFileSync(path.join(home, '.docker/config.json'), '[]');
  const report = await runBatch(installPlan('colima'), { discardInput: () => '', logDirectory: home });
  assert.match(report.results[0].excerpt.join('\n'), /Docker config must contain a JSON object/);
});

test('error excerpts drop progress output and start at the first error', () => {
  assert.deepEqual(errorExcerpt('Fetching\n##  10%\r#### 100%\n\u001b[31mError:\u001b[0m broken\ndetail\n'), ['Error: broken', 'detail']);
  assert.deepEqual(errorExcerpt('10%\r100%\nlast words\n'), ['100%', 'last words']);
});

for (const [name, info] of [['failing', 'echo boom >&2; exit 1'], ['malformed', 'echo "{"']]) {
  test(`a ${name} brew info is reported without losing the installed state`, async (t) => {
    setup(t, `case "$1 $2" in 'list --cask') echo 'rectangle 1.0';; 'info --json=v2') ${info};; esac`);
    const inventory = await getInventory();
    assert.equal(inventory.programs.find(({ id }) => id === 'rectangle').installed, true);
    assert.deepEqual(inventory.errors, []);
    assert.match(inventory.appdirError, /brew info --json=v2 --installed/);
  });
}
