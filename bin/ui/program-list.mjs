import React from 'react';
import { categories } from '../../lib/programs/manager.mjs';
import { windowStart } from './layout.mjs';
import { Panel } from './panel.mjs';
import { isLoaded, statusColor, statusFor } from './program-status.mjs';
import { visiblePrograms } from './selectors.mjs';
import { fitCell } from './text.mjs';

const MARKER_WIDTH = 5;
const STATUS_WIDTH = 10;
const TYPE_WIDTH = 4;
const CATEGORY_WIDTH = 13;

function emptyMessage({ inventory, query, view, outdated }) {
  if (query) return 'No match · Esc to clear the filter';
  if (!isLoaded(inventory) && view !== 'selected') return 'Loading…';
  if (view === 'attention') return outdated === 'ready' ? 'Nothing needs attention here' : 'Checking for updates…';
  if (view === 'selected') return 'No program is selected here · Tab changes the view';
  return 'No programs here · ←→ changes the category';
}

function positionText({ category, first, shown, total }) {
  if (!total) return `‹ ${category} › · 0 of 0`;
  const above = first ? ` · ↑ ${first}` : '';
  const below = first + shown < total ? ` · ↓ ${total - first - shown}` : '';
  return `‹ ${category} › · ${first + 1}-${first + shown} of ${total}${above}${below}`;
}

export function ProgramList({ state, layout }) {
  const { inventory, selected } = state;
  const { viewport, listWidth } = layout;
  const width = listWidth - 4;
  const nameWidth = width - MARKER_WIDTH - STATUS_WIDTH - TYPE_WIDTH - CATEGORY_WIDTH - 4;
  const row = (marker, status, name, type, category) => [
    fitCell(marker, MARKER_WIDTH), fitCell(status, STATUS_WIDTH), fitCell(name, nameWidth),
    fitCell(type, TYPE_WIDTH), fitCell(category, CATEGORY_WIDTH),
  ].join(' ');

  const visible = visiblePrograms(state);
  const cursor = Math.min(state.cursor, Math.max(0, visible.length - 1));
  const first = windowStart({ top: state.top, cursor, total: visible.length, viewport });
  const page = visible.slice(first, first + viewport);
  const rows = page.map((program, index) => {
    const focused = first + index === cursor;
    return {
      text: row(
        `${focused ? '›' : ' '} [${selected.has(program.id) ? 'x' : ' '}]`,
        isLoaded(inventory) ? statusFor(program) : 'LOADING',
        program.name,
        program.kind === 'cask' ? 'APP' : 'CLI',
        program.category,
      ),
      color: focused ? 'cyan' : statusColor(program),
      bold: focused,
    };
  });
  if (!rows.length) rows.push({ text: fitCell(emptyMessage(state), width), dimColor: true });
  while (rows.length < viewport) rows.push({ text: '' });
  return React.createElement(Panel, {
    width: listWidth,
    rows: [
      { text: fitCell(positionText({ category: categories[state.categoryIndex], first, shown: page.length, total: visible.length }), width), color: 'cyan', bold: true },
      { text: row('', 'STATUS', 'PROGRAM', 'TYPE', 'CATEGORY'), bold: true },
      ...rows,
    ],
  });
}
