import assert from 'node:assert/strict';
import test from 'node:test';
import { getMetadata, getOutdated } from '../lib/programs/homebrew-info.mjs';

const respond = (stdout, status = 0) => {
  const calls = [];
  const run = async (commandName, args) => {
    calls.push([commandName, ...args].join(' '));
    return { status, stdout: typeof stdout === 'string' ? stdout : JSON.stringify(stdout), stderr: status ? 'boom' : '' };
  };
  return { calls, run };
};

test('outdated versions are read by kind and short name, without pinned packages', async () => {
  const { calls, run } = respond({
    formulae: [
      { name: 'can1357/tap/omp', installed_versions: ['1.0', '1.1'], current_version: '2.0', pinned: false },
      { name: 'go', installed_versions: ['1.0'], current_version: '2.0', pinned: true },
    ],
    casks: [{ name: 'slack', installed_versions: ['4.4'], current_version: '4.5' }],
  });
  const { versions, error } = await getOutdated({ run });
  assert.equal(error, null);
  assert.deepEqual([...versions], [
    ['formula:omp', { installed: '1.0, 1.1', available: '2.0' }],
    ['cask:slack', { installed: '4.4', available: '4.5' }],
  ]);
  assert.deepEqual(calls, ['brew outdated --json=v2']);
});

test('failed and malformed outdated reports are explained', async () => {
  assert.match((await getOutdated(respond('', 1))).error, /brew outdated --json=v2 failed:\nboom/);
  assert.match((await getOutdated(respond('{'))).error, /invalid JSON/);
});

test('metadata comes from the package of the right kind', async () => {
  const { calls, run } = respond({ formulae: [], casks: [{ desc: 'Team chat', homepage: 'https://slack.com/' }] });
  assert.deepEqual(await getMetadata({ kind: 'cask', package: 'slack' }, { run }), {
    description: 'Team chat', homepage: 'https://slack.com/',
  });
  assert.deepEqual(calls, ['brew info --json=v2 --cask slack']);
});

test('a homepage that is not a web address is never offered', async () => {
  const { run } = respond({ formulae: [{ desc: 'x', homepage: 'file:///Applications/Calculator.app' }] });
  assert.equal((await getMetadata({ kind: 'formula', package: 'x' }, { run })).homepage, null);
});

test('reading about a package never adds its tap', async () => {
  const { calls, run } = respond({});
  const program = { kind: 'formula', package: 'can1357/tap/omp', installed: false };
  assert.ok((await getMetadata(program, { run })).unavailable);
  assert.deepEqual(calls, []);
  await getMetadata({ ...program, installed: true }, { run });
  assert.equal(calls.length, 1);
});
