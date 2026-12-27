import { categories } from '../../lib/programs/manager.mjs';
import { inventoryErrors, isLoaded } from './program-status.mjs';
import { activeProgram, upgradeCandidates, visiblePrograms } from './selectors.mjs';

/** The actions that would do something now. Low priorities are dropped first when space is short. */
export function availableActions(state) {
  if (state.pendingReview) return [{ text: 'N/Esc cancel', priority: 1 }, { text: 'Q quit', priority: 1 }];
  if (state.filtering) {
    return ['Type to filter', 'Enter keep filter', 'Esc clear filter'].map((text) => ({ text, priority: 1 }));
  }
  const active = activeProgram(state);
  const selected = state.inventory.programs.filter(({ id }) => state.selected.has(id));
  const canReinstall = (selected.length ? selected : [active]).some((program) => program?.installed);
  const canSelectAll = state.view === 'catalog'
    ? categories[state.categoryIndex] !== 'All'
    : state.view !== 'selected' && visiblePrograms(state).length > 0;
  return [
    active && { text: 'Space select', priority: 5 },
    selected.length && { text: 'Enter install', priority: 9 },
    selected.length && { text: 'R remove', priority: 9 },
    upgradeCandidates(state).programs.length && { text: 'O upgrade', priority: 9 },
    canReinstall && { text: 'I reinstall', priority: 8 },
    selected.length && { text: 'C clear', priority: 7 },
    state.query && { text: 'Esc clear filter', priority: 7 },
    canSelectAll && { text: 'A all', priority: 6 },
    { text: '/ filter', priority: 5 },
    { text: '←→ category', priority: 3 },
    { text: 'Tab view', priority: 4 },
    active && { text: 'D details', priority: 4 },
    active && { text: '↑↓ move', priority: 2 },
    { text: 'P profiles', priority: 3 },
    { text: 'M maintenance', priority: 3 },
    active && isLoaded(state.inventory) && { text: 'H homepage', priority: 1 },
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
    ['Tab', 'all, available, installed, needing attention, or selected'],
    ['/', 'filter by name; Enter keeps the filter, Esc clears it'],
  ]],
  ['SELECT', [
    ['Space or X', 'select or unselect the program'],
    ['A', 'select the whole category, even programs hidden by the filter; in the other views, the listed programs'],
    ['P', 'select the missing programs of a profile'],
    ['S', 'show the whole selection'],
    ['C', 'clear the selection'],
    ['Esc', 'clear the filter, then the selection'],
  ]],
  ['ACT (always asks for confirmation)', [
    ['Enter', 'install the selection'],
    ['I', 'reinstall the selection, or the highlighted program'],
    ['O', 'upgrade the outdated programs of the selection, or the highlighted one'],
    ['R', 'remove the selection'],
  ]],
  ['OTHER', [
    ['D', 'program details'],
    ['H', 'open the homepage of the highlighted program'],
    ['M', 'maintenance: drift report, doctor, and update'],
    ['U', 'refresh the Homebrew inventory'],
    ['E', 'full Homebrew error, if any'],
    ['Q or Ctrl-C', 'quit'],
  ]],
  ['STATUS', [
    ['APPDIR OLD', 'installed outside its configured folder; install it to move it'],
    ['OUTDATED', 'Homebrew has a newer version'],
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
