import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { render } from 'ink';
import React from 'react';
import Dashboard from '../bin/ui/dashboard.mjs';
import { manifest } from '../lib/programs/manager.mjs';

const ENTER = '\r';
const DOWN = '\u001b[B';
const PAGE_DOWN = '\u001b[6~';
const CTRL_C = '\u0003';

function inventoryOf({ installed = [], formulae = [], staleApps = {} } = {}) {
  return {
    programs: manifest.programs.map((program) => ({
      ...program,
      installed: installed.includes(program.id),
      version: null,
      appdirOutdated: Boolean(staleApps[program.id]),
      outdatedAppTargets: staleApps[program.id] ?? [],
    })),
    installedFormulae: new Map(formulae.map((name) => [name, '1.0'])),
    errors: [],
  };
}

async function openDashboard(t, { columns = 120, rows = 40, inventory = {}, onExecute, buffered = [] } = {}) {
  const stdin = Object.assign(new PassThrough(), {
    isTTY: true, setRawMode() {}, ref() {}, unref() {},
  });
  const stdout = Object.assign(new PassThrough(), { isTTY: true, columns, rows });
  let frame = '';
  stdout.on('data', (data) => { frame = data.toString().replace(/\u001b\[[0-9;?]*[A-Za-z]/g, ''); });
  const executed = [];
  let exits = 0;
  const app = render(React.createElement(Dashboard, {
    onExit: () => { exits += 1; },
    drainInput: () => buffered.shift() ?? '',
    manager: {
      getInventory: () => inventoryOf(inventory),
      executePlan(plan) {
        executed.push(plan);
        onExecute?.(stdin);
        return [];
      },
    },
  }), { stdin, stdout, stderr: new PassThrough(), debug: true, patchConsole: false, exitOnCtrlC: false });
  t.after(() => app.unmount());
  const settle = () => delay(120);
  await settle();
  return {
    executed,
    frame: () => frame,
    exits: () => exits,
    settle,
    async press(...keys) {
      for (const key of keys) {
        stdin.write(key);
        await settle();
      }
    },
  };
}

for (const { name, key, installed, title } of [
  { name: 'install', key: ENTER, installed: [], title: /CONFIRM INSTALLATION/ },
  { name: 'reinstall', key: 'I', installed: ['jq'], title: /CONFIRM REINSTALLATION/ },
  { name: 'remove', key: 'R', installed: ['jq'], title: /CONFIRM REMOVAL/ },
]) {
  test(`${name} runs only after confirmation and executes the displayed plan`, async (t) => {
    const ui = await openDashboard(t, { inventory: { installed } });
    await ui.press('/', 'jq', ENTER, ' ', key);
    assert.match(ui.frame(), title);
    assert.match(ui.frame(), /brew \w+ --formula jq/);
    await ui.press('N');
    assert.doesNotMatch(ui.frame(), /CONFIRM/);
    await ui.press(key, '\u001b');
    assert.doesNotMatch(ui.frame(), /CONFIRM/);
    assert.equal(ui.exits(), 0);
    assert.equal(ui.executed.length, 0);
    await ui.press(key, 'Y');
    assert.deepEqual(ui.executed.map(({ operation, steps }) => [operation, steps.map(({ program }) => program.id)]), [
      [name, ['jq']],
    ]);
  });
}

test('keys delivered during and right after an operation never act', async (t) => {
  const ui = await openDashboard(t, {
    inventory: { installed: ['jq'] },
    onExecute: (stdin) => {
      for (const key of ['i', 'y', 'q']) stdin.write(key);
      setImmediate(() => stdin.write('i'));
      setTimeout(() => stdin.write('y'), 20);
    },
  });
  await ui.press('/', 'jq', ENTER, 'i', 'y');
  await ui.settle();
  assert.equal(ui.executed.length, 1);
  assert.equal(ui.exits(), 0);
  assert.doesNotMatch(ui.frame(), /CONFIRM/);
  await ui.press('i');
  assert.match(ui.frame(), /CONFIRM REINSTALLATION/);
});

test('Ctrl-C waiting in the terminal after an operation quits', async (t) => {
  const ui = await openDashboard(t, { inventory: { installed: ['jq'] }, buffered: ['', `y${CTRL_C}`] });
  await ui.press('/', 'jq', ENTER, 'i', 'y');
  assert.equal(ui.executed.length, 1);
  assert.equal(ui.exits(), 1);
});

test('letter shortcuts ignore case, and Ctrl or Meta combinations do nothing', async (t) => {
  const ui = await openDashboard(t, { inventory: { installed: ['jq'] } });
  await ui.press('/', 'jq', ENTER, ' ');
  for (const key of ['\u0012', '\u001br', '\u0011', '\u001bq']) await ui.press(key);
  assert.doesNotMatch(ui.frame(), /CONFIRM/);
  assert.equal(ui.exits(), 0);
  await ui.press('D');
  assert.doesNotMatch(ui.frame(), /PROGRAM DETAILS/);
  await ui.press('R');
  assert.match(ui.frame(), /CONFIRM REMOVAL/);
  await ui.press('\u0019', '\u001by');
  assert.equal(ui.executed.length, 0);
  await ui.press('n', 'Q');
  assert.equal(ui.exits(), 1);
});

test('pasted text is appended to the filter without its control characters', async (t) => {
  const ui = await openDashboard(t);
  await ui.press('/', 'visual studio\n');
  assert.match(ui.frame(), /FILTER visual studio▏/);
  assert.match(ui.frame(), /1\/\d+ · 1-1/);
});

test('every row of a long plan can be reached at 80x24, including wrapped deletion paths', async (t) => {
  const target = `/Applications/${'Very Long Folder Name/'.repeat(8)}END-OF-PATH/Rectangle.app`;
  const installed = manifest.programs.filter(({ category }) => category === 'Tools').map(({ id }) => id);
  const ui = await openDashboard(t, {
    columns: 80, rows: 24, inventory: { installed, staleApps: { rectangle: [target] } },
  });
  const right = '\u001b[C';
  await ui.press(right, right, right, 'A', 'I');
  assert.match(ui.frame(), /TOOLS|CONFIRM REINSTALLATION/);
  assert.match(ui.frame(), /DELETE 1 app bundle/);
  assert.match(ui.frame(), /MORE/);
  const rowsSeen = [];
  const collect = () => {
    const rows = ui.frame().split('\n');
    assert.ok(rows.length <= 24);
    assert.ok(rows.every((row) => row.length <= 80));
    for (const row of rows) if (!rowsSeen.includes(row)) rowsSeen.push(row);
  };
  collect();
  for (let press = 0; press < 60; press += 1) {
    await ui.press(DOWN);
    collect();
    if (/ · end/.test(ui.frame())) break;
  }
  const seen = rowsSeen.map((row) => row.slice(3)).join('');
  assert.ok(seen.replaceAll(' ', '').includes(target.replaceAll(' ', '')));
  for (const id of installed) {
    const { package: packageName } = manifest.programs.find((program) => program.id === id);
    assert.ok(seen.includes(packageName), `${packageName} is unreachable`);
  }
  await ui.press(PAGE_DOWN);
  assert.match(ui.frame(), / · end/);
});
