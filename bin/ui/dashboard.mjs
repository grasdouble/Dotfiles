import React, { useEffect, useRef, useState } from 'react';
import { Box, Text, useInput, useStdout } from 'ink';
import { getInventory } from '../../lib/programs/manager.mjs';
import { spawnCommand } from '../../lib/programs/spawn-command.mjs';
import { Catalog } from './catalog.mjs';
import { MIN_COLUMNS, MIN_ROWS } from './layout.mjs';
import { Screen } from './screen.mjs';
import { applyInventory, reduceKey } from './state.mjs';
import { useInputGuard } from './use-input-guard.mjs';
import { currentView } from './view.mjs';

const readInventory = (signal) => getInventory({
  includeAppTargets: true,
  run: (commandName, args, options) => spawnCommand(commandName, args, { ...options, signal }),
});

function useTerminalSize() {
  const { stdout } = useStdout();
  const [size, setSize] = useState(() => ({
    columns: stdout.columns || 80,
    rows: stdout.rows || 24,
  }));
  useEffect(() => {
    const updateSize = () => setSize({
      columns: stdout.columns || 80,
      rows: stdout.rows || 24,
    });
    stdout.on('resize', updateSize);
    return () => stdout.off('resize', updateSize);
  }, [stdout]);
  return size;
}

function TooSmall({ columns, rows }) {
  return React.createElement(Box, { height: rows, width: columns },
    React.createElement(Text, null,
      `Terminal too small (${columns}x${rows}). Enlarge it to at least ${MIN_COLUMNS}x${MIN_ROWS}, or press Ctrl-C to quit.`));
}

function Dashboard({ initialState, onExit, onExecute, loadInventory = readInventory }) {
  const { columns, rows } = useTerminalSize();
  const [state, setState] = useState(initialState);
  // Keys can arrive faster than React renders, so handlers read the latest state from here.
  const latest = useRef(state);
  const update = (next) => {
    latest.current = next;
    setState(next);
  };
  const guard = useInputGuard();
  const unmounted = useRef(null);

  const load = async () => {
    const { signal } = unmounted.current;
    const inventory = await loadInventory(signal);
    if (signal.aborted) return;
    update(applyInventory(latest.current, inventory));
    if (latest.current.confirmation) guard.block();
  };
  useEffect(() => {
    unmounted.current = new AbortController();
    if (latest.current.loading) load();
    return () => unmounted.current.abort();
  }, []);

  useInput((input, key) => {
    if (guard.rejectsInput()) return;
    const view = currentView(latest.current, { columns, rows });
    const { state: next, effect } = reduceKey(latest.current, input, key, view);
    if (next !== latest.current) update(next);
    if (effect?.type === 'exit') onExit();
    else if (effect?.type === 'load') load();
    else if (effect?.type === 'execute') onExecute({ state: next, confirmation: effect.confirmation });
  });

  const { tooSmall, screen, layout } = currentView(state, { columns, rows });
  if (tooSmall) return React.createElement(TooSmall, { columns, rows });
  return screen
    ? React.createElement(Screen, { screen, layout, columns, rows })
    : React.createElement(Catalog, { state, layout, columns, rows });
}

export default Dashboard;
