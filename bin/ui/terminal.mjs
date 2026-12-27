import { spawnSync } from 'node:child_process';
import { drainTerminalInput } from './drain-input.mjs';

const ENTER_ALTERNATE_SCREEN = '\u001b[?1049h';
const LEAVE_ALTERNATE_SCREEN = '\u001b[?1049l\u001b[?25h';
const CLEAR_SCROLLBACK = '\u001b[3J';

/** Ink clears the scrollback with every full-height frame; this stdout never does. */
export function preserveScrollback(stdout) {
  const write = (data, ...rest) => stdout.write(
    typeof data === 'string' ? data.replaceAll(CLEAR_SCROLLBACK, '') : data,
    ...rest,
  );
  return new Proxy(stdout, {
    get(target, property) {
      if (property === 'write') return write;
      const value = Reflect.get(target, property, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

/** Shows `work` on the alternate screen, and leaves it even when the process crashes or is terminated. */
export async function withAlternateScreen(work) {
  let active = true;
  const leave = () => {
    if (active) process.stdout.write(LEAVE_ALTERNATE_SCREEN);
    active = false;
  };
  const terminate = (signal) => {
    leave();
    process.exit(signal === 'SIGHUP' ? 129 : 143);
  };
  process.on('exit', leave);
  process.on('uncaughtExceptionMonitor', leave);
  process.on('SIGTERM', terminate);
  process.on('SIGHUP', terminate);
  process.stdout.write(ENTER_ALTERNATE_SCREEN);
  try {
    return await work();
  } finally {
    leave();
    process.off('exit', leave);
    process.off('uncaughtExceptionMonitor', leave);
    process.off('SIGTERM', terminate);
    process.off('SIGHUP', terminate);
  }
}

/** Stops Node from reading the terminal, so that a child receives every key. */
export function releaseInput() {
  process.stdin.resume();
  process.stdin.pause();
}

/**
 * Remembers the current terminal mode. The returned function restores it, in case a killed child
 * changed it, then discards and returns every key typed so far.
 */
export function createInputDiscarder() {
  const stty = (argument) => spawnSync('stty', [argument], {
    encoding: 'utf8', stdio: ['inherit', 'pipe', 'ignore'],
  }).stdout?.trim();
  const mode = stty('-g');
  return () => {
    if (mode) stty(mode);
    process.stdin.setRawMode(true); // An unfinished line can only be read in raw mode.
    try {
      return drainTerminalInput();
    } finally {
      process.stdin.setRawMode(false);
    }
  };
}
