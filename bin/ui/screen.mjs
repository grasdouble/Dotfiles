import React from 'react';
import { Box, Text } from 'ink';
import { fitCell, fitItems, wrapText } from './text.mjs';

/**
 * A full-screen scrollable text: `{ title, color, summary, lines, keys, scroll }`.
 * A menu has a `cursor` instead of `scroll`, and its lines name their `item`; the focused one stays visible.
 * Everything is wrapped and nothing in `lines` is ever truncated.
 */
export function layoutScreen({ summary, lines, keys, scroll = 0, cursor }, { columns, rows }) {
  const width = Math.max(10, columns - 2);
  const summaryRows = wrapText(summary, width);
  const bodyRows = lines.flatMap(({ text, indent = 0, ...style }) => wrapText(text, width - indent)
    .map((row) => ({ text: `${' '.repeat(indent)}${row}`, ...style })));
  // The scroll keys are always counted, so that the layout does not depend on whether they are shown.
  const keyItems = [...keys.split(' · '), '↑↓ PgUp/PgDn scroll'].map((text) => ({ text, priority: 1 }));
  const keyRowCount = fitItems(keyItems, width, Infinity).length;
  // Title, gap and position, plus one spare row.
  const viewport = Math.max(1, rows - summaryRows.length - keyRowCount - 4);
  const maxScroll = Math.max(0, bodyRows.length - viewport);
  const keyRows = fitItems(maxScroll && cursor === undefined ? keyItems : keyItems.slice(0, -1), width, Infinity);
  const focusedRow = cursor === undefined ? scroll : Math.min(
    bodyRows.findIndex(({ item }) => item === cursor),
    Math.max(0, bodyRows.findLastIndex(({ item }) => item === cursor) - viewport + 1),
  );
  return { width, summaryRows, bodyRows, keyRows, viewport, maxScroll, scroll: Math.max(0, Math.min(focusedRow, maxScroll)) };
}

export function Screen({ screen, layout, columns, rows }) {
  const { width, summaryRows, bodyRows, keyRows, viewport, maxScroll, scroll } = layout;
  const end = Math.min(bodyRows.length, scroll + viewport);
  const position = maxScroll
    ? `Lines ${scroll + 1}-${end} of ${bodyRows.length}${end < bodyRows.length ? ` · ↓ ${bodyRows.length - end} MORE` : ' · end'}`
    : '';
  const row = (key, text, style = {}) => React.createElement(Text, { key, ...style }, text || ' ');
  return React.createElement(Box, { flexDirection: 'column', height: rows, width: columns, paddingX: 1 },
    row('title', fitCell(screen.title, width), { bold: true, color: screen.color }),
    ...summaryRows.map((text, index) => row(`summary-${index}`, text, { bold: true })),
    row('gap', ''),
    ...bodyRows.slice(scroll, end).map(({ text, item, ...style }, index) => row(`line-${index}`, text, style)),
    row('position', fitCell(position, width), { color: 'yellow' }),
    ...keyRows.map((text, index) => row(`keys-${index}`, text, { bold: true })));
}
