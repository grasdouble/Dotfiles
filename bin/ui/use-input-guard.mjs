import { useEffect, useRef } from 'react';

const QUIET_MS = 50;
const CTRL_C = '\u0003';

/**
 * Drops keys typed while a blocking operation runs, including those the terminal or stdin
 * delivers just after it. Input is accepted again once none has arrived for QUIET_MS.
 */
export function useInputGuard({ drainInput, onInterrupt }) {
  const guard = useRef(null);
  if (!guard.current) {
    let blocked = true;
    let running = false;
    let immediate;
    let timer;
    const cancelRelease = () => {
      clearImmediate(immediate);
      clearTimeout(timer);
    };
    // The immediate lets the event loop poll stdin once before the quiet period starts.
    const scheduleRelease = () => {
      cancelRelease();
      immediate = setImmediate(() => {
        timer = setTimeout(() => { blocked = false; }, QUIET_MS);
      });
    };
    guard.current = {
      cancelRelease,
      scheduleRelease,
      rejectsInput() {
        if (blocked && !running) scheduleRelease();
        return blocked;
      },
      run(operation) {
        blocked = true;
        running = true;
        let discarded;
        try {
          operation();
        } finally {
          discarded = drainInput();
          running = false;
          scheduleRelease();
        }
        if (discarded.includes(CTRL_C)) onInterrupt();
      },
    };
  }
  useEffect(() => {
    guard.current.scheduleRelease();
    return guard.current.cancelRelease;
  }, []);
  return guard.current;
}
