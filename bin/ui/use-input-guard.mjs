import { useEffect, useRef } from 'react';

const QUIET_MS = 50;

/**
 * Drops the keys typed before a new screen is visible. Input is accepted once none
 * has arrived for QUIET_MS; `block` starts another quiet period.
 */
export function useInputGuard() {
  const guard = useRef(null);
  if (!guard.current) {
    let blocked = true;
    let immediate;
    let timer;
    const cancel = () => {
      clearImmediate(immediate);
      clearTimeout(timer);
    };
    const block = () => {
      blocked = true;
      cancel();
      // The immediate lets the event loop poll stdin once before the quiet period starts.
      immediate = setImmediate(() => {
        timer = setTimeout(() => { blocked = false; }, QUIET_MS);
      });
    };
    guard.current = {
      block,
      cancel,
      rejectsInput() {
        if (blocked) block();
        return blocked;
      },
    };
  }
  useEffect(() => {
    guard.current.block();
    return guard.current.cancel;
  }, []);
  return guard.current;
}
