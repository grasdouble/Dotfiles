import React from 'react';
import { Box, Text } from 'ink';
import { fitCell, wrapText } from './text.mjs';

/**
 * A full-screen scrollable text: `{ title, color, summary, lines, keys, scroll }`.
 * Everything is wrapped and nothing in `lines` is ever truncated.
 */
export function layoutScreen({ summary, lines, scroll }, { columns, rows }) {
  const width = Math.max(10, columns - 2);
  const summaryRows = wrapText(summary, width);
  const bodyRows = lines.flatMap(({ text, indent = 0, ...style }) => wrapText(text, width - indent)
    .map((row) => ({ text: `${' '.repeat(indent)}${row}`, ...style })));
  const viewport = Math.max(1, rows - summaryRows.length - 5);
  const maxScroll = Math.max(0, bodyRows.length - viewport);
  return { width, summaryRows, bodyRows, viewport, maxScroll, scroll: Math.min(scroll, maxScroll) };
}

export function Screen({ screen, columns, rows }) {
  const { width, summaryRows, bodyRows, viewport, maxScroll, scroll } = layoutScreen(screen, { columns, rows });
  const end = Math.min(bodyRows.length, scroll + viewport);
  const position = maxScroll
    ? `Lines ${scroll + 1}-${end} of ${bodyRows.length}${end < bodyRows.length ? ` · ↓ ${bodyRows.length - end} MORE` : ' · end'}`
    : '';
  const row = (key, text, style = {}) => React.createElement(Text, { key, ...style }, text || ' ');
  return React.createElement(Box, { flexDirection: 'column', height: rows, width: columns, paddingX: 1 },
    row('title', fitCell(screen.title, width), { bold: true, color: screen.color }),
    ...summaryRows.map((text, index) => row(`summary-${index}`, text, { bold: true })),
    row('gap', ''),
    ...bodyRows.slice(scroll, end).map(({ text, ...style }, index) => row(`line-${index}`, text, style)),
    row('position', fitCell(position, width), { color: 'yellow' }),
    row('keys', fitCell(`${screen.keys}${maxScroll ? ' · ↑↓ PgUp/PgDn scroll' : ''}`, width), { bold: true }));
}
