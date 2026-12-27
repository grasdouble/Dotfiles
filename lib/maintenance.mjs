import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { withTerminalSession } from './programs/batch.mjs';
import { root } from './programs/manager.mjs';

const OUTPUT_LINES = 2000;

/** Existing `main.sh` modes. Tasks with a `confirm` text change the system and need a confirmation. */
export const maintenanceTasks = [
  {
    id: 'doctor',
    name: 'Doctor',
    summary: 'Check the core tools, configuration links, and shell setup.',
    args: ['--doctor'],
  },
  {
    id: 'repair',
    name: 'Doctor repair',
    summary: 'Run the doctor and restore missing or broken Dotfiles links.',
    args: ['--doctor', '--repair'],
    confirm: [
      'Creates ~/.tool-versions and ~/.p10k.zsh when missing, or relinks them when they are broken links to a Dotfiles checkout.',
      'New links point to this checkout. Existing files and other links are left unchanged.',
    ],
  },
  {
    id: 'update-preview',
    name: 'Update preview',
    summary: 'Show what the update would do, without changing anything.',
    args: ['--update', '--dry-run'],
  },
  {
    id: 'update',
    name: 'Update',
    summary: 'Update the tools installed outside Homebrew.',
    args: ['--update'],
    confirm: [
      'MODIFIES the tracked file config/asdf/tool-versions: it pins the latest Node.js and pnpm versions, and the latest Java release of the same major version.',
      'MODIFIES the tracked file config/nvim/lazy-lock.json: it moves the Neovim plugins to their latest versions.',
      'Moves Oh My Zsh, its Git plugins, and the ASDF plugins to the commits pinned in lib/install/pins.txt.',
      'Updates ASDF runtimes, global npm packages, Tree-sitter parsers, and the Nerd Font.',
      'Installs the Neovim tools at the versions pinned in config/nvim/lua/plugins.lua.',
      'Homebrew packages are not upgraded.',
    ],
  },
];

export const taskCommand = ({ args }) => ['bash', path.join(root, 'main.sh'), ...args];

/** Removes the sequences that clear the screen or scrollback, even when split between chunks. */
export function createClearFilter() {
  let pending = '';
  return (chunk) => {
    const text = (pending + chunk).replace(/\u001b\[(?:H|[23]J)/g, '');
    pending = text.match(/\u001b(?:\[[23]?)?$/)?.[0] ?? '';
    return text.slice(0, text.length - pending.length);
  };
}

const outputLines = (output) => stripVTControlCharacters(output).split(/\r?\n/)
  .map((line) => line.split('\r').at(-1).trimEnd());

/** Runs a task and reports its output, which stays visible in the terminal too. */
export function runMaintenance(task, options) {
  return withTerminalSession({ ...options, logPrefix: 'maintenance' }, async ({ run, log, stopReason, interrupted }) => {
    console.log(`\n━━━ ${task.name} ━━━`);
    const withoutClear = createClearFilter();
    let output = '';
    const [commandName, ...args] = taskCommand(task);
    const { status, signal, error, stderr } = await run(commandName, args, {
      // Ctrl-C already reaches the current step. The script itself must stop too, or it would run the next one.
      signal: interrupted,
      onStdout(chunk) {
        const text = withoutClear(chunk);
        process.stdout.write(text);
        log.write(text);
        output += text;
      },
    });
    const failed = Boolean(error) || status !== 0;
    const reason = !failed ? ''
      : stopReason() || error?.message || (signal ? `terminated by ${signal}` : `exited with status ${status}`);
    log.write(`${task.name}: ${failed ? `failed (${reason})` : 'finished'}\n`);
    return { failed, reason, output: outputLines(`${output}\n${stderr}`.trim()).slice(-OUTPUT_LINES) };
  });
}
