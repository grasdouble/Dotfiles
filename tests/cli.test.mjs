import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { resolveReinstallSelection } from '../lib/programs/reinstall-selection.mjs';
import { buildActiveManifest, getInventory, manifest } from '../lib/programs/manager.mjs';
import { statusFor } from '../bin/ui/program-status.mjs';


const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'bin/dotfiles.mjs');
const launcher = path.join(root, 'main.sh');

function runCli(args, { formulas = [], casks = [], leaves = [], caskInfo = '{"casks":[]}', keepHome = false, setup, failBrewReinstall = false, failBrewList = '', brewListError = '', fakeInstallRoot, viaLauncher = false } = {}) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'dotfiles-cli-'));
  const bin = path.join(temp, 'bin');
  fs.mkdirSync(bin);
  const brew = path.join(bin, 'brew');
  const resolvedCaskInfo = typeof caskInfo === 'function' ? caskInfo(temp) : caskInfo;
  fs.writeFileSync(brew, `#!/bin/sh\nif [ "$1" = "--prefix" ]; then printf '/opt/homebrew\\n'; exit 0; fi\nif [ "$1" = "list" ] && [ "$2" = "--$FAIL_BREW_LIST" ]; then\n  printf '%s\\n' "$BREW_LIST_ERROR" >&2\n  exit 1\nfi\nif [ "$1" = "reinstall" ]; then\n  printf '%s\\n' "$*" >> "$HOME/brew-actions"\n  if [ "$FAIL_BREW_REINSTALL" = "1" ]; then exit 1; fi\n  if [ -n "$FAKE_INSTALL_ROOT" ]; then\n    for arg in "$@"; do case "$arg" in --appdir=*) appdir="\${arg#--appdir=}";; esac; done\n    mkdir -p "$FAKE_INSTALL_ROOT$appdir/LM Studio.app"\n  fi\nfi\ncase "$1 $2" in\n  'list --formula') printf '%s\\n' ${formulas.map((value) => `'${value.replaceAll("'", "'\\''")}'`).join(' ')} ;;\n  'list --cask') printf '%s\\n' ${casks.map((value) => `'${value.replaceAll("'", "'\\''")}'`).join(' ')} ;;\n  'leaves ') printf '%s\\n' ${leaves.map((value) => `'${value.replaceAll("'", "'\\''")}'`).join(' ')} ;;\n  'info --json=v2') printf 'called\\n' >> "$HOME/brew-info-calls"; printf '%s\\n' '${resolvedCaskInfo}' ;;\n  *) exit 0 ;;\nesac\n`);
  fs.chmodSync(brew, 0o755);
  setup?.(temp);
  const result = spawnSync(viaLauncher ? 'bash' : process.execPath, [viaLauncher ? launcher : cli, ...args], {
    cwd: root,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${bin}:${path.dirname(process.execPath)}:${process.env.PATH}`,
      TERM: 'dumb',
      LOG_DIR: path.join(temp, 'logs'),
      HOME: temp,
      FAIL_BREW_REINSTALL: failBrewReinstall ? '1' : '0',
      FAIL_BREW_LIST: failBrewList,
      BREW_LIST_ERROR: brewListError,
      FAKE_INSTALL_ROOT: typeof fakeInstallRoot === 'function' ? fakeInstallRoot(temp) : fakeInstallRoot || '',
    },
  });
  if (!keepHome) fs.rmSync(temp, { recursive: true, force: true });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr, home: keepHome ? temp : null };
}

test('shell launcher prints CLI usage by default and for explicit help', () => {
  for (const args of [[], ['--help'], ['-h']]) {
    const result = runCli(args, { viaLauncher: true });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^Usage:/m);
    assert.match(result.stdout, /dotfiles list \[--category NAME\] \[--json\]/);
    assert.match(result.stdout, /^  dotfiles --tui\s+Open the interactive program manager$/m);
    assert.match(result.stdout, /dotfiles doctor \[--repair\]/);
    assert.doesNotMatch(result.stdout, /Checking prerequisites/);
  }
});

test('shell launcher requires a terminal for --tui', () => {
  const result = runCli(['--tui'], { viaLauncher: true });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /Interactive mode requires a terminal/);
});

test('shell launcher accepts long command aliases and forwards their arguments', () => {
  const options = { viaLauncher: true, casks: ['rectangle'] };
  const list = runCli(['--list', '--category', 'Tools', '--json'], options);
  assert.equal(list.status, 0, list.stderr);
  const programs = JSON.parse(list.stdout);
  assert.ok(programs.every(({ category }) => category === 'Tools'));
  assert.equal(programs.find(({ id }) => id === 'rectangle').installed, true);

  const profiles = runCli(['--profiles'], options);
  assert.equal(profiles.status, 0, profiles.stderr);
  assert.match(profiles.stdout, /^pro: .*\bcolima\b/m);

  for (const flag of ['--drift', '--dirft']) {
    const drift = runCli([flag, '--json'], options);
    assert.equal(drift.status, 0, drift.stderr);
    assert.ok(JSON.parse(drift.stdout).missing.some(({ id }) => id === 'clop'));
  }

  const install = runCli(['--install', 'jq', '--dry-run'], options);
  assert.equal(install.status, 0, install.stderr);
  assert.match(install.stdout, /brew "install" "--formula" "jq"/);

  const remove = runCli(['--remove', 'rectangle', '--dry-run'], options);
  assert.equal(remove.status, 0, remove.stderr);
  assert.match(remove.stdout, /brew "uninstall" "--cask" "rectangle"/);
});

const staleToolVersions = 'deleted-worktree/config/asdf/tool-versions';

function setupBrokenAsdf(home) {
  fs.symlinkSync(path.join(home, staleToolVersions), path.join(home, '.tool-versions'));
  fs.writeFileSync(path.join(home, 'bin', 'node'), `#!/bin/sh
[ "$1" = '--version' ] || exit 2
if [ ! -r "$HOME/.tool-versions" ]; then
  printf 'No version is set for command node\\n' >&2
  exit 1
fi
printf 'v26.13.1\\n'
`, { mode: 0o755 });
}

test('doctor reports a broken tool-versions link and the Node error without changing the home', (t) => {
  const result = runCli(['--doctor'], { viaLauncher: true, keepHome: true, setup: setupBrokenAsdf });
  t.after(() => fs.rmSync(result.home, { recursive: true, force: true }));
  assert.equal(result.status, 0, result.stderr);
  const oldTarget = path.join(result.home, staleToolVersions);
  assert.match(result.stdout, /~\/\.tool-versions \(broken symlink\) → /);
  assert.ok(result.stdout.includes(oldTarget));
  assert.match(result.stdout, /Node\.js failed to start/);
  assert.match(result.stdout, /No version is set for command node/);
  assert.equal(fs.readlinkSync(path.join(result.home, '.tool-versions')), oldTarget);
  assert.equal(fs.existsSync(path.join(result.home, '.p10k.zsh')), false);
  assert.equal(fs.existsSync(path.join(result.home, '.dotfiles-logs')), false);
});

test('doctor --repair restores Dotfiles links before checking Node', (t) => {
  const result = runCli(['doctor', '--repair'], { viaLauncher: true, keepHome: true, setup: setupBrokenAsdf });
  t.after(() => fs.rmSync(result.home, { recursive: true, force: true }));
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /~\/\.tool-versions \(repaired\)/);
  assert.match(result.stdout, /Node\.js v26\.13\.1/);
  assert.equal(fs.readlinkSync(path.join(result.home, '.tool-versions')), path.join(root, 'config/asdf/tool-versions'));
  assert.equal(fs.readlinkSync(path.join(result.home, '.p10k.zsh')), path.join(root, 'config/zsh/p10k.zsh'));
});

test('doctor --repair preserves user files and valid or unrelated links', (t) => {
  for (const kind of ['file', 'valid link', 'broken link']) {
    const result = runCli(['--doctor', '--repair'], {
      viaLauncher: true,
      keepHome: true,
      setup(home) {
        const config = path.join(home, '.tool-versions');
        if (kind === 'file') fs.writeFileSync(config, 'nodejs system\n');
        else {
          if (kind === 'valid link') fs.writeFileSync(path.join(home, 'custom-versions'), 'nodejs system\n');
          fs.symlinkSync('custom-versions', config);
        }
      },
    });
    t.after(() => fs.rmSync(result.home, { recursive: true, force: true }));
    assert.equal(result.status, 0, result.stderr);
    const config = path.join(result.home, '.tool-versions');
    if (kind === 'file') {
      assert.equal(fs.lstatSync(config).isFile(), true);
      assert.equal(fs.readFileSync(config, 'utf8'), 'nodejs system\n');
    } else {
      assert.equal(fs.readlinkSync(config), 'custom-versions');
    }
  }
});

test('doctor rejects --repair with --dry-run without changing links', (t) => {
  const result = runCli(['--doctor', '--repair', '--dry-run'], { viaLauncher: true, keepHome: true, setup: setupBrokenAsdf });
  t.after(() => fs.rmSync(result.home, { recursive: true, force: true }));
  assert.equal(result.status, 2);
  assert.match(result.stderr, /--repair cannot be combined with --dry-run/);
  assert.equal(fs.readlinkSync(path.join(result.home, '.tool-versions')), path.join(result.home, staleToolVersions));
});

test('each category catalog separates formula and cask arrays', () => {
  const index = JSON.parse(fs.readFileSync(path.join(root, 'config/programs.json'), 'utf8'));
  const catalogEntries = index.categories.flatMap(({ name, file }) => {
    const catalog = JSON.parse(fs.readFileSync(path.join(root, 'config/programs/catalog', file), 'utf8'));
    assert.deepEqual(Object.keys(catalog).sort(), ['cask', 'formula'], `${file} should expose only type arrays`);
    for (const entries of [catalog.cask, catalog.formula]) {
      assert.ok(Array.isArray(entries));
      assert.ok(entries.every((entry) => !Object.hasOwn(entry, 'category')), `${file} repeats its category`);
    }
    return [
      ...catalog.cask.map((entry) => ({ ...entry, kind: 'cask', category: name })),
      ...catalog.formula.map((entry) => ({ ...entry, kind: 'formula', category: name })),
    ];
  });
  const expectedCategories = new Map(catalogEntries.map(({ id, category }) => [id, category]));
  const ids = new Set(catalogEntries.map(({ id }) => id));
  for (const program of manifest.programs) {
    assert.ok(ids.has(program.id), `missing catalog entry ${program.id}`);
    assert.equal(program.category, expectedCategories.get(program.id));
  }
});

test('catalog exposes unique IDs and every profile resolves', () => {
  const catalog = manifest;
  const ids = new Set(catalog.programs.map(({ id }) => id));
  assert.equal(ids.size, catalog.programs.length);
  assert.ok(catalog.programs.every(({ active }) => active === true));
  assert.deepEqual(
    catalog.programs.filter(({ id }) => ['qemu', 'docker', 'docker-buildx', 'tree-sitter-cli', 'cakebrew'].includes(id)).map(({ id }) => id),
    [],
  );
  assert.deepEqual([...new Set(catalog.programs.map(({ category }) => category))], [
    'Development', 'Languages', 'Tools', 'Communication', 'Office', 'Games', 'Others', 'AI',
  ]);
  for (const [name, members] of Object.entries(catalog.profiles)) {
    for (const id of members) assert.ok(ids.has(id), `${name} contains unknown ${id}`);
  }
});

test('inactive programs stay in source but are removed from profiles', () => {
  const source = {
    version: 1,
    programs: [
      { id: 'editor', active: true },
      { id: 'archive', active: false },
    ],
    profiles: { development: ['editor', 'archive'] },
  };
  const active = buildActiveManifest(source);
  assert.deepEqual(active.programs, [source.programs[0]]);
  assert.deepEqual(active.profiles, { development: ['editor'] });
  assert.equal(source.programs.length, 2);
});

test('list reports inventory state and filters by category', () => {
  const result = runCli(['list', '--category', 'Tools', '--json'], { casks: ['rectangle'] });
  assert.equal(result.status, 0, result.stderr);
  const entries = JSON.parse(result.stdout);
  assert.ok(entries.length > 1);
  assert.ok(entries.every(({ category }) => category === 'Tools'));
  assert.equal(entries.find(({ id }) => id === 'rectangle').installed, true);
  assert.equal(entries.find(({ id }) => id === 'clop').installed, false);
});
for (const kind of ['cask', 'formula']) {
  test(`list explains a failed ${kind} inventory without losing the other package kind`, () => {
    const reason = `Error: Refusing to load ${kind} example/tool/tool from untrusted tap example/tool.`;
    const result = runCli(['list', '--json'], {
      formulas: ['jq 1.8.0'],
      casks: ['rectangle 0.83.0'],
      failBrewList: kind,
      brewListError: reason,
    });
    assert.equal(result.status, 1);
    assert.ok(result.stderr.includes(`brew list --${kind} --versions failed:`));
    assert.ok(result.stderr.includes(reason));
    const entries = JSON.parse(result.stdout);
    assert.ok(entries.filter((program) => program.kind === kind).every(({ installed, version }) =>
      installed === null && version === null));
    const knownId = kind === 'cask' ? 'jq' : 'rectangle';
    assert.equal(entries.find(({ id }) => id === knownId).installed, true);
    const availableId = kind === 'cask' ? 'go' : 'clop';
    assert.equal(entries.find(({ id }) => id === availableId).installed, false);
  });
}

test('list explains a Homebrew failure even when stderr is empty', () => {
  const result = runCli(['list'], { failBrewList: 'cask' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /brew list --cask --versions failed:\nExited with status 1\./);
  assert.match(result.stdout, /rectangle.*unknown/);
});

test('drift reports the Homebrew error instead of crashing on an unavailable inventory', () => {
  const reason = 'Error: Refusing to load cask example/tool/tool from untrusted tap example/tool.';
  const result = runCli(['drift', '--json'], { failBrewList: 'cask', brewListError: reason });
  assert.equal(result.status, 2);
  assert.equal(result.stdout, '');
  assert.ok(result.stderr.includes(reason));
  assert.doesNotMatch(result.stderr, /TypeError|Cannot read properties/);
});

for (const operation of ['install', 'reinstall', 'remove']) {
  test(`${operation} refuses an unknown cask state while still handling known formulae`, () => {
    const reason = 'Error: Refusing to load cask example/tool/tool from untrusted tap example/tool.';
    const result = runCli([operation, 'rectangle', 'jq', '--dry-run'], {
      formulas: operation === 'install' ? [] : ['jq 1.8.0'],
      failBrewList: 'cask',
      brewListError: reason,
    });
    assert.equal(result.status, 1);
    assert.ok(result.stderr.includes(reason));
    assert.match(result.stderr, /Cannot determine whether Rectangle is installed/);
    assert.ok(result.stdout.includes(`brew "${operation === 'remove' ? 'uninstall' : operation}" "--formula" "jq"`));
    assert.doesNotMatch(result.stdout, /brew .*"rectangle"/);
  });
}


test('list rejects a category option without a value', () => {
  const result = runCli(['list', '--category', '--json']);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /--category requires a category name/);
});

test('list exposes Go and Rust under Languages', () => {
  const result = runCli(['list', '--category', 'Languages', '--json'], {
    formulas: ['go 1.24.0', 'rust 1.84.0'],
  });
  assert.equal(result.status, 0, result.stderr);
  const entries = JSON.parse(result.stdout);
  assert.deepEqual(entries.map(({ id }) => id), ['go', 'rust']);
  assert.ok(entries.every(({ category }) => category === 'Languages'));
});

test('list exposes installed formula and cask versions and leaves missing versions null', () => {
  const result = runCli(['list', '--json'], {
    formulas: ['jq 1.8.0'],
    casks: ['rectangle 0.83.0', 'spotify'],
  });
  assert.equal(result.status, 0, result.stderr);
  const entries = JSON.parse(result.stdout);
  assert.equal(entries.find(({ id }) => id === 'jq').version, '1.8.0');
  assert.equal(entries.find(({ id }) => id === 'rectangle').version, '0.83.0');
  assert.equal(entries.find(({ id }) => id === 'spotify').version, null);
  assert.equal(entries.find(({ id }) => id === 'spotify').installed, true);

  const text = runCli(['list', '--category', 'Tools'], { casks: ['rectangle 0.83.0'] });
  assert.match(text.stdout, /rectangle.*installed · 0\.83\.0/);
});

test('list skips Homebrew cask metadata when no managed app cask is installed', () => {
  const result = runCli(['list', '--json'], { casks: ['unmanaged-app 1.0'], keepHome: true });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.existsSync(path.join(result.home, 'brew-info-calls')), false);
  fs.rmSync(result.home, { recursive: true, force: true });
});

test('drift reports missing catalog programs, unmanaged packages, and changed app destinations', () => {
  const result = runCli(['drift', '--json'], {
    formulas: [
      'jq 1.8.0',
      'custom/tap/extra-tool 2.4.0',
      'dependency-only 0.9',
      'asdf 0.20.2',
      'git 2.56.0',
      'zsh 5.9.2',
      'qemu 11.1.3',
      'docker 29.9.2',
      'docker-buildx 0.38.1',
      'tree-sitter-cli 0.27.1',
    ],
    leaves: ['custom/tap/extra-tool', 'asdf', 'git', 'zsh', 'qemu', 'docker', 'docker-buildx', 'tree-sitter-cli'],
    casks: ['rectangle 0.83.0', 'scummvm-app 2026.4.0', 'unmanaged-app 3.1.0'],
    caskInfo: '{"casks":[{"token":"rectangle","artifacts":[{"app":["Rectangle.app"],"target":"/Applications/Old/Rectangle.app"}]},{"token":"scummvm-app","artifacts":[{"app":["ScummVM.app"],"target":"/Applications/Games/ScummVM.app"}]}]}',
  });
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.ok(report.missing.some(({ id }) => id === 'clop'));
  assert.ok(!report.missing.some(({ id }) => id === 'scummvm'));
  assert.ok(!report.missing.some(({ id }) => id === 'jq'));
  assert.deepEqual(report.unmanaged, [
    { kind: 'formula', package: 'custom/tap/extra-tool', version: '2.4.0' },
    { kind: 'cask', package: 'unmanaged-app', version: '3.1.0' },
  ]);
  assert.deepEqual(report.appdirOutdated, [{
    id: 'rectangle',
    name: 'Rectangle',
    kind: 'cask',
    package: 'rectangle',
    appdir: '/Applications/Tools',
  }]);
});


test('install accepts a complete category and skips already installed members', () => {
  const catalog = manifest;
  const games = catalog.programs.filter(({ category }) => category === 'Games');
  const result = runCli(['install', '--category', 'games', '--dry-run'], { casks: ['steam 6.0'] });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Already installed: Steam/);
  for (const program of games.filter(({ id }) => id !== 'steam')) {
    assert.ok(result.stdout.includes(JSON.stringify(program.package)), `missing category member ${program.id}`);
  }
  assert.doesNotMatch(result.stdout, /"spotify"/);
});

test('install reinstalls an installed cask when Homebrew records a different appdir', () => {
  const result = runCli(['install', 'chatgpt', '--dry-run'], {
    casks: ['chatgpt 1.0'],
    caskInfo: '{"casks":[{"token":"chatgpt","artifacts":[{"app":["ChatGPT.app"],"target":"/Applications/Developments/ChatGPT.app"}]}]}',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /brew "reinstall" "--cask" "--appdir=\/Applications\/AI" "chatgpt"/);
  assert.doesNotMatch(result.stdout, /Already installed: ChatGPT/);
  assert.match(result.stdout, /Would remove old app bundle after successful reinstall: \/Applications\/Developments\/ChatGPT\.app/);
});

test('relocating a cask removes its old app bundle after successful reinstall', () => {
  const oldApp = (temp) => path.join(temp, 'Old', 'LM Studio.app');
  const fakeInstallRoot = (temp) => path.join(temp, 'fake-install');
  const result = runCli(['install', 'lm-studio'], {
    casks: ['lm-studio 0.4.0'],
    caskInfo: (temp) => JSON.stringify({
      casks: [{
        token: 'lm-studio',
        artifacts: [{ app: ['LM Studio.app'], target: oldApp(temp) }],
      }],
    }),
    setup: (temp) => {
      fs.mkdirSync(oldApp(temp), { recursive: true });
      fs.writeFileSync(path.join(oldApp(temp), 'Contents.txt'), 'old bundle');
    },
    fakeInstallRoot,
    keepHome: true,
  });
  const previousApp = oldApp(result.home);
  const installedApp = path.join(fakeInstallRoot(result.home), 'Applications/AI/LM Studio.app');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.existsSync(previousApp), false);
  assert.equal(fs.existsSync(installedApp), true);
  assert.match(fs.readFileSync(path.join(result.home, 'brew-actions'), 'utf8'), /reinstall --cask --appdir=\/Applications\/AI lm-studio/);
  fs.rmSync(result.home, { recursive: true, force: true });
});

test('an app folder that only differs by a symlink or letter case is not outdated', async (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'dotfiles-appdir-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const app = path.join(temp, 'Apps', 'Slack.app');
  fs.mkdirSync(app, { recursive: true });
  fs.symlinkSync(path.join(temp, 'Apps'), path.join(temp, 'Link'));
  fs.mkdirSync(path.join(temp, 'Other'));
  fs.symlinkSync(app, path.join(temp, 'Other', 'Slack.app'));
  const slack = manifest.programs.find(({ id }) => id === 'slack');
  const { appdir } = slack;
  slack.appdir = path.join(temp, 'Apps');
  t.after(() => { slack.appdir = appdir; });
  const isOutdated = async (target) => {
    const { programs } = await getInventory({
      run: async (_, args) => ({
        status: 0,
        stdout: args[0] === 'info'
          ? JSON.stringify({ casks: [{ token: 'slack', artifacts: [{ app: ['Slack.app'], target }] }] })
          : args.includes('--cask') ? 'slack 1.0' : '',
      }),
    });
    return programs.find(({ id }) => id === 'slack').appdirOutdated;
  };
  assert.equal(await isOutdated(path.join(temp, 'Link', 'Slack.app')), false);
  assert.equal(await isOutdated(path.join(temp, 'Other', 'Slack.app')), false);
  assert.equal(await isOutdated(path.join(temp, 'Elsewhere', 'Slack.app')), true);
  if (fs.existsSync(path.join(temp, 'apps'))) {
    assert.equal(await isOutdated(path.join(temp, 'apps', 'Slack.app')), false);
  }
});

test('relocating a cask keeps its old app bundle when reinstall fails', () => {
  const oldApp = (temp) => path.join(temp, 'Old', 'LM Studio.app');
  const result = runCli(['install', 'lm-studio'], {
    casks: ['lm-studio 0.4.0'],
    caskInfo: (temp) => JSON.stringify({
      casks: [{
        token: 'lm-studio',
        artifacts: [{ app: ['LM Studio.app'], target: oldApp(temp) }],
      }],
    }),
    setup: (temp) => fs.mkdirSync(oldApp(temp), { recursive: true }),
    failBrewReinstall: true,
    keepHome: true,
  });
  assert.equal(result.status, 1);
  assert.equal(fs.existsSync(oldApp(result.home)), true);
  fs.rmSync(result.home, { recursive: true, force: true });
});

test('dashboard exposes an appdir mismatch as a distinct installed status', () => {
  assert.equal(statusFor({ installed: true, appdirOutdated: true }), 'APPDIR OLD');
  assert.equal(statusFor({ installed: true, appdirOutdated: false }), 'INSTALLED');
});

test('install rejects unknown categories', () => {
  const result = runCli(['install', '--category', 'Unknown', '--dry-run']);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /Unknown category 'Unknown'/);
});
test('install dry-run previews exact formula and cask invocations', () => {
  const result = runCli(['install', 'neovim', 'visual-studio-code', '--dry-run']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /brew "install" "--formula" "neovim"/);
  assert.match(result.stdout, /Would run: brew install --formula tree-sitter-cli/);
  assert.match(result.stdout, /brew "install" "--cask" "--appdir=\/Applications\/Developments" "visual-studio-code"/);
  assert.match(result.stdout, /Would link .*init.lua/);
});

test('removing Neovim previews removal of Tree-sitter CLI', () => {
  const result = runCli(['remove', 'neovim', '--dry-run'], {
    formulas: ['neovim 0.12.0', 'tree-sitter-cli 0.24.0'],
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /brew "uninstall" "--formula" "neovim"/);
  assert.match(result.stdout, /Would run: brew uninstall --formula tree-sitter-cli/);
});

test('installing Colima previews its bundled formulas', () => {
  const result = runCli(['install', 'colima', '--dry-run']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /brew "install" "--formula" "colima"/);
  assert.match(result.stdout, /brew install --formula qemu docker docker-buildx/);
});

test('removing Colima previews removal of its bundled formulas', () => {
  const result = runCli(['remove', 'colima', '--dry-run'], {
    formulas: ['colima 0.6.0', 'qemu 10.2.0', 'docker 28.0.0', 'docker-buildx 0.17.0'],
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /brew "uninstall" "--formula" "colima"/);
  assert.match(result.stdout, /brew uninstall --formula qemu docker docker-buildx/);
});

test('installing Colima adds the Buildx plugin path without replacing Docker config', () => {
  const auths = { 'registry.example': { auth: 'token' } };
  const result = runCli(['install', 'colima'], {
    keepHome: true,
    setup: (home) => {
      const config = path.join(home, '.docker/config.json');
      fs.mkdirSync(path.dirname(config), { recursive: true });
      fs.writeFileSync(config, JSON.stringify({ auths, cliPluginsExtraDirs: ['/custom/docker/cli-plugins'] }));
    },
  });
  try {
    assert.equal(result.status, 0, result.stderr);
    const config = JSON.parse(fs.readFileSync(path.join(result.home, '.docker/config.json'), 'utf8'));
    assert.deepEqual(config.auths, auths);
    assert.deepEqual(config.cliPluginsExtraDirs, [
      '/custom/docker/cli-plugins', '/opt/homebrew/lib/docker/cli-plugins',
    ]);
  } finally {
    fs.rmSync(result.home, { recursive: true, force: true });
  }
});

test('installing Colima creates Docker config when none exists', () => {
  const result = runCli(['install', 'colima'], { keepHome: true });
  try {
    assert.equal(result.status, 0, result.stderr);
    const config = JSON.parse(fs.readFileSync(path.join(result.home, '.docker/config.json'), 'utf8'));
    assert.deepEqual(config.cliPluginsExtraDirs, ['/opt/homebrew/lib/docker/cli-plugins']);
  } finally {
    fs.rmSync(result.home, { recursive: true, force: true });
  }
});

test('installing Colima does not duplicate its Buildx plugin path', () => {
  const result = runCli(['install', 'colima'], {
    formulas: ['colima 0.6.0'],
    keepHome: true,
    setup: (home) => {
      const config = path.join(home, '.docker/config.json');
      fs.mkdirSync(path.dirname(config), { recursive: true });
      fs.writeFileSync(config, JSON.stringify({
        cliPluginsExtraDirs: ['/opt/homebrew/lib/docker/cli-plugins'],
      }));
    },
  });
  try {
    assert.equal(result.status, 0, result.stderr);
    const config = JSON.parse(fs.readFileSync(path.join(result.home, '.docker/config.json'), 'utf8'));
    assert.deepEqual(config.cliPluginsExtraDirs, ['/opt/homebrew/lib/docker/cli-plugins']);
  } finally {
    fs.rmSync(result.home, { recursive: true, force: true });
  }
});

test('removing Colima removes only its Buildx plugin path', () => {
  const auths = { 'registry.example': { auth: 'token' } };
  const result = runCli(['remove', 'colima', '--yes'], {
    formulas: ['colima 0.6.0', 'qemu 10.1.0', 'docker 28.0.0', 'docker-buildx 0.17.0'],
    keepHome: true,
    setup: (home) => {
      const config = path.join(home, '.docker/config.json');
      fs.mkdirSync(path.dirname(config), { recursive: true });
      fs.writeFileSync(config, JSON.stringify({
        auths,
        cliPluginsExtraDirs: ['/custom/docker/cli-plugins', '/opt/homebrew/lib/docker/cli-plugins'],
      }));
    },
  });
  try {
    assert.equal(result.status, 0, result.stderr);
    const config = JSON.parse(fs.readFileSync(path.join(result.home, '.docker/config.json'), 'utf8'));
    assert.deepEqual(config.auths, auths);
    assert.deepEqual(config.cliPluginsExtraDirs, ['/custom/docker/cli-plugins']);
  } finally {
    fs.rmSync(result.home, { recursive: true, force: true });
  }
});

test('installing an already-present Neovim preserves an existing user config', () => {
  const result = runCli(['install', 'neovim'], {
    formulas: ['neovim'],
    keepHome: true,
    setup: (home) => {
      const config = path.join(home, '.config/nvim/init.lua');
      fs.mkdirSync(path.dirname(config), { recursive: true });
      fs.writeFileSync(config, 'local configuration');
    },
  });
  try {
    assert.equal(result.status, 0, result.stderr);
    const target = path.join(result.home, '.config/nvim/init.lua');
    assert.equal(fs.readFileSync(target, 'utf8'), 'local configuration');
    assert.match(result.stdout, /Already installed: Neovim/);
  } finally {
    fs.rmSync(result.home, { recursive: true, force: true });
  }
});

test('installing Neovim migrates only the repository-owned legacy link', () => {
  const result = runCli(['install', 'neovim'], {
    formulas: ['neovim'],
    keepHome: true,
    setup: (home) => {
      const configDir = path.join(home, '.config/nvim');
      fs.mkdirSync(configDir, { recursive: true });
      fs.symlinkSync(path.join(root, 'config/nvim/init.vim'), path.join(configDir, 'init.vim'));
    },
  });
  try {
    assert.equal(result.status, 0, result.stderr);
    const configDir = path.join(result.home, '.config/nvim');
    assert.equal(fs.readlinkSync(path.join(configDir, 'init.lua')), path.join(root, 'config/nvim/init.lua'));
    assert.equal(fs.existsSync(path.join(configDir, 'init.vim')), false);
  } finally {
    fs.rmSync(result.home, { recursive: true, force: true });
  }
});

test('reinstall dry-run uses Homebrew reinstall for installed formulae and casks', () => {
  const result = runCli(['reinstall', 'rectangle', 'jq', 'spotify', '--dry-run'], {
    formulas: ['jq'],
    casks: ['rectangle', 'spotify'],
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /brew "reinstall" "--cask" "--appdir=\/Applications\/Tools" "rectangle"/);
  assert.match(result.stdout, /brew "reinstall" "--formula" "jq"/);
  assert.match(result.stdout, /brew "reinstall" "--cask" "--appdir=\/Applications\/Others" "spotify"/);
});

test('reinstall refuses a program that is not installed', () => {
  const result = runCli(['reinstall', 'steam', '--dry-run']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /it is not installed/);
  assert.doesNotMatch(result.stdout, /brew "reinstall"/);
});

test('reinstall targets the active installed program when selection is empty', () => {
  const steam = { id: 'steam', installed: true };
  const result = resolveReinstallSelection(new Set(), steam, [steam]);
  assert.deepEqual(result, { programs: [steam], skipped: 0 });
});

test('reinstall selection takes precedence and reports uninstalled selections', () => {
  const programs = [
    { id: 'steam', installed: true },
    { id: 'jq', installed: false },
  ];
  const result = resolveReinstallSelection(new Set(['steam', 'jq']), programs[1], programs);
  assert.deepEqual(result, { programs: [programs[0]], skipped: 1 });
});

test('reinstall does not target an active program that is not installed', () => {
  const active = { id: 'jq', installed: false };
  const result = resolveReinstallSelection(new Set(), active, [active]);
  assert.deepEqual(result, { programs: [], skipped: 1 });
});

test('remove dry-run uses the matching Homebrew package type', () => {
  const result = runCli(['remove', 'rectangle', 'jq', '--dry-run'], { formulas: ['jq'], casks: ['rectangle'] });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /brew "uninstall" "--cask" "rectangle"/);
  assert.match(result.stdout, /brew "uninstall" "--formula" "jq"/);
});

test('remove without --yes shows the plan and removes nothing', () => {
  const calls = (home) => path.join(home, 'brew-calls');
  const setup = (temp) => fs.writeFileSync(path.join(temp, 'bin', 'brew'), `#!/bin/sh
if [ "$1" = list ]; then [ "$2" = --formula ] && echo 'jq 1.7'; exit 0; fi
printf '%s|%s\\n' "$*" "$HOMEBREW_NO_AUTOREMOVE" >> '${calls(temp)}'
`, { mode: 0o755 });
  const refused = runCli(['remove', 'jq'], { keepHome: true, setup });
  const confirmed = runCli(['remove', 'jq', '--yes'], { keepHome: true, setup });
  try {
    assert.equal(refused.status, 2);
    assert.match(refused.stderr, /jq · remove\n {2}run: brew uninstall --formula jq\n[^]*--yes/);
    assert.equal(fs.existsSync(calls(refused.home)), false);
    assert.equal(confirmed.status, 0, confirmed.stderr);
    assert.equal(fs.readFileSync(calls(confirmed.home), 'utf8'), 'uninstall --formula jq|1\n');
  } finally {
    for (const { home } of [refused, confirmed]) fs.rmSync(home, { recursive: true, force: true });
  }
});

test('removing Colima removes bundle members even when Colima is absent', () => {
  const result = runCli(['remove', 'colima', '--yes'], {
    keepHome: true,
    setup: (temp) => {
      const brew = path.join(temp, 'bin', 'brew');
      const calls = path.join(temp, 'brew-calls');
      fs.writeFileSync(brew, `#!/bin/sh
if [ "$1" = "--prefix" ]; then printf '/opt/homebrew\\n'; exit 0; fi
case "$1 $2" in
  'list --formula') printf '%s\\n' 'qemu 10.1' 'docker 28.0' 'docker-buildx 0.17' ;;
  'list --cask') ;;
  *) printf '%s\\n' "$*" >> '${calls}' ;;
esac
`);
      fs.chmodSync(brew, 0o755);
    },
  });
  try {
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Not installed: Colima/);
    assert.deepEqual(
      fs.readFileSync(path.join(result.home, 'brew-calls'), 'utf8').trim().split(/\r?\n/),
      ['uninstall --formula qemu docker docker-buildx'],
    );
  } finally {
    fs.rmSync(result.home, { recursive: true, force: true });
  }
});

test('unknown IDs fail without attempting installation', () => {
  const result = runCli(['install', 'definitely-not-a-program']);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /Unknown program/);
});

test('pro profile installs its curated cross-category selection', () => {
  const result = runCli(['install', '--profile', 'pro', '--dry-run']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /visual-studio-code/);
  assert.match(result.stdout, /colima/);
  assert.doesNotMatch(result.stdout, /cakebrew/);
});
