import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { brewEnvironment, executePlan } from './manager.mjs';
import { spawnCommand } from './spawn-command.mjs';

const CTRL_C = '\u0003';
const EXCERPT_LINES = 8;
const EXCERPT_SOURCE_LENGTH = 64 * 1024;
const actionLabels = { install: 'Installing', reinstall: 'Reinstalling', upgrade: 'Upgrading', remove: 'Removing' };
// Shown as the reason of the current program when a batch stops.
const INTERRUPTED = 'interrupted';
const PROMPT_DECLINED = "cancelled at Homebrew's prompt, or failed without an error message";
const interruptedResult = { status: null, signal: 'SIGINT', stdout: '', stderr: '' };

export const defaultLogDirectory = () => process.env.LOG_DIR || path.join(os.homedir(), '.dotfiles-logs');

/** Keeps the lines from the first error on, or the last lines when none is marked as an error. */
export function errorExcerpt(stderr) {
  const lines = stripVTControlCharacters(stderr).split(/\r?\n/)
    .map((line) => line.split('\r').at(-1).trimEnd())
    .filter(Boolean);
  const firstError = lines.findIndex((line) => /\berror\b/i.test(line));
  return firstError === -1 ? lines.slice(-EXCERPT_LINES) : lines.slice(firstError, firstError + EXCERPT_LINES);
}

/**
 * Homebrew's y/n prompt reads Ctrl-C as a key, so no SIGINT is sent: Ctrl-C, Esc and n all exit with
 * status 1 and no message. Other failures print an error on stderr, except some builds from source;
 * those also stop the batch, because running on after a cancellation would be worse.
 */
function isPromptDeclined(commandName, args, { status, stderr }) {
  return commandName === 'brew' && ['install', 'reinstall', 'upgrade'].includes(args[0])
    && status === 1 && !/\berror\b/i.test(stripVTControlCharacters(stderr));
}

function openLog(directory, prefix) {
  const now = new Date();
  const timestamp = new Date(now.getTime() - now.getTimezoneOffset() * 60_000)
    .toISOString().slice(0, 19).replace('T', '_').replaceAll(':', '-');
  const file = path.join(directory, `${prefix}-${timestamp}.log`);
  try {
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    fs.chmodSync(directory, 0o700);
    const descriptor = fs.openSync(file, 'a', 0o600);
    fs.fchmodSync(descriptor, 0o600);
    return {
      file,
      write: (text) => { fs.writeSync(descriptor, text); },
      close: () => { fs.closeSync(descriptor); },
    };
  } catch (error) {
    return { error: error.message, write() {}, close() {} };
  }
}

/**
 * Prepares the plain terminal, after Ink has released it, for the children `work` runs.
 * They share the terminal, so prompts work and Ctrl-C reaches them directly.
 * `discardInput` restores the terminal mode, drops the keys typed so far and returns them.
 * `interrupted` is aborted by Ctrl-C.
 */
export async function withTerminalSession({ discardInput, logDirectory = defaultLogDirectory(), logPrefix }, work) {
  const log = openLog(logDirectory, logPrefix);
  const interruption = new AbortController();
  let stopReason = '';
  let stderr = '';
  const stop = (reason) => { stopReason ||= reason; };
  const onInterrupt = () => {
    stop(INTERRUPTED);
    interruption.abort();
  };
  const keepStderr = (text) => {
    log.write(text);
    stderr = (stderr + text).slice(-EXCERPT_SOURCE_LENGTH);
  };
  const discardTypedKeys = () => { if (discardInput().includes(CTRL_C)) onInterrupt(); };

  const run = async (commandName, args, { capture = false, ...options } = {}) => {
    if (!capture) discardTypedKeys();
    if (stopReason) return interruptedResult;
    log.write(`$ ${commandName} ${args.join(' ')}\n`);
    const result = await spawnCommand(commandName, args, {
      ...options,
      capture,
      onStderr(chunk) {
        if (!capture) process.stderr.write(chunk);
        keepStderr(chunk);
      },
    });
    if (result.signal === 'SIGINT' || result.status === 130) onInterrupt();
    return result;
  };

  process.on('SIGINT', onInterrupt);
  try {
    const report = await work({
      run,
      log,
      keepStderr,
      takeStderr() {
        const taken = stderr;
        stderr = '';
        return taken;
      },
      stop,
      stopReason: () => stopReason,
      interrupted: interruption.signal,
    });
    return { ...report, stopped: Boolean(stopReason), logFile: log.file, logError: log.error };
  } finally {
    discardTypedKeys(); // Also restores the terminal mode a killed child may have changed.
    process.off('SIGINT', onInterrupt);
    log.close();
  }
}

/** Runs a confirmed plan and reports the outcome of every program. */
export function runBatch(plan, options) {
  return withTerminalSession({ ...options, logPrefix: 'programs' }, async (session) => {
    const { log, stopReason } = session;
    const excerpts = [];
    const results = await executePlan(plan, {
      async run(commandName, args, runOptions) {
        const result = await session.run(commandName, args, {
          ...runOptions,
          env: brewEnvironment,
        });
        if (!runOptions?.capture && isPromptDeclined(commandName, args, result)) session.stop(PROMPT_DECLINED);
        return result;
      },
      stopReason,
      printError(text) {
        console.error(text);
        session.keepStderr(`${text}\n`);
      },
      onStep({ action, program }, index, total) {
        session.takeStderr();
        const header = `${index + 1}/${total} · ${actionLabels[action]} ${program.name}`;
        console.log(`\n━━━ ${header} ━━━`);
        log.write(`\n=== ${header} ===\n`);
      },
      onResult({ program, status, reason }, index) {
        excerpts[index] = status === 'failed' ? errorExcerpt(session.takeStderr()) : [];
        log.write(`${program.name}: ${status}${reason ? ` (${reason})` : ''}\n`);
      },
    });
    if (stopReason()) console.log(`\nBatch stopped (${stopReason()}); the remaining programs were not run.`);
    return { results: results.map((result, index) => ({ ...result, excerpt: excerpts[index] })) };
  });
}
