import { recipeLabels } from '../../lib/programs/manager.mjs';
import { isLoaded, statusColor, statusFor } from './program-status.mjs';
import { fitCell, wrapText } from './text.mjs';

const LABEL_WIDTH = 14;

function detailEntries(program, inventory) {
  return [
    ['ID', program.id],
    ['CATEGORY', program.category],
    ['TYPE', program.kind === 'cask' ? 'App (cask)' : 'Command line (formula)'],
    ['PACKAGE', program.package],
    ['STATUS', isLoaded(inventory) ? statusFor(program) : 'LOADING'],
    ['VERSION', program.installed ? program.version || 'Not reported' : '—'],
    ...(program.appdir ? [['INSTALL TO', program.appdir]] : []),
    ...(program.outdatedAppTargets ?? []).map((target) => ['INSTALLED IN', target]),
    ...(program.recipe ? [['RECIPE', recipeLabels[program.recipe] ?? program.recipe]] : []),
  ];
}

/** Rows of the side panel: wrapped values, cut to the height of the program list. */
export function detailsPanelRows(program, inventory, { width, height }) {
  if (!program) return [{ text: 'PROGRAM DETAILS', bold: true, color: 'blue' }];
  const rows = [
    ...wrapText(program.name, width).map((text) => ({ text, bold: true, color: 'blue' })),
    ...detailEntries(program, inventory).flatMap(([label, value]) =>
      wrapText(value, width - LABEL_WIDTH).map((text, index) => ({
        text: `${fitCell(index ? '' : label, LABEL_WIDTH)}${text}`,
        color: label === 'STATUS' && isLoaded(inventory) ? statusColor(program) : undefined,
      }))),
  ];
  return rows.length > height ? [...rows.slice(0, height - 1), { text: '…' }] : rows;
}

export function detailsScreen(program, inventory, scroll) {
  return {
    title: 'PROGRAM DETAILS',
    color: 'blue',
    summary: program.name,
    lines: detailEntries(program, inventory).map(([label, value]) => ({ text: `${label.padEnd(LABEL_WIDTH)}${value}` })),
    keys: 'D/Esc close · Q quit',
    scroll,
  };
}
