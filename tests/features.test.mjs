import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { manifest } from '../lib/programs/manager.mjs';
import { openDashboard } from './dashboard-harness.mjs';

const ENTER = '\r';
const ESCAPE = '\u001b';
const DOWN = '\u001b[B';
const TAB = '\t';

const versions = new Map([
  ['cask:slack', { installed: '4.4', available: '4.5' }],
  ['formula:jq', { installed: '1.7', available: '1.8' }],
  ['formula:go', { installed: '1.0', available: '2.0' }],
]);
const loadOutdated = async () => ({ versions, error: null });
const planned = ({ executed }) => executed[0].confirmation.plan.steps.map(({ args }) => args.join(' '));

test('outdated programs show both versions and can be upgraded after confirmation', async (t) => {
  const ui = await openDashboard(t, { inventory: { installed: ['slack', 'jq', 'steam'] }, services: { loadOutdated } });
  assert.match(ui.frame(), /OUTDATED +Slack/);
  assert.match(ui.frame(), /AVAILABLE +Go /, 'only installed programs can be outdated');
  await ui.press('/', 'slack', ENTER);
  assert.match(ui.frame(), /UPDATE +4\.4 → 4\.5/);
  await ui.press('O');
  assert.match(ui.frame(), /CONFIRM UPGRADE/);
  assert.match(ui.frame(), /Slack · upgrade 4\.4 → 4\.5/);
  assert.match(ui.frame(), /run: brew upgrade --cask --appdir=\/Applications\/Communications slack/);
  await ui.press('y');
  assert.deepEqual(planned(ui), ['upgrade --cask --appdir=/Applications/Communications slack']);
});

test('an upgrade takes only the outdated part of a selection', async (t) => {
  const ui = await openDashboard(t, { inventory: { installed: ['slack', 'jq', 'steam'] }, services: { loadOutdated } });
  await ui.press(TAB, TAB, 'a', 'o');
  assert.match(ui.frame(), /upgrade 2 packages · skip 1 program without a known update/);
  await ui.press('y');
  assert.deepEqual(planned(ui), [
    'upgrade --formula jq', 'upgrade --cask --appdir=/Applications/Communications slack',
  ]);
});

test('upgrading an app in the wrong folder moves it like any other relocation', async (t) => {
  const target = '/Applications/Old/Slack.app';
  const ui = await openDashboard(t, {
    inventory: { installed: ['slack'], staleApps: { slack: [target] } }, services: { loadOutdated },
  });
  await ui.press('/', 'slack', ENTER, 'o');
  assert.match(ui.frame(), /brew reinstall --cask --appdir=\/Applications\/Communications slack/);
  assert.ok(ui.frame().includes(`DELETE after a successful reinstall: ${target}`));
});

test('an upgrade without a known update explains why and asks Homebrew nothing', async (t) => {
  let finish;
  const ui = await openDashboard(t, {
    inventory: { installed: ['jq'] }, services: { loadOutdated: () => new Promise((resolve) => { finish = resolve; }) },
  });
  await ui.press('/', 'jq', ENTER, 'o');
  assert.match(ui.frame(), /Still checking for updates/);
  finish({ versions: new Map(), error: null });
  await ui.settle();
  await ui.press('o');
  assert.match(ui.frame(), /jq has no known update/);
  assert.equal(ui.loads(), 1);
});

test('background results never change a pending confirmation or block the keys', async (t) => {
  let finish;
  const ui = await openDashboard(t, {
    inventory: { installed: ['slack'] }, services: { loadOutdated: () => new Promise((resolve) => { finish = resolve; }) },
  });
  await ui.press('/', 'slack', ENTER, 'i');
  const before = ui.frame();
  assert.match(before, /CONFIRM REINSTALLATION/);
  finish({ versions, error: 'brew outdated failed:\nboom' });
  await ui.settle();
  assert.equal(ui.frame(), before);
  await ui.press('n');
  assert.match(ui.frame(), /OUTDATED +Slack/);
  assert.match(ui.frame(), /Updates cannot be detected: brew outdated failed: boom/);
});

test('status views list available, installed and problematic programs', async (t) => {
  const ui = await openDashboard(t, {
    inventory: { installed: ['jq', 'steam', 'rectangle'], staleApps: { rectangle: ['/Old/Rectangle.app'] } }, services: { loadOutdated },
  });
  await ui.press(TAB);
  assert.match(ui.frame(), new RegExp(`\\[AVAILABLE\\][^]*of ${manifest.programs.length - 3}\\b`));
  await ui.press(TAB);
  assert.match(ui.frame(), /\[INSTALLED\][^]*1-3 of 3/);
  await ui.press(TAB);
  assert.match(ui.frame(), /\[ATTENTION\][^]*1-2 of 2/);
  assert.match(ui.frame(), /OUTDATED +jq/);
  assert.match(ui.frame(), /APPDIR OLD Rectangle/);
});

test('a profile selects its missing programs for the normal review', async (t) => {
  const [name, ids] = Object.entries(manifest.profiles)[0];
  const ui = await openDashboard(t, { columns: 80, rows: 24, inventory: { installed: [ids[0]] } });
  await ui.press('P');
  assert.match(ui.frame(), new RegExp(`› ${name} · ${ids.length} programs · 1 installed · ${ids.length - 1} missing`));
  await ui.press(ENTER);
  assert.match(ui.frame(), new RegExp(`${ids.length - 1} selected \\(0 hidden\\)`));
  assert.equal(ui.executed.length, 0);
  await ui.press(ENTER, 'y');
  assert.deepEqual(
    ui.executed[0].confirmation.plan.steps.map(({ program }) => program.id).sort(), ids.slice(1).sort(),
  );
});

test('the drift report is read-only, and its missing programs can be selected', async (t) => {
  let finish;
  const ui = await openDashboard(t, { services: { loadDrift: () => new Promise((resolve) => { finish = resolve; }) } });
  await ui.press('m', ENTER);
  assert.match(ui.frame(), /Comparing the catalog with Homebrew/);
  finish({ report: {
    missing: [{ id: 'jq', name: 'jq' }, { id: 'go', name: 'Go' }],
    unmanaged: [{ kind: 'cask', package: 'other-app', version: '3.1' }],
    appdirOutdated: [{ name: 'Rectangle', appdir: '/Applications/Tools' }],
  } });
  await ui.settle();
  assert.match(ui.frame(), /2 missing · 1 unmanaged · 1 moved/);
  assert.match(ui.frame(), /cask other-app 3\.1/);
  assert.match(ui.frame(), /Rectangle · expected in \/Applications\/Tools/);
  await ui.press('A');
  assert.match(ui.frame(), /2 selected \(0 hidden\)/);
  assert.equal(ui.executed.length, 0);
});

test('a failed drift report shows the Homebrew error', async (t) => {
  const ui = await openDashboard(t, { services: { loadDrift: async () => ({ error: 'brew leaves failed:\nboom' }) } });
  await ui.press('m', ENTER);
  assert.match(ui.frame(), /The report is unavailable/);
  assert.match(ui.frame(), /boom/);
});

for (const { task, presses, confirmed } of [
  { task: 'doctor', presses: 1, confirmed: false },
  { task: 'repair', presses: 2, confirmed: true },
  { task: 'update-preview', presses: 3, confirmed: false },
  { task: 'update', presses: 4, confirmed: true },
]) {
  test(`maintenance: ${task} ${confirmed ? 'needs a confirmation' : 'starts at once'}`, async (t) => {
    const ui = await openDashboard(t, { columns: 80, rows: 24 });
    await ui.press('m', ...Array(presses).fill(DOWN), ENTER);
    if (confirmed) {
      assert.match(ui.frame(), /CONFIRM/);
      assert.equal(ui.executed.length, 0);
      await ui.press('n', 'm', ...Array(presses).fill(DOWN), ENTER, 'y');
    }
    assert.deepEqual(ui.executed.map(({ confirmation }) => confirmation.task.id), [task]);
  });
}

test('details are read once, only for the program the cursor stops on', async (t) => {
  const read = [];
  const ui = await openDashboard(t, {
    services: {
      async loadMetadata({ id }) {
        read.push(id);
        return { description: `About ${id}`, homepage: 'https://example.com' };
      },
    },
  });
  await delay(300);
  await ui.press(DOWN + DOWN, 'j', 'j', 'k');
  await delay(300);
  assert.equal(read.length, 2);
  assert.equal(read[0], manifest.programs[0].id);
  assert.ok(ui.frame().includes(`About ${read[1]}`));
  await ui.press('g');
  await delay(300);
  assert.equal(read.length, 2);
});

test('the homepage is looked up when needed, then opened', async (t) => {
  let finish;
  const ui = await openDashboard(t, {
    columns: 80, rows: 24, services: { loadMetadata: () => new Promise((resolve) => { finish = resolve; }) },
  });
  await delay(300);
  assert.equal(finish, undefined, 'nothing is read while no details are shown');
  await ui.press('H');
  await delay(300);
  finish({ description: null, homepage: 'https://example.com/app' });
  await ui.settle();
  assert.deepEqual(ui.opened, ['https://example.com/app']);
});

test('a message never sends control characters to the terminal', async (t) => {
  const ui = await openDashboard(t, {
    columns: 80, rows: 24,
    services: { loadMetadata: async () => ({ unavailable: 'bad\u001b]0;title\u0007 name' }) },
  });
  await ui.press('h');
  await delay(300);
  await ui.settle();
  assert.match(ui.frame(), /No homepage: bad\]0;title name/);
});

test('moving on cancels a homepage lookup', async (t) => {
  let finish;
  const ui = await openDashboard(t, {
    columns: 80, rows: 24, services: { loadMetadata: () => new Promise((resolve) => { finish = resolve; }) },
  });
  await ui.press('h');
  await delay(300);
  await ui.press(DOWN);
  finish({ description: null, homepage: 'https://example.com/app' });
  await ui.settle();
  assert.deepEqual(ui.opened, []);
  await ui.press(ESCAPE);
  assert.equal(ui.exits(), 0);
});
