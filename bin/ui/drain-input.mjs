import fs from 'node:fs';

/**
 * Discards the keys waiting in the terminal and returns them.
 * The terminal is opened again so that reading it never blocks and leaves the shared stdin flags alone.
 */
export function drainTerminalInput() {
  let terminal;
  try {
    terminal = fs.openSync('/dev/tty', fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
  } catch {
    return ''; // No controlling terminal; the input guard still drops what Ink receives.
  }
  const buffer = Buffer.alloc(1024);
  let discarded = '';
  try {
    for (;;) {
      const length = fs.readSync(terminal, buffer);
      if (!length) return discarded;
      discarded += buffer.toString('latin1', 0, length);
    }
  } catch (error) {
    if (error.code !== 'EAGAIN') throw error;
    return discarded;
  } finally {
    fs.closeSync(terminal);
  }
}
