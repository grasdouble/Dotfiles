import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { createState, showResults } from '../bin/ui/state.mjs';
import { manifest } from '../lib/programs/manager.mjs';
import { openDashboard } from './dashboard-harness.mjs';

const ENTER = '\r';
const DOWN = '\u001b[B';
const ESCAPE = '\u001b';
const PAGE_DOWN = '\u001b[6~';

for (const { name, key, installed, title } of [
  { name: 'install', key: ENTER, installed: [], title: /CONFIRM INSTALLATION/ },
  { name: 'reinstall', key: 'I', installed: ['jq'], title: /CONFIRM REINSTALLATION/ },
  { name: 'remove', key: 'R', installed: ['jq'], title: /CONFIRM REMOVAL/ },
]) {
  test(`${name} runs only after confirmation and hands over the displayed plan`, async (t) => {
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
    assert.deepEqual(ui.executed.map(({ confirmation: { plan } }) => [plan.operation, plan.steps.map(({ program }) => program.id)]), [
      [name, ['jq']],
    ]);
  });
}

test('keys typed while a review is being prepared or just shown never confirm it', async (t) => {
  const ui = await openDashboard(t, {
    inventory: { installed: ['jq'] },
    async onLoad(load, stdin) {
      if (load === 1) return;
      stdin.write('y');
      await delay(60);
      setImmediate(() => stdin.write('y'));
      setTimeout(() => stdin.write('y'), 20);
    },
  });
  await ui.press('/', 'jq', ENTER, 'i');
  await ui.settle();
  assert.match(ui.frame(), /CONFIRM REINSTALLATION/);
  assert.equal(ui.executed.length, 0);
  await ui.press('y');
  assert.equal(ui.executed.length, 1);
});

test('the catalog is usable while the inventory loads, and a review reuses that load', async (t) => {
  let finishLoad;
  const ui = await openDashboard(t, {
    onLoad: () => new Promise((resolve) => { finishLoad = resolve; }),
  });
  assert.match(ui.frame(), /Loading the Homebrew inventory/);
  assert.match(ui.frame(), /LOADING +Visual Studio Code/);
  await ui.press('/', 'jq', ENTER, ' ', ENTER);
  assert.match(ui.frame(), /Checking Homebrew before the review/);
  finishLoad();
  await ui.settle();
  assert.match(ui.frame(), /CONFIRM INSTALLATION/);
  assert.match(ui.frame(), /brew install --formula jq/);
  assert.equal(ui.loads(), 1);
});

test('cancelling a review while it is prepared keeps the catalog open', async (t) => {
  let finishLoad;
  const ui = await openDashboard(t, {
    onLoad: (load) => (load === 1 ? undefined : new Promise((resolve) => { finishLoad = resolve; })),
  });
  await ui.press('/', 'jq', ENTER, ' ', ENTER, '\u001b');
  finishLoad();
  await ui.settle();
  assert.doesNotMatch(ui.frame(), /CONFIRM/);
  assert.match(ui.frame(), /Cancelled/);
  assert.equal(ui.exits(), 0);
});

test('an unavailable brew info is shown in the catalog and in the review', async (t) => {
  const ui = await openDashboard(t, {
    inventory: { appdirError: 'brew info --json=v2 --installed failed:\nboom' },
  });
  assert.match(ui.frame(), /Moved apps cannot be detected: brew info.* boom/);
  await ui.press('/', 'jq', ENTER, ' ', ENTER);
  assert.match(ui.frame(), /App destinations are unknown.*boom/);
});

function finishedBatch(operation, outcomes) {
  const programs = Object.keys(outcomes).map((id) => manifest.programs.find((program) => program.id === id));
  return showResults(createState(), { operation }, {
    stopped: true,
    logFile: '/logs/programs-test.log',
    results: programs.map((program) => ({
      program,
      status: outcomes[program.id],
      reason: outcomes[program.id] === 'failed' ? 'brew install exited with status 1' : '',
      excerpt: outcomes[program.id] === 'failed' ? ['Error: permission denied'] : [],
    })),
  });
}

test('results show every outcome, and retry reviews only failed and not-run programs', async (t) => {
  const ui = await openDashboard(t, {
    initialState: finishedBatch('install', { jq: 'succeeded', go: 'failed', rust: 'not-run', slack: 'skipped' }),
    inventory: { installed: ['jq', 'slack'] },
  });
  for (const text of [
    /STOPPED/, /1 failed · 1 not run · 1 succeeded · 1 skipped/, /Go · failed: brew install exited with status 1/,
    /Error: permission denied/, /Rust · not run/, /jq · succeeded/, /Slack · skipped/, /Log: \/logs\/programs-test\.log/,
  ]) assert.match(ui.frame(), text);
  await ui.press('R');
  assert.match(ui.frame(), /CONFIRM INSTALLATION/);
  assert.equal(ui.executed.length, 0);
  await ui.press('y');
  assert.deepEqual(ui.executed[0].confirmation.plan.steps.map(({ program }) => program.id), ['go', 'rust']);
});

test('leaving the results returns to the catalog with failed programs still selected', async (t) => {
  const ui = await openDashboard(t, { initialState: finishedBatch('install', { jq: 'succeeded', go: 'failed' }) });
  await ui.press(ENTER);
  assert.match(ui.frame(), /\[CATALOG\]/);
  assert.match(ui.frame(), /\[x\] +AVAILABLE +Go/);
  assert.doesNotMatch(ui.frame(), /\[x\] +\w+ +jq/);
  assert.equal(ui.loads(), 1);
});

test('retrying a failed reinstall installs a program that Homebrew left uninstalled', async (t) => {
  const ui = await openDashboard(t, {
    initialState: finishedBatch('reinstall', { go: 'failed', jq: 'failed' }), inventory: { installed: ['jq'] },
  });
  await ui.press('r');
  assert.match(ui.frame(), /brew install --formula go/);
  assert.match(ui.frame(), /brew reinstall --formula jq/);
});

test('Escape clears the filter, then the selection, and never quits', async (t) => {
  const ui = await openDashboard(t);
  await ui.press(' ', '/', 'nothing-matches', ENTER);
  assert.match(ui.frame(), /No match · Esc to clear the filter/);
  assert.match(ui.frame(), /1 selected \(1 hidden\)/);
  await ui.press(ESCAPE);
  assert.match(ui.frame(), /1 selected \(0 hidden\) · Filter: press \//);
  await ui.press(ESCAPE);
  assert.match(ui.frame(), /0 selected/);
  await ui.press(ESCAPE, ESCAPE);
  assert.match(ui.frame(), /Press Q to quit/);
  assert.equal(ui.exits(), 0);
});

test('Escape while typing discards the filter, Enter keeps it', async (t) => {
  const ui = await openDashboard(t);
  await ui.press('/', 'jq', ESCAPE);
  assert.match(ui.frame(), new RegExp(`of ${manifest.programs.length}\\b`));
  await ui.press('/', 'jq', ENTER);
  assert.match(ui.frame(), /Filter: jq/);
  assert.match(ui.frame(), /1-1 of 1/);
});

test('the whole selection can be shown and cleared from a filtered category', async (t) => {
  const ui = await openDashboard(t);
  await ui.press(' ', DOWN, ' ', '/', 'jq', ENTER, ' ');
  assert.match(ui.frame(), /3 selected \(2 hidden\)/);
  await ui.press('s');
  assert.match(ui.frame(), /\[SELECTED\]/);
  assert.match(ui.frame(), /1-3 of 3/);
  assert.match(ui.frame(), /3 selected \(0 hidden\)/);
  await ui.press('C');
  assert.match(ui.frame(), /0 selected/);
  assert.match(ui.frame(), /No program is selected here/);
});

test('paging, jumping and vi keys move the cursor and keep it visible', async (t) => {
  const ui = await openDashboard(t, { columns: 80, rows: 24 });
  const names = manifest.programs.map(({ name }) => name);
  const focused = () => ui.frame().match(/› \[.\] \w+ +(.+?)  /)[1];
  const page = ui.frame().match(/\[ \]/g).length;
  await ui.press('j', 'j', 'k');
  assert.equal(focused(), names[1]);
  await ui.press('\u001b[6~');
  assert.equal(focused(), names[1 + page]);
  await ui.press('G');
  assert.equal(focused(), names.at(-1));
  assert.match(ui.frame(), new RegExp(`-${names.length} of ${names.length} · ↑ ${names.length - page}`));
  await ui.press('\u001b[6~');
  assert.equal(focused(), names.at(-1));
  await ui.press('k');
  assert.match(ui.frame(), new RegExp(`-${names.length} of`), 'moving up inside the page does not scroll');
  await ui.press('g');
  assert.equal(focused(), names[0]);
  await ui.press('\u001b[F', '\u001b[H', '\u001b[A');
  assert.equal(focused(), names.at(-1));
});

test('Enter and R without a selection explain what to do', async (t) => {
  const ui = await openDashboard(t);
  await ui.press(ENTER);
  assert.match(ui.frame(), /Nothing selected · Space selects, then Enter installs/);
  await ui.press('r');
  assert.match(ui.frame(), /then R removes/);
  assert.equal(ui.loads(), 1);
});

test('the footer lists only the actions that are possible now', async (t) => {
  const ui = await openDashboard(t, { inventory: { installed: ['jq'] } });
  assert.doesNotMatch(ui.frame(), /Enter install|R remove|I reinstall|C clear|A all|Esc clear filter|E error/);
  await ui.press('/', 'jq', ENTER);
  assert.match(ui.frame(), /I reinstall/);
  assert.match(ui.frame(), /Esc clear filter/);
  await ui.press(' ');
  for (const action of ['Enter install', 'R remove', 'C clear']) assert.ok(ui.frame().includes(action));
});

test('details open beside the list or above it, depending on the width', async (t) => {
  const ui = await openDashboard(t, { inventory: { installed: [] } });
  assert.match(ui.frame(), /INSTALL TO/);
  await ui.press('d');
  assert.doesNotMatch(ui.frame(), /INSTALL TO/);
  await ui.resize({ columns: 80, rows: 24 });
  await ui.press('d');
  assert.match(ui.frame(), /PROGRAM DETAILS/);
  assert.match(ui.frame(), /INSTALL TO +\/Applications\/Developments/);
  await ui.press(ESCAPE);
  assert.match(ui.frame(), /PROGRAM +TYPE/);
});

test('a hidden plan cannot be confirmed in a terminal that is too small', async (t) => {
  const ui = await openDashboard(t, { columns: 80, rows: 24 });
  await ui.press(' ', ENTER);
  assert.match(ui.frame(), /CONFIRM/);
  await ui.resize({ columns: 50, rows: 10 });
  assert.match(ui.frame(), /Terminal too small \(50x10\)/);
  await ui.press('y');
  assert.equal(ui.executed.length, 0);
  await ui.resize({ columns: 60, rows: 16 });
  assert.match(ui.frame(), /CONFIRM/);
  await ui.press('y');
  assert.equal(ui.executed.length, 1);
});

test('letter shortcuts ignore case, and Ctrl or Meta combinations do nothing', async (t) => {
  const ui = await openDashboard(t, { inventory: { installed: ['jq'] } });
  await ui.press('/', 'jq', ENTER, ' ');
  for (const key of ['\u0012', '\u001br', '\u0011', '\u001bq']) await ui.press(key);
  assert.doesNotMatch(ui.frame(), /CONFIRM/);
  assert.equal(ui.exits(), 0);
  await ui.press('D');
  assert.doesNotMatch(ui.frame(), /INSTALLED +VERSION|PACKAGE/);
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
  assert.match(ui.frame(), /Filter: visual studio▏/);
  assert.match(ui.frame(), /1-1 of 1/);
});

test('every row of a long plan can be reached at 80x24, including wrapped deletion paths', async (t) => {
  const target = `/Applications/${'Very Long Folder Name/'.repeat(8)}END-OF-PATH/Rectangle.app`;
  const installed = manifest.programs.filter(({ category }) => category === 'Tools').map(({ id }) => id);
  const ui = await openDashboard(t, {
    columns: 80, rows: 24, inventory: { installed, staleApps: { rectangle: [target] } },
  });
  const right = '\u001b[C';
  await ui.press(right, right, right, 'A', 'I');
  assert.match(ui.frame(), /CONFIRM REINSTALLATION/);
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
