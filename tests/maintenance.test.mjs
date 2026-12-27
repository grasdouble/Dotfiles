import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { createClearFilter, maintenanceTasks, runMaintenance } from '../lib/maintenance.mjs';

/** Replaces bash, so that no real doctor or update can run. */
function setup(t, script) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dotfiles-maintenance-'));
  fs.writeFileSync(path.join(home, 'bash'), `#!/bin/sh\nprintf '%s\\n' "$*" >> '${home}/calls'\n${script}\n`, { mode: 0o755 });
  const { PATH } = process.env;
  process.env.PATH = `${home}:${PATH}`;
  t.after(() => {
    process.env.PATH = PATH;
    fs.rmSync(home, { recursive: true, force: true });
  });
  const written = [];
  t.mock.method(console, 'log', () => {});
  t.mock.method(process.stderr, 'write', () => true);
  t.mock.method(process.stdout, 'write', (text) => { written.push(String(text)); return true; });
  return { home, written, calls: () => fs.readFileSync(path.join(home, 'calls'), 'utf8').trim().split('\n') };
}

const task = (id) => maintenanceTasks.find((entry) => entry.id === id);

test('each task runs its existing main.sh mode', async (t) => {
  const { home, calls } = setup(t, ':');
  for (const { id } of maintenanceTasks) await runMaintenance(task(id), { discardInput: () => '', logDirectory: home });
  assert.deepEqual(calls().map((line) => line.replace(/^\S+\/main\.sh /, '')), [
    '--doctor', '--doctor --repair', '--update --dry-run', '--update',
  ]);
});

test('a report keeps the output but never clears the terminal', async (t) => {
  const { home, written } = setup(t, "printf '\\033[H\\033[2J\\033[3J\\033[31mred\\033[0m line\\n'; echo 'bad thing' >&2; exit 3");
  const report = await runMaintenance(task('update'), { discardInput: () => '', logDirectory: home });
  assert.equal(report.failed, true);
  assert.equal(report.reason, 'exited with status 3');
  assert.deepEqual(report.output.filter(Boolean), ['red line', 'bad thing']);
  assert.doesNotMatch(written.join(''), /\u001b\[(?:H|2J|3J)/);
  assert.match(written.join(''), /red/);
  assert.match(path.basename(report.logFile), /^maintenance-/);
  assert.match(fs.readFileSync(report.logFile, 'utf8'), /line[^]*bad thing[^]*Update: failed/);
});

test('clear sequences are removed even when split between chunks', () => {
  const filter = createClearFilter();
  assert.equal(['a\u001b', '[3', 'Jb\u001b[', 'H', 'c\u001b[1m'].map(filter).join(''), 'abc\u001b[1m');
});

test('Ctrl-C stops the script before its next step, even when the current one handles it', async (t) => {
  const { home } = setup(t, "trap '' INT; kill -INT \"$PPID\"; sleep 0.5; touch \"$(dirname \"$0\")/next-step\"");
  const report = await runMaintenance(task('update'), { discardInput: () => '', logDirectory: home });
  assert.equal(report.reason, 'interrupted');
  assert.equal(report.stopped, true);
  await delay(1000);
  assert.equal(fs.existsSync(path.join(home, 'next-step')), false);
});
