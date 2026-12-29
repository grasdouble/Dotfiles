import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  compareTable,
  findOutdated,
  parseModelPage,
  parseScores,
  profileTable,
  refreshScores,
  replaceTable,
  trackedModels,
} from '../.agents/skills/omp-presets/scripts/bench.mjs';

const SCRIPT = fileURLToPath(new URL('../.agents/skills/omp-presets/scripts/bench.mjs', import.meta.url));

const models = [
  ['anthropic', 'claude-opus-5'],
  ['anthropic', 'claude-opus-5-6'],
  ['anthropic', 'claude-haiku-4-5-20251001'],
  ['anthropic', 'claude-haiku-5-5'],
  ['github-copilot', 'claude-opus-5.6'],
  ['github-copilot', 'claude-opus-5.7'],
  ['github-copilot', 'claude-opus-5.8-1m'],
  ['openai-codex', 'gpt-6.2-astra'],
  ['openai-codex', 'gpt-6.3-astra'],
].map(([provider, id]) => ({ provider, id }));

test('findOutdated covers fallback keys and keeps providers apart', () => {
  const config = {
    modelRoles: { default: 'anthropic/claude-opus-5-6:high' },
    modelPresets: {
      'copilot-daily': { modelRoles: { default: 'github-copilot/claude-opus-5.6:high' } },
      'openai-daily': { modelRoles: { advisor: 'openai-codex/gpt-6.2-astra:medium' } },
      'omlx-fast': { modelRoles: { default: 'omlx/Ornith-1.5:low' } },
    },
    retry: { fallbackChains: { 'anthropic/claude-opus-5': ['anthropic/claude-opus-5-6:high'] } },
  };
  assert.deepEqual(
    findOutdated(config, models).map((o) => `${o.where} ${o.newest}`),
    [
      'copilot-daily.default claude-opus-5.7',
      'openai-daily.advisor gpt-6.3-astra',
      'fallbackChains key claude-opus-5-6',
    ],
  );
});

test('trackedModels keeps the newest versions and older ones still used', () => {
  const config = { modelPresets: { 'openai-daily': { modelRoles: { advisor: 'openai-codex/gpt-6.2-astra:medium' } } } };
  assert.deepEqual(
    trackedModels({ anthropic: ['opus', 'haiku'], 'openai-codex': ['astra'] }, [config], models),
    ['claude-opus-5-6', 'claude-haiku-5-5', 'gpt-6.3-astra', 'gpt-6.2-astra'],
  );
});

// The "no reasoning" column shifts every effort column of this page.
const page = (high, terminal) => parseModelPage(`
API pricing: $1 per 1M input tokens ($2.00 blended at 3:1)
## Reasoning-effort configurations
| Effort | Index | Rank | Categories |
| --- | --- | --- | --- |
| [no reasoning](u#none) | 40.0 | #9 | Coding 1 |
| [high](u#high) best | ${high} | #1 | Agents & tools 70 · Coding 80 |
| [max](u#max) | – | – |  |
### Coding
| Benchmark | no reasoning | high | max | Source |
| --- | --- | --- | --- | --- |
| [Cursor](b/cursor) not in index | 1% #1 | 55.5% #2 | – | x |
| [Vals only](b/vals) | – | – | 9% #1 | x |
### Agents & tools
| Benchmark | high | Source |
| --- | --- | --- |
| [Terminal](b/terminal) | ${terminal} | x |
### Maths
| Benchmark | high | Source |
| --- | --- | --- |
| [Sums](b/sums) | 99% #1 | x |
`);

test('parseModelPage reads columns by name', () => {
  const parsed = page('83.0', '61% #3');
  assert.deepEqual(parsed.efforts, { high: { index: '83.0', coding: '80', agents: '70' } });
  assert.equal(parsed.price, '2.00');
  assert.equal(parsed.benchmarks.get('b/cursor').values.high, '55.5%');
  assert.equal(parsed.benchmarks.has('b/sums'), false);
});

test('compareTable lists only the benchmarks every configuration has', () => {
  const table = compareTable([
    { id: 'a', effort: 'high', page: page('83.0', '61% #3') },
    { id: 'b', effort: 'high', page: page('80.0', '–') },
  ]);
  assert.match(table, /\| Coding \| Cursor \| 55\.5% \| 55\.5% \|/);
  assert.doesNotMatch(table, /Terminal|Vals only/);
  assert.match(table, /1 shared benchmarks/);
});

const scoresMarkdown = `---
snapshot: 2026-01-01
families:
  openai-codex: [sol, luna]
---
## Preset profiles

Intro.

| Preset | old |
| --- | --- |
| stale | row |

- Note.

## Anthropic

| Model | Effort | Index | Coding | Agents | Price |
| --- | --- | ---: | ---: | ---: | ---: |

## OpenAI

| Model | Effort | Index | Coding | Agents | Price |
| --- | --- | ---: | ---: | ---: | ---: |
| \`gpt-6-luna\` | low | 50.4 | 44 | 49 | 0.20 |
| \`gpt-6.2-sol\` | high | 74.5 | 77 | – | 4.00 |
`;

const roles = {
  default: 'openai-codex/gpt-6.2-sol:high',
  fast_worker: 'openai-codex/gpt-6-luna:low',
  good_worker: 'openai-codex/gpt-6.2-sol:high',
  advisor: 'openai-codex/gpt-6.2-sol:high',
};
const config = {
  modelRoles: roles,
  modelPresets: { 'openai-daily': { modelRoles: roles, defaultThinkingLevel: 'high' } },
  modelPreset: 'openai-daily',
};

test('profiles replace only their own table', () => {
  const next = replaceTable(scoresMarkdown, 'Preset profiles', profileTable(config, parseScores(scoresMarkdown)));
  assert.match(next, /\| `openai-daily` \| 75 \| 50 \| 75 \| 75 \| 4 \/ 0\.20 \/ 4 \/ 4 \|\n\n- Note\./);
  assert.doesNotMatch(next, /stale/);
  assert.match(next, /\| `gpt-6-luna` \| low \|/);
});

function scoresRoot(t) {
  const root = mkdtempSync(join(tmpdir(), 'omp-presets-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'config/omp'), { recursive: true });
  return { root, read: () => readFileSync(join(root, 'config/omp/model-scores.md'), 'utf8') };
}

const catalog = ['gpt-6.2-sol', 'gpt-6.3-sol', 'gpt-6-luna'].map((id) => ({ provider: 'openai-codex', id }));
const fetched = (failing) => async (id) => {
  if (id === failing) throw new Error('BenchLeader answered 404');
  return { price: '4.00', efforts: { low: { index: '60.0', coding: '60', agents: '60' }, high: { index: '70.0', coding: '70', agents: '–' } } };
};

test('refreshScores skips a new model without results', async (t) => {
  const { root, read } = scoresRoot(t);
  const warnings = [];
  const upgraded = {
    modelPresets: { 'openai-daily': { modelRoles: { ...roles, advisor: 'openai-codex/gpt-6.3-sol:high' } } },
  };
  await refreshScores(root, [{ config: upgraded }], scoresMarkdown, {
    models: catalog,
    fetch: fetched('gpt-6.3-sol'),
    warn: (message) => warnings.push(message),
  });
  assert.match(read(), /\| `gpt-6\.2-sol` \| high \| 70\.0 \|/);
  assert.doesNotMatch(read(), /\| `gpt-6\.3-sol` \|/);
  assert.match(read(), /\| `openai-daily` \| 70 \| 60 \| 70 \| – \| 4 \/ 4 \/ 4 \/ – \|/);
  assert.deepEqual(warnings, [
    'Skipped gpt-6.3-sol: BenchLeader answered 404',
    'openai-daily.advisor: no score row for gpt-6.3-sol high',
  ]);
});

test('refreshScores writes nothing when a recorded model is lost', async (t) => {
  const { root, read } = scoresRoot(t);
  writeFileSync(join(root, 'config/omp/model-scores.md'), scoresMarkdown);
  await assert.rejects(
    refreshScores(root, [{ config }], scoresMarkdown, { models: catalog, fetch: fetched('gpt-6-luna') }),
    /gpt-6-luna: BenchLeader answered 404/,
  );
  assert.equal(read(), scoresMarkdown);
});

function runCheck(t, mainConfig) {
  const { root, read } = scoresRoot(t);
  const yaml = (value) => `modelRoles: ${JSON.stringify(value.modelRoles)}
modelPresets:
  # Routine work.
  openai-daily:
    modelRoles: ${JSON.stringify(value.modelPresets['openai-daily'].modelRoles)}
    defaultThinkingLevel: ${value.modelPresets['openai-daily'].defaultThinkingLevel}
modelPreset: openai-daily
retry: ${JSON.stringify(value.retry ?? {})}
`;
  const write = (path, text) => writeFileSync(join(root, path), text);
  write('config/omp/config.yml', yaml(mainConfig));
  write('config/omp/config.professional.yml', yaml(mainConfig));
  write('config/omp/model-scores.md', scoresMarkdown);
  const run = (command) => spawnSync(process.execPath, [SCRIPT, command, '--root', root], { encoding: 'utf8' });
  return { run, scores: read };
}

test('check fails on stale profiles until they are rebuilt', (t) => {
  const { run, scores } = runCheck(t, config);
  const stale = run('check');
  assert.equal(stale.status, 1);
  assert.match(stale.stdout, /preset profiles are stale/);
  assert.equal(run('profiles').status, 0);
  assert.match(scores(), /`openai-daily` \| 75/);
  const fresh = run('check');
  assert.equal(fresh.status, 0, fresh.stdout);
});

test('check reports broken preset invariants', (t) => {
  const { run } = runCheck(t, {
    modelRoles: { ...roles, good_worker: 'openai-codex/gpt-6-luna:low' },
    modelPresets: {
      'openai-daily': { modelRoles: { ...roles, advisor: 'anthropic/claude-opus-5-6:high' }, defaultThinkingLevel: 'low' },
    },
    retry: { modelFallback: false, fallbackChains: { 'openai-codex/gpt-9-sol': ['anthropic/claude-opus-5-6'] } },
  });
  const { status, stdout } = run('check');
  assert.equal(status, 1);
  for (const problem of [
    'openai-daily.advisor is not a openai-codex model',
    'defaultThinkingLevel differs',
    'top-level modelRoles differ',
    'retry.modelFallback is false',
    'matches no selector',
    'crosses providers',
    'no score row for claude-opus-5-6 high',
  ]) assert.ok(stdout.includes(problem), `missing: ${problem}\n${stdout}`);
});
