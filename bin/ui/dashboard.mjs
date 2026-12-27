import React, { useEffect, useRef, useState } from 'react';
import { Box, Text, useInput, useStdout } from 'ink';
import { Catalog } from './catalog.mjs';
import { MIN_COLUMNS, MIN_ROWS } from './layout.mjs';
import { reduceKey } from './reduce-key.mjs';
import { Screen } from './screen.mjs';
import { services as homebrew } from './services.mjs';
import { applyInventory, applyMetadata, applyOutdated } from './state.mjs';
import { useInputGuard } from './use-input-guard.mjs';
import { currentView, wantedMetadata } from './view.mjs';

/** Moving through the list must not start one Homebrew process per row. */
const METADATA_DELAY_MS = 250;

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

function Dashboard({ initialState, onExit, onExecute, services = homebrew }) {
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

  const loadOutdated = async () => {
    const { signal } = unmounted.current;
    update({ ...latest.current, outdated: 'loading' });
    const outdated = await services.loadOutdated(signal);
    if (!signal.aborted) update(applyOutdated(latest.current, outdated));
  };
  const load = async () => {
    const { signal } = unmounted.current;
    const inventory = await services.loadInventory(signal);
    if (signal.aborted) return;
    update(applyInventory(latest.current, inventory));
    if (latest.current.confirmation) guard.block();
    if (latest.current.outdated === 'pending') loadOutdated();
  };
  const loadDrift = async () => {
    const { signal } = unmounted.current;
    const drift = await services.loadDrift(signal);
    if (!signal.aborted) update({ ...latest.current, drift });
  };
  const openUrl = async (url) => {
    const { error, status } = await services.openUrl(url);
    if (error || status !== 0) update({ ...latest.current, message: `Could not open ${url}` });
  };
  useEffect(() => {
    unmounted.current = new AbortController();
    if (latest.current.loading) load();
    return () => unmounted.current.abort();
  }, []);

  const view = currentView(state, { columns, rows });
  const describedProgram = wantedMetadata(state, view);
  useEffect(() => {
    if (!describedProgram) return undefined;
    const reading = new AbortController();
    const timer = setTimeout(async () => {
      const metadata = await services.loadMetadata(describedProgram, reading.signal);
      if (reading.signal.aborted) return;
      const { state: next, open } = applyMetadata(latest.current, describedProgram.id, metadata);
      update(next);
      if (open) openUrl(open);
    }, METADATA_DELAY_MS);
    return () => {
      clearTimeout(timer);
      reading.abort();
    };
  }, [describedProgram?.id]);

  useInput((input, key) => {
    if (guard.rejectsInput()) return;
    const { state: next, effect } = reduceKey(latest.current, input, key, currentView(latest.current, { columns, rows }));
    if (next !== latest.current) update(next);
    if (effect?.type === 'exit') onExit();
    else if (effect?.type === 'load') load();
    else if (effect?.type === 'drift') loadDrift();
    else if (effect?.type === 'open') openUrl(effect.url);
    else if (effect?.type === 'execute') onExecute({ ...next, confirmation: effect.confirmation });
  });

  const { tooSmall, screen, layout } = view;
  if (tooSmall) return React.createElement(TooSmall, { columns, rows });
  return screen
    ? React.createElement(Screen, { screen, layout, columns, rows })
    : React.createElement(Catalog, { state, layout, columns, rows });
}

export default Dashboard;
