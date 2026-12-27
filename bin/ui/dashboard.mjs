import React, { useEffect, useRef, useState } from 'react';
import { Box, Text, useInput, useStdout } from 'ink';
import {
  categories,
  getInventory,
  recipeLabels,
} from '../../lib/programs/manager.mjs';
import { spawnCommand } from '../../lib/programs/spawn-command.mjs';
import { confirmationScreen } from './confirmation.mjs';
import { Panel } from './panel.mjs';
import { resultsScreen } from './results.mjs';
import { layoutScreen, Screen } from './screen.mjs';
import { applyInventory, reduceKey, visiblePrograms } from './state.mjs';
import { fitCell } from './text.mjs';
import { useInputGuard } from './use-input-guard.mjs';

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

export function statusFor(program) {
  if (program.appdirOutdated) return 'APPDIR OLD';
  return program.installed === null ? 'UNKNOWN' : program.installed ? 'INSTALLED' : 'AVAILABLE';
}

function currentScreen({ pendingReview, confirmation, report }) {
  if (confirmation) return confirmationScreen(confirmation);
  return report && !pendingReview ? resultsScreen(report) : null;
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
    const screen = currentScreen(latest.current);
    const scrollArea = screen ? layoutScreen(screen, { columns, rows }) : undefined;
    const { state: next, effect } = reduceKey(latest.current, input, key, scrollArea);
    if (next !== latest.current) update(next);
    if (effect?.type === 'exit') onExit();
    else if (effect?.type === 'load') load();
    else if (effect?.type === 'execute') onExecute({ state: next, confirmation: effect.confirmation });
  });

  const screen = currentScreen(state);
  return screen
    ? React.createElement(Screen, { screen, columns, rows })
    : React.createElement(Catalog, { state, columns, rows });
}

function Catalog({ state, columns, rows }) {
  const {
    categoryIndex, cursor, selected, query, filtering, view, showDetails, loading, pendingReview,
  } = state;
  const { programs: inventory, errors, appdirError, installedFormulae } = state.inventory;
  const inventoryErrors = appdirError ? [...errors, `Moved apps cannot be detected: ${appdirError}`] : errors;
  const loaded = installedFormulae !== undefined;
  const statusLabel = (program) => (loaded ? statusFor(program) : 'LOADING');
  const message = pendingReview ? 'Checking Homebrew before the review… N/Esc cancels'
    : loading ? 'Loading the Homebrew inventory…' : state.message;
  let installedCount = 0;
  let availableCount = 0;
  for (const program of inventory) {
    if (program.installed === true) installedCount += 1;
    else if (program.installed === false) availableCount += 1;
  }
  const unknownCount = inventory.length - installedCount - availableCount;
  const visible = visiblePrograms(state);
  const activeIndex = Math.min(cursor, Math.max(0, visible.length - 1));
  const active = visible[activeIndex];
  const sideBySide = showDetails && columns >= 78;
  const panelWidth = Math.max(1, columns - 4);
  const listWidth = sideBySide ? Math.floor((panelWidth - 1) * 0.62) : panelWidth;
  const detailsWidth = sideBySide ? panelWidth - listWidth - 1 : panelWidth;
  const listInner = Math.max(12, listWidth - 4);
  const detailInner = Math.max(12, detailsWidth - 4);
  const errorLines = inventoryErrors.flatMap((error) => error.split(/\r?\n/).slice(0, 2));
  const errorPanelRows = errorLines.length ? 4 + errorLines.reduce((height, line) =>
    height + Math.max(1, Math.ceil(line.length / Math.max(1, panelWidth - 4))), 0) : 0;
  const viewportBase = sideBySide ? 22 : showDetails ? 30 : columns < 78 ? 30 : 22;
  const viewport = Math.max(1, rows - viewportBase - errorPanelRows);
  const first = Math.max(0, Math.min(activeIndex - viewport + 1, visible.length - viewport));
  const page = visible.slice(first, first + viewport);
  const pageRange = visible.length ? `${first + 1}-${first + page.length}` : '0-0';
  const statusColor = (program) => program.appdirOutdated
    ? 'yellow' : program.installed === true ? 'green' : program.installed === false ? 'gray' : 'yellow';
  const categoryLabel = categories[categoryIndex] === 'All' ? 'ALL CATEGORIES' : categories[categoryIndex].toUpperCase();
  const summaryCards = [
    { title: 'PROGRAMS', value: inventory.length, note: loaded && unknownCount ? `${unknownCount} unknown` : 'in catalog', color: 'cyan' },
    { title: 'INSTALLED', value: loaded ? installedCount : '…', note: 'managed by Homebrew', color: 'green' },
    { title: 'AVAILABLE', value: loaded ? availableCount : '…', note: 'ready to install', color: 'yellow' },
  ];
  const gap = 1;
  const cardWidth = Math.floor((panelWidth - gap * 2) / 3);
  const cards = React.createElement(Box, {
    flexDirection: columns >= 78 ? 'row' : 'column',
    alignItems: 'stretch',
  }, ...summaryCards.map((card, index) => React.createElement(Panel, {
    key: card.title,
    title: card.title,
    color: card.color,
    width: columns >= 78 ? cardWidth : panelWidth,
    marginLeft: columns >= 78 && index ? gap : 0,
  },
  React.createElement(Text, { bold: true, color: card.color }, String(card.value).padStart(2, '0')),
  React.createElement(Text, { dimColor: true }, fitCell(card.note, Math.max(1, (columns >= 78 ? cardWidth : panelWidth) - 4))))));

  const nameWidth = Math.max(8, Math.floor((listInner - 24) * 0.65));
  const categoryWidth = Math.max(6, listInner - 24 - nameWidth);
  const tableHeader = [
    fitCell('', 2), fitCell('STATUS', 10), fitCell('PROGRAM', nameWidth),
    fitCell('TYPE', 8), fitCell('CATEGORY', categoryWidth),
  ].join(' ');
  const tableRows = page.length ? page.map((program, index) => {
    const rowIndex = first + index;
    const selectedRow = rowIndex === activeIndex;
    const line = [
      fitCell(selected.has(program.id) ? '◉' : selectedRow ? '›' : ' ', 2),
      fitCell(statusLabel(program), 10),
      fitCell(program.name, nameWidth),
      fitCell(program.kind === 'cask' ? 'APP' : 'CLI', 8),
      fitCell(program.category, categoryWidth),
    ].join(' ');
    return React.createElement(Text, {
      key: program.id,
      color: selectedRow ? 'cyan' : statusColor(program),
      bold: selectedRow,
    }, line);
  }) : [React.createElement(Text, { key: 'empty', dimColor: true }, loaded ? 'No matching programs.' : 'Loading…')];
  while (tableRows.length < viewport) tableRows.push(React.createElement(Text, { key: `empty-${tableRows.length}` }, ' '));

  const detailRows = active ? [
    ['ID', active.id],
    ['CATEGORY', active.category],
    ['PACKAGE', active.package],
    ['STATUS', statusLabel(active)],
    ['INSTALLED VERSION', active.installed ? active.version || 'Not reported' : '—'],
    ...(active.appdir ? [['INSTALL TO', active.appdir]] : []),
    ...(active.appdirOutdated ? [['APPDIR STATUS', 'Reinstall required']] : []),
    ...(active.recipe ? [['RECIPE', recipeLabels[active.recipe] ?? active.recipe]] : []),
  ] : [['DETAILS', 'Select a program to inspect its installation metadata.']];
  const detailsPanel = React.createElement(Panel, {
    title: active ? `PROGRAM DETAILS · ${active.name}` : 'PROGRAM DETAILS',
    color: 'blue',
    width: sideBySide ? detailsWidth : undefined,
    marginLeft: sideBySide ? 1 : 0,
  }, ...detailRows.map(([label, value], index) => React.createElement(Text, {
    key: `detail-${index}`,
    color: label === 'STATUS' && active ? statusColor(active) : undefined,
  }, `${fitCell(label, 13)} ${fitCell(value, Math.max(1, detailInner - 14))}`)));
  const listPanel = React.createElement(Panel, {
    title: view === 'installed' ? 'INSTALLED PROGRAMS' : 'SOFTWARE CATALOG',
    width: sideBySide ? listWidth : undefined,
  },
  React.createElement(Text, { bold: true }, fitCell(
    `${categoryLabel} · ${visible.length}/${inventory.length} · ${pageRange}`,
    listInner,
  )),
  React.createElement(Text, { color: filtering || query ? 'cyan' : 'gray' },
    fitCell(`FILTER ${filtering ? `${query}▏` : query || '(press /)'}`, listInner)),
  React.createElement(Text, { bold: true }, fitCell(tableHeader, listInner)),
  ...tableRows);
  const panels = React.createElement(Box, {
    flexDirection: sideBySide ? 'row' : 'column',
    alignItems: 'stretch',
  }, listPanel, showDetails ? detailsPanel : null);
  const shortcutLines = [
    '↑↓ move · Space select · A all in category · Enter install · I reinstall active/selected',
    'R remove · U refresh · Tab view · / filter · ←→ category · D details · Q quit',
  ];

  return React.createElement(Box, { flexDirection: 'column', height: rows, width: columns, paddingX: 1 },
    React.createElement(Text, { dimColor: true, bold: true },
      fitCell('DOTFILES  /  PROGRAM MANAGER  ·  HOMEBREW CATALOG', panelWidth)),
    cards,
    errorLines.length ? React.createElement(Panel, {
      title: 'HOMEBREW INVENTORY ERROR',
      color: 'yellow',
      width: panelWidth,
    },
    ...errorLines.map((line, index) => React.createElement(Text, { key: index, color: 'yellow' }, line)),
    React.createElement(Text, { dimColor: true }, fitCell(errors.length ? 'U refresh · Full diagnostics: dotfiles list' : 'U refresh', Math.max(1, panelWidth - 4)))) : null,
    React.createElement(Box, { marginTop: 1, flexDirection: 'row' },
      React.createElement(Text, {
        bold: view === 'catalog',
        color: view === 'catalog' ? 'cyan' : 'gray',
      }, ' CATALOG '),
      React.createElement(Text, { dimColor: true }, '│'),
      React.createElement(Text, {
        bold: view === 'installed',
        color: view === 'installed' ? 'cyan' : 'gray',
      }, ' INSTALLED ')),
    React.createElement(Box, {
      flexDirection: sideBySide ? 'row' : 'column',
      alignItems: 'stretch',
      marginTop: 1,
    }, panels),
    React.createElement(Panel, {
      title: 'ACTIVITY',
      marginTop: 1,
    }, React.createElement(Text, null, fitCell(message, panelWidth - 4))),
    ...shortcutLines.map((line, index) => React.createElement(Text, {
      key: `shortcut-${index}`,
      dimColor: true,
      marginTop: index ? 0 : 1,
    }, fitCell(line, panelWidth))));
}
export default Dashboard;