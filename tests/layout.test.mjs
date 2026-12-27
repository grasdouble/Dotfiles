import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { render } from 'ink';
import React from 'react';
import Dashboard from '../bin/ui/dashboard.mjs';
import { menuEntries } from '../bin/ui/menus.mjs';
import { layoutCatalog, windowStart } from '../bin/ui/layout.mjs';
import { applyInventory, createState, showTaskReport } from '../bin/ui/state.mjs';
import { fitItems, wrapText } from '../bin/ui/text.mjs';
import { root } from '../lib/programs/manager.mjs';
import { idleServices, inventoryOf } from './dashboard-harness.mjs';

const widths = [60, 61, 70, 77, 78, 79, 80, 99, 100, 101, 120, 200];
const heights = [16, 17, 20, 23, 24, 25, 30, 33, 34, 35, 40, 60];

function frameOf(state, columns, rows) {
  const stdin = Object.assign(new PassThrough(), { isTTY: true, setRawMode() {}, ref() {}, unref() {} });
  const stdout = Object.assign(new PassThrough(), { isTTY: true, columns, rows });
  let frame = '';
  stdout.on('data', (data) => { frame ||= data.toString(); });
  const app = render(React.createElement(Dashboard, {
    initialState: state, onExit() {}, onExecute() {}, services: idleServices,
  }), { stdin, stdout, stderr: new PassThrough(), debug: true, patchConsole: false });
  app.unmount();
  return frame.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '').split('\n');
}

/** Every border must be closed on its own row or column, with only borders or full rows in between. */
function assertIntactBorders(lines, label) {
  const open = new Map();
  for (const [row, line] of lines.entries()) {
    const characters = [...line];
    for (const [column, character] of characters.entries()) {
      if (character === '┌') {
        const end = characters.indexOf('┐', column);
        assert.ok(end > column && characters.slice(column + 1, end).every((part) => part === '─'), `${label}: broken top, row ${row}`);
        open.set(column, end);
      } else if (character === '└') {
        const end = open.get(column);
        assert.ok(characters[end] === '┘' && characters.slice(column + 1, end).every((part) => part === '─'), `${label}: broken bottom, row ${row}`);
        open.delete(column);
      }
    }
    for (const [start, end] of open) {
      if (characters[start] === '┌') continue;
      assert.ok(characters[start] === '│' && characters[end] === '│', `${label}: broken side, row ${row}: ${line}`);
    }
  }
  assert.equal(open.size, 0, `${label}: unclosed box`);
}

const brewError = 'brew list --formula --versions failed:\nError: Refusing to load formula example/tool/tool from untrusted tap example/tool. FULL-REASON';
const inventories = {
  loaded: inventoryOf({ installed: ['jq'] }),
  failed: inventoryOf({ errors: [brewError], appdirError: brewError }),
};

for (const [name, inventory] of Object.entries(inventories)) {
  test(`the catalog fits every supported size (${name} inventory)`, () => {
    const selected = { ...applyInventory(createState(), inventory), selected: new Set(['jq', 'neovim', 'steam']) };
    for (const columns of widths) {
      for (const rows of heights) {
        const label = `${columns}x${rows}`;
        const lines = frameOf(selected, columns, rows);
        assert.ok(lines.length <= rows, `${label}: ${lines.length} rows`);
        assert.ok(lines.every((line) => [...line].length <= columns), `${label}: too wide`);
        assertIntactBorders(lines, label);
        const text = lines.join('\n');
        const programs = lines.filter((line) => /\[[ x]\] /.test(line)).length;
        const { errors, appdirError } = inventory;
        const { viewport } = layoutCatalog({
          columns, rows, showDetails: true, errors: [...errors, appdirError && `Moved apps cannot be detected: ${appdirError}`].filter(Boolean),
        });
        assert.equal(programs, Math.min(viewport, inventory.programs.length), `${label}: hidden program rows`);
        if (rows >= 24) assert.ok(programs >= 10, `${label}: only ${programs} programs`);
        for (const part of ['3 selected', 'PROGRAM ', 'Enter install', 'R remove', '? help', 'Q quit']) {
          assert.ok(text.includes(part), `${label}: ${part} is missing`);
        }
        if (name === 'failed') assert.ok(text.includes('brew list --formula'), `${label}: no error`);
      }
    }
  });
}

test('the update confirmation always shows that it modifies a tracked file', () => {
  for (const columns of widths) {
    const text = frameOf(screens['update confirmation'], columns, 16).join('').replace(/\s+/g, '');
    assert.ok(text.includes('MODIFIESthetrackedfileconfig/asdf/tool-versions'), `${columns} columns`);
  }
});

test('the highlighted menu entry is visible at every supported size', () => {
  for (const columns of widths) {
    for (const rows of heights) {
      for (const cursor of menuEntries.keys()) {
        const text = frameOf({ ...screens.menu, overlay: { name: 'menu', cursor } }, columns, rows).join('\n');
        assert.ok(text.includes(`› ${menuEntries[cursor].name}`), `${columns}x${rows}: ${menuEntries[cursor].name}`);
      }
    }
  }
});

test('the inventory error is readable at 80x24', () => {
  const failed = inventoryOf({ errors: [brewError] });
  const text = frameOf(applyInventory(createState(), failed), 80, 24).join('').replace(/\s+/g, '');
  assert.ok(text.includes('FULL-REASON'));
});

const drift = {
  report: {
    missing: inventories.loaded.programs.slice(0, 30),
    unmanaged: [{ kind: 'formula', package: 'some/very-long-tap-name/a-package-with-a-long-name', version: '1.2.3' }],
    appdirOutdated: [{ name: 'Rectangle', appdir: '/Applications/Tools' }],
  },
};
const failedState = applyInventory(createState(), inventories.failed);
const overlayState = (name, extra) => ({ ...failedState, drift, ...extra, overlay: { name, scroll: 0, cursor: 0 } });
const update = menuEntries.find(({ id }) => id === 'update').task;
const screens = {
  help: overlayState('help'),
  error: overlayState('error'),
  details: overlayState('details'),
  profiles: overlayState('profiles'),
  menu: overlayState('menu'),
  drift: overlayState('drift'),
  'loading drift': overlayState('drift', { drift: null }),
  'update confirmation': { ...failedState, confirmation: { task: update, scroll: 0 } },
  'failed update': showTaskReport(failedState, update, {
    failed: true, reason: 'exited with status 1', output: Array.from({ length: 80 }, (_, index) => `line ${index} ${'x'.repeat(90)}`), logFile: '/logs/x.log',
  }),
};

test('every other screen fits every supported size', () => {
  for (const [name, state] of Object.entries(screens)) {
    for (const columns of widths) {
      for (const rows of heights) {
        const lines = frameOf(state, columns, rows);
        assert.ok(lines.length <= rows && lines.every((line) => [...line].length <= columns), `${name} ${columns}x${rows}`);
        assert.ok(lines.join('\n').includes(state.confirmation ? 'Y confirm' : 'Q quit'), `${name} ${columns}x${rows}: keys are missing`);
      }
    }
  }
});

test('a terminal below the minimum gets a message instead of the catalog', () => {
  for (const [columns, rows] of [[59, 40], [120, 15], [20, 5]]) {
    const text = frameOf(createState(), columns, rows).join(' ');
    assert.match(text, /Terminal too\s+small/);
    assert.doesNotMatch(text, /PROGRAM /);
  }
});

test('the window scrolls only when the cursor leaves it, and stays full', () => {
  assert.equal(windowStart({ top: 5, cursor: 7, total: 50, viewport: 10 }), 5);
  assert.equal(windowStart({ top: 5, cursor: 15, total: 50, viewport: 10 }), 6);
  assert.equal(windowStart({ top: 5, cursor: 2, total: 50, viewport: 10 }), 2);
  assert.equal(windowStart({ top: 45, cursor: 49, total: 50, viewport: 20 }), 30);
  assert.equal(windowStart({ top: 9, cursor: 0, total: 3, viewport: 10 }), 0);
});

test('wrapped text keeps every character and prefers to break after a space', () => {
  const path = `/Applications/${'x'.repeat(30)}/Old App.app`;
  const text = `DELETE after a successful reinstall: ${path} 日本語 done`;
  for (const width of [10, 17, 40, 200]) {
    const rows = wrapText(text, width);
    assert.equal(rows.join(''), text);
    assert.ok(rows.every((row) => row.replace(/[日本語]/g, 'xx').length <= width));
  }
  assert.deepEqual(wrapText('one two three', 10), ['one two ', 'three']);
});

test('footer items are dropped by priority but keep their order', () => {
  const items = [['aaaa', 1], ['bbbb', 3], ['cccc', 2], ['dddd', 3]].map(([text, priority]) => ({ text, priority }));
  assert.deepEqual(fitItems(items, 11, 2), ['aaaa · bbbb', 'cccc · dddd']);
  assert.deepEqual(fitItems(items, 11, 1), ['bbbb · dddd']);
});

test('NO_COLOR removes every style, and the workaround does not reach child processes', () => {
  const script = `
    import { PassThrough } from 'node:stream';
    import { loadTui } from './bin/ui/load-tui.mjs';
    await loadTui();
    const { render, Text } = await import('ink');
    const { default: React } = await import('react');
    const stdout = Object.assign(new PassThrough(), { columns: 80, rows: 24 });
    let output = '';
    stdout.on('data', (data) => { output += data; });
    render(React.createElement(Text, { color: 'red', bold: true }, 'text'), { stdout, debug: true }).unmount();
    console.log(JSON.stringify({ styled: output.includes('\\u001b[31m'), forced: process.env.FORCE_COLOR ?? null }));`;
  const run = (env) => {
    const { FORCE_COLOR, NO_COLOR, ...inherited } = process.env;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: root, encoding: 'utf8', env: { ...inherited, ...env },
    });
    return JSON.parse(result.stdout.trim().split('\n').at(-1));
  };
  assert.deepEqual(run({ FORCE_COLOR: '1' }), { styled: true, forced: '1' });
  assert.deepEqual(run({ FORCE_COLOR: '1', NO_COLOR: '1' }), { styled: false, forced: '1' });
  assert.deepEqual(run({ NO_COLOR: '1' }), { styled: false, forced: null });
});
