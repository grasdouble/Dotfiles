#!/usr/bin/env node
// Deterministic helpers for the omp-presets skill. See SKILL.md for when to run each command.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const CONFIGS = ['config/omp/config.yml', 'config/omp/config.professional.yml'];
const SCORES = 'config/omp/model-scores.md';
const CLOUD = { openai: 'openai-codex', copilot: 'github-copilot', anthropic: 'anthropic' };
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const ROLES = ['default', 'fast_worker', 'good_worker', 'advisor'];

// --- Selectors and versions ---------------------------------------------------

export function parseSelector(selector) {
  const slash = selector.indexOf('/');
  const [id, effort] = selector.slice(slash + 1).split(':');
  return { provider: selector.slice(0, slash), id, effort };
}

/** Family and version of a cloud model id; null for dated, long-context, or other variants. */
export function parseModel(id) {
  const claude = id.match(/^claude-([a-z]+)-(\d+)(?:[-.](\d))?$/);
  if (claude) return { family: claude[1], version: [Number(claude[2]), Number(claude[3] ?? 0)] };
  const gpt = id.match(/^gpt-(\d+)(?:\.(\d+))?-([a-z]+)$/);
  if (gpt) return { family: gpt[3], version: [Number(gpt[1]), Number(gpt[2] ?? 0)] };
  return null;
}

/** Id used by model-scores.md: Copilot writes Claude versions with a dot. */
export const scoreId = (id) => (id.startsWith('claude-') ? id.replaceAll('.', '-') : id);

const compareVersions = (a, b) => a[0] - b[0] || a[1] - b[1];

export function newestModel(models, provider, family) {
  let best = null;
  for (const model of models) {
    if (model.provider !== provider) continue;
    const parsed = parseModel(model.id);
    if (parsed?.family !== family) continue;
    if (!best || compareVersions(parsed.version, best.version) > 0) best = { id: model.id, version: parsed.version };
  }
  return best;
}

export function selectors(config) {
  const found = [];
  const addRoles = (where, roles = {}) => {
    for (const [role, selector] of Object.entries(roles)) found.push({ where: `${where}.${role}`, selector });
  };
  addRoles('modelRoles', config.modelRoles);
  for (const [name, preset] of Object.entries(config.modelPresets ?? {})) addRoles(name, preset.modelRoles);
  for (const [key, chain] of Object.entries(config.retry?.fallbackChains ?? {})) {
    if (key.includes('/') && !key.endsWith('*')) found.push({ where: 'fallbackChains key', selector: key });
    for (const selector of chain) found.push({ where: `fallbackChains[${key}]`, selector });
  }
  return found;
}

export function findOutdated(config, models) {
  return selectors(config).flatMap(({ where, selector }) => {
    const { provider, id } = parseSelector(selector);
    if (!Object.values(CLOUD).includes(provider)) return [];
    const current = parseModel(id);
    if (!current) return [];
    const newest = newestModel(models, provider, current.family);
    return newest && compareVersions(newest.version, current.version) > 0 ? [{ where, selector, newest: newest.id }] : [];
  });
}

// --- BenchLeader pages --------------------------------------------------------

const cells = (line) => line.split('|').slice(1, -1).map((cell) => cell.trim());

/** Scores per reasoning effort and every Coding and Agents result of a model page. */
export function parseModelPage(text) {
  const efforts = {};
  const benchmarks = new Map();
  let section = '';
  let header = null;
  for (const line of text.split('\n')) {
    if (line.startsWith('##')) {
      section = line.replace(/^#+\s*/, '');
      header = null;
      continue;
    }
    if (!line.startsWith('|')) continue;
    const row = cells(line);
    if (row[0] === 'Benchmark' || row[0] === 'Effort') {
      header = row;
      continue;
    }
    const link = row[0].match(/^\[([^\]]+)\]\(([^)]+)\)/);
    if (!header || !link) continue;
    const column = (name) => row[header.indexOf(name)] ?? '';
    if (section === 'Reasoning-effort configurations') {
      const index = Number.parseFloat(column('Index'));
      if (!EFFORTS.includes(link[1]) || Number.isNaN(index)) continue;
      const category = (name) => column('Categories').match(new RegExp(`${name} (\\d+)`))?.[1] ?? '–';
      efforts[link[1]] = { index: index.toFixed(1), coding: category('Coding'), agents: category('Agents & tools') };
    } else if (section === 'Coding' || section === 'Agents & tools') {
      const values = {};
      for (const effort of EFFORTS) {
        const value = column(effort).match(/^-?[\d.]+%?/)?.[0];
        if (header.includes(effort) && value) values[effort] = value;
      }
      // Keyed by URL: two publishers can use the same benchmark name.
      benchmarks.set(link[2], { section, name: link[1], values });
    }
  }
  const price = text.match(/\(\$([\d.]+) blended/)?.[1];
  return { efforts, benchmarks, price: price && Number(price).toFixed(2) };
}

/** Markdown table of every benchmark that has a result for all the configurations. */
export function compareTable(configurations) {
  const [first, ...rest] = configurations;
  const rows = [];
  for (const [url, { section, name, values }] of first.page.benchmarks) {
    const results = [values[first.effort], ...rest.map((c) => c.page.benchmarks.get(url)?.values[c.effort])];
    if (results.every(Boolean)) rows.push(`| ${section} | ${name} | ${results.join(' | ')} |`);
  }
  const titles = configurations.map((c) => `\`${c.id}\` ${c.effort}`);
  return [
    `| Category | Benchmark | ${titles.join(' | ')} |`,
    `| --- | --- | ${titles.map(() => '---:').join(' | ')} |`,
    ...rows,
    '',
    `${rows.length} shared benchmarks.`,
  ].join('\n');
}

// --- model-scores.md ----------------------------------------------------------

export function parseScores(markdown) {
  const scores = new Map();
  const row = /^\| `([^`]+)` \| (low|medium|high|xhigh|max) \| ([\d.]+) \| (\d+|–) \| (\d+|–) \| ([\d.]+) \|$/gm;
  for (const [, id, effort, index, , , price] of markdown.matchAll(row)) {
    scores.set(`${id}:${effort}`, { index: Number(index), price: Number(price) });
  }
  return scores;
}

export function replaceTable(markdown, heading, table) {
  const pattern = new RegExp(`(^## ${heading}\\n(?:(?!\\||## ).*\\n)*)(?:\\|.*\\n)+`, 'm');
  if (!pattern.test(markdown)) throw new Error(`No table under "## ${heading}"`);
  return markdown.replace(pattern, (_, intro) => `${intro}${table}\n`);
}

const cloudPresets = (config) =>
  Object.entries(config.modelPresets ?? {}).filter(([name]) => name.split('-')[0] in CLOUD);

const formatPrice = (price) => (Number.isInteger(price) ? String(price) : price.toFixed(2));

/** A role whose model has no score row yet shows "–" and is passed to `warn`. */
export function profileTable(config, scores, warn = () => {}) {
  const rows = cloudPresets(config).map(([name, preset]) => {
    const results = ROLES.map((role) => {
      const { id, effort } = parseSelector(preset.modelRoles[role]);
      const result = scores.get(`${scoreId(id)}:${effort}`);
      if (!result) warn(`${name}.${role}: no score row for ${scoreId(id)} ${effort}`);
      return result;
    });
    const index = results.map((r) => (r ? Math.round(r.index) : '–')).join(' | ');
    return `| \`${name}\` | ${index} | ${results.map((r) => (r ? formatPrice(r.price) : '–')).join(' / ')} |`;
  });
  return [
    `| Preset | ${ROLES.map((role) => `\`${role}\``).join(' | ')} | Price (same order) |`,
    '| --- | ---: | ---: | ---: | ---: | --- |',
    ...rows,
  ].join('\n');
}

// --- Repository invariants ----------------------------------------------------

function uncommentedPresets(text) {
  const lines = text.split('\n');
  const missing = [];
  for (let i = lines.indexOf('modelPresets:') + 1; i > 0 && i < lines.length && !/^\S/.test(lines[i]); i++) {
    const name = lines[i].match(/^ {2}([\w.-]+):\s*$/)?.[1];
    if (name && name.split('-')[0] in CLOUD && !lines[i - 1].startsWith('  #')) missing.push(name);
  }
  return missing;
}

/**
 * Problems found in `files` ([{ name, text, config }], main config first) and the scores record.
 * Roles without a score row go to `warn`: a new model may have no results yet.
 */
export function checkRepository(files, markdown, warn) {
  const problems = [];
  const [main, ...others] = files;
  for (const { name: file, text, config } of files) {
    const report = (message) => problems.push(`${file}: ${message}`);
    for (const preset of uncommentedPresets(text)) report(`${preset} has no comment above its name`);
    for (const [name, preset] of cloudPresets(config)) {
      const provider = CLOUD[name.split('-')[0]];
      for (const role of ROLES) {
        const selector = preset.modelRoles?.[role];
        if (!selector) report(`${name} has no ${role}`);
        else if (parseSelector(selector).provider !== provider) report(`${name}.${role} is not a ${provider} model`);
      }
      const effort = preset.modelRoles?.default && parseSelector(preset.modelRoles.default).effort;
      if (preset.defaultThinkingLevel !== effort) report(`${name}: defaultThinkingLevel differs from the default role effort`);
    }
    const active = config.modelPresets?.[config.modelPreset];
    if (!active) report(`active preset ${config.modelPreset} does not exist`);
    else if (ROLES.some((role) => active.modelRoles[role] !== config.modelRoles?.[role])) {
      report(`top-level modelRoles differ from ${config.modelPreset}`);
    }
    const chains = Object.entries(config.retry?.fallbackChains ?? {});
    if (chains.length && config.retry.modelFallback === false) report('fallbackChains are inert: retry.modelFallback is false');
    const used = new Set(selectors({ ...config, retry: undefined }).map((s) => s.selector.split(':')[0]));
    for (const [key, chain] of chains) {
      if (!key.includes('/') || key.endsWith('*')) continue;
      if (!used.has(key)) report(`fallback chain ${key} matches no selector`);
      const { provider } = parseSelector(key);
      if (chain.some((entry) => parseSelector(entry).provider !== provider)) report(`fallback chain ${key} crosses providers`);
    }
  }
  for (const { name: file, config } of others) {
    for (const [name, preset] of Object.entries(config.modelPresets ?? {})) {
      if (JSON.stringify(preset) !== JSON.stringify(main.config.modelPresets[name])) {
        problems.push(`${file}: ${name} differs from ${main.name}`);
      }
    }
  }
  try {
    if (!markdown.includes(`${profileTable(main.config, parseScores(markdown), warn)}\n`)) {
      problems.push(`${SCORES}: preset profiles are stale, run "bench.mjs profiles"`);
    }
  } catch (error) {
    problems.push(`${SCORES}: ${error.message}`);
  }
  return problems;
}

// --- Commands -----------------------------------------------------------------

// Ruby ships with macOS; the repository has no YAML dependency.
function parseYaml(text) {
  const program = 'puts JSON.generate(YAML.safe_load(STDIN.read, permitted_classes: [Date], aliases: true))';
  return JSON.parse(execFileSync('ruby', ['-ryaml', '-rjson', '-rdate', '-e', program], { input: text, encoding: 'utf8' }));
}

const listModels = () =>
  JSON.parse(execFileSync('omp', ['models', '--kind', 'chat', '--json'], { encoding: 'utf8', maxBuffer: 32 << 20 })).models;

async function fetchPage(id) {
  const slug = id.replaceAll('.', '-');
  const response = await fetch(`https://www.benchleader.com/models/${slug}`, {
    headers: { Accept: 'text/markdown' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`BenchLeader answered ${response.status}`);
  return parseModelPage(await response.text());
}

/** Newest version of each tracked family, plus the older versions still used by a preset. */
export function trackedModels(families, configs, models) {
  const used = configs
    .flatMap(selectors)
    .map(({ selector }) => parseSelector(selector))
    .filter(({ provider, id }) => Object.values(CLOUD).includes(provider) && parseModel(id))
    .map(({ id }) => scoreId(id));
  const newest = Object.entries(families).flatMap(([provider, names]) =>
    names.map((family) => newestModel(models, provider, family)?.id).filter(Boolean),
  );
  const order = Object.values(families).flat();
  return [...new Set([...newest.map(scoreId), ...used])].sort((a, b) => {
    const [x, y] = [parseModel(a), parseModel(b)];
    return order.indexOf(x.family) - order.indexOf(y.family) || compareVersions(y.version, x.version);
  });
}

/**
 * Rewrite the generated tables. A new model without results is skipped with a warning;
 * losing a model that is already recorded aborts, so that nothing is written.
 */
export async function refreshScores(root, files, markdown, { models, fetch = fetchPage, warn = console.warn }) {
  const front = parseYaml(markdown.match(/^---\n([\s\S]*?)\n---\n/)[1]);
  const ids = trackedModels(front.families, files.map((f) => f.config), models);
  const recorded = new Set([...parseScores(markdown).keys()].map((key) => key.split(':')[0]));
  const pages = await Promise.all(ids.map(async (id) => {
    try {
      const page = await fetch(id);
      if (!page.price || !Object.keys(page.efforts).length) throw new Error('no scores on its BenchLeader page');
      return { id, ...page };
    } catch (error) {
      const message = `${id}: ${error.message}`;
      if (recorded.has(id)) throw new Error(message);
      warn(`Skipped ${message}`);
      return null;
    }
  }));
  const table = (prefix) => [
    '| Model | Effort | Index | Coding | Agents | Price |',
    '| --- | --- | ---: | ---: | ---: | ---: |',
    ...pages.filter((page) => page?.id.startsWith(prefix)).flatMap(({ id, efforts, price }) =>
      EFFORTS.filter((e) => efforts[e]).map(
        (e) => `| \`${id}\` | ${e} | ${efforts[e].index} | ${efforts[e].coding} | ${efforts[e].agents} | ${price} |`,
      ),
    ),
  ].join('\n');
  const now = new Date();
  const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  let next = markdown.replace(/^snapshot: .*$/m, `snapshot: ${today}`);
  next = replaceTable(next, 'Anthropic', table('claude-'));
  next = replaceTable(next, 'OpenAI', table('gpt-'));
  next = replaceTable(next, 'Preset profiles', profileTable(files[0].config, parseScores(next), warn));
  writeFileSync(join(root, SCORES), next);
  return pages.filter(Boolean).length;
}

const USAGE = `Usage: bench.mjs <command> [--root <repository>]
  outdated                      selectors with a newer version of their family
  check                         offline consistency of the presets and the scores record
  profiles                      rebuild the preset profiles table (offline)
  scores                        refresh the score tables from BenchLeader
  compare <model:effort> ...    every benchmark shared by the configurations`;

async function main(argv) {
  const args = [...argv];
  const flag = args.indexOf('--root');
  const root = flag === -1 ? fileURLToPath(new URL('../../../../', import.meta.url)) : resolve(args.splice(flag, 2)[1]);
  const [command, ...rest] = args;
  const read = (path) => readFileSync(join(root, path), 'utf8');
  const files = () => CONFIGS.map((name) => {
    const text = read(name);
    return { name, text, config: parseYaml(text) };
  });

  if (command === 'outdated') {
    const models = listModels();
    const found = files().flatMap(({ name, config }) => findOutdated(config, models).map((o) => ({ name, ...o })));
    for (const o of found) console.log(`${o.name} ${o.where}: ${o.selector} -> ${o.newest}`);
    if (!found.length) console.log('All cloud selectors use the newest version of their family.');
  } else if (command === 'check') {
    const warnings = [];
    const problems = checkRepository(files(), read(SCORES), (warning) => warnings.push(warning));
    for (const message of [...problems, ...warnings]) console.log(message);
    if (problems.length) process.exitCode = 1;
    else console.log(warnings.length ? 'No inconsistency, but some roles have no scores.' : 'Presets and scores are consistent.');
  } else if (command === 'profiles') {
    const markdown = read(SCORES);
    const table = profileTable(files()[0].config, parseScores(markdown), console.warn);
    writeFileSync(join(root, SCORES), replaceTable(markdown, 'Preset profiles', table));
    console.log('Preset profiles rebuilt.');
  } else if (command === 'scores') {
    const count = await refreshScores(root, files(), read(SCORES), { models: listModels() });
    console.log(`Refreshed ${count} models. Review the model groups, comparisons, and agents ranking by hand.`);
  } else if (command === 'compare' && rest.length > 1) {
    const configurations = await Promise.all(rest.map(async (arg) => {
      const { id, effort } = parseSelector(arg);
      const page = await fetchPage(scoreId(id));
      if (!page.efforts[effort]) throw new Error(`${arg}: no results at this effort`);
      return { id: scoreId(id), effort, page };
    }));
    console.log(compareTable(configurations));
  } else {
    console.error(USAGE);
    process.exitCode = 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
