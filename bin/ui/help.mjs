import { categories } from '../../lib/programs/manager.mjs';
import { activeProgram } from './state.mjs';
import { inventoryErrors } from './program-status.mjs';

/** The actions that would do something now. Low priorities are dropped first when space is short. */
export function availableActions(state) {
  if (state.pendingReview) return [{ text: 'N/Esc cancel', priority: 1 }, { text: 'Q quit', priority: 1 }];
  if (state.filtering) {
    return ['Type to filter', 'Enter keep filter', 'Esc clear filter'].map((text) => ({ text, priority: 1 }));
  }
  const active = activeProgram(state);
  const selected = state.inventory.programs.filter(({ id }) => state.selected.has(id));
  const canReinstall = (selected.length ? selected : [active]).some((program) => program?.installed);
  const canSelectCategory = state.view === 'catalog' && categories[state.categoryIndex] !== 'All';
  return [
    active && { text: 'Space select', priority: 5 },
    selected.length && { text: 'Enter install', priority: 9 },
    selected.length && { text: 'R remove', priority: 9 },
    canReinstall && { text: 'I reinstall', priority: 8 },
    selected.length && { text: 'C clear', priority: 7 },
    state.query && { text: 'Esc clear filter', priority: 7 },
    canSelectCategory && { text: 'A all', priority: 6 },
    { text: '/ filter', priority: 5 },
    { text: '←→ category', priority: 3 },
    { text: 'Tab view', priority: 4 },
    active && { text: 'D details', priority: 4 },
    active && { text: '↑↓ move', priority: 2 },
    !state.loading && { text: 'U refresh', priority: 1 },
    inventoryErrors(state.inventory).length && { text: 'E error', priority: 8 },
    { text: '? help', priority: 10 },
    { text: 'Q quit', priority: 10 },
  ].filter(Boolean);
}

const sections = [
  ['MOVE', [
    ['↑↓ or K/J', 'previous or next program'],
    ['PgUp/PgDn', 'one page'],
    ['Home/End, g/G', 'first or last program'],
    ['←→', 'category'],
    ['Tab', 'catalog, installed or selected programs'],
    ['/', 'filter by name; Enter keeps the filter, Esc clears it'],
  ]],
  ['SELECT', [
    ['Space or X', 'select or unselect the program'],
    ['A', 'select the whole category, including programs hidden by the filter'],
    ['S', 'show the whole selection'],
    ['C', 'clear the selection'],
    ['Esc', 'clear the filter, then the selection'],
  ]],
  ['ACT (always asks for confirmation)', [
    ['Enter', 'install the selection'],
    ['I', 'reinstall the selection, or the highlighted program'],
    ['R', 'remove the selection'],
  ]],
  ['OTHER', [
    ['D', 'program details'],
    ['U', 'refresh the Homebrew inventory'],
    ['E', 'full Homebrew error, if any'],
    ['Q or Ctrl-C', 'quit'],
  ]],
  ['STATUS', [
    ['APPDIR OLD', 'installed outside its configured folder; install it to move it'],
    ['UNKNOWN', 'Homebrew could not list this kind of package'],
  ]],
];

export function helpScreen(scroll) {
  return {
    title: 'HELP',
    color: 'cyan',
    summary: 'Letters work in either case, except g and G.',
    lines: sections.flatMap(([title, entries]) => [
      { text: title, bold: true },
      ...entries.map(([keys, description]) => ({ text: `${keys.padEnd(15)}${description}`, indent: 2 })),
    ]),
    keys: '?/Esc close · Q quit',
    scroll,
  };
}
