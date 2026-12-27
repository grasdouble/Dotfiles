import { spawn } from 'node:child_process';
import { root } from './manager.mjs';

const STDERR_GRACE_MS = 250;

/**
 * Asynchronous counterpart of `command`, with the same result shape. It never rejects.
 * With `capture`, stdin is closed and output is collected. Otherwise the child owns the terminal,
 * except for stderr, which is passed to `onStderr` chunk by chunk, and stdout when `onStdout` is given.
 */
export function spawnCommand(commandName, args, { capture = false, env, signal, onStdout, onStderr = () => {} } = {}) {
  return new Promise((resolve) => {
    const child = spawn(commandName, args, {
      cwd: root,
      env: { ...process.env, ...env },
      signal,
      stdio: capture ? ['ignore', 'pipe', 'pipe'] : ['inherit', onStdout ? 'pipe' : 'inherit', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout?.setEncoding('utf8').on('data', (chunk) => {
      stdout += chunk;
      onStdout?.(chunk);
    });
    child.stderr.setEncoding('utf8').on('data', (chunk) => {
      stderr += chunk;
      onStderr(chunk);
    });
    const finish = (result) => resolve({ stdout, stderr, status: null, signal: null, ...result });
    child.on('error', (error) => finish({ error }));
    child.on('close', (status, childSignal) => finish({ status, signal: childSignal }));
    child.on('exit', (status, childSignal) => {
      // An app started by an installer may keep the pipes open; do not wait for it to quit.
      setTimeout(() => {
        child.stdout?.destroy();
        child.stderr.destroy();
        finish({ status, signal: childSignal });
      }, STDERR_GRACE_MS).unref();
    });
  });
}
