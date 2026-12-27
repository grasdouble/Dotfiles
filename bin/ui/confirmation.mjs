import React from 'react';
import { Box, Text } from 'ink';
import { root } from '../../lib/programs/manager.mjs';
import { describePlan, summarizePlan } from '../../lib/programs/plan.mjs';
import { fitCell, wrapText } from './text.mjs';

const titles = { install: 'CONFIRM INSTALLATION', reinstall: 'CONFIRM REINSTALLATION', remove: 'CONFIRM REMOVAL' };
const count = (total, noun) => `${total} ${noun}${total === 1 ? '' : 's'}`;

function summaryText(plan, ignored) {
  const { install, reinstall, remove, deletions, skipped } = summarizePlan(plan);
  return [
    install && `install ${count(install, 'package')}`,
    reinstall && `reinstall ${count(reinstall, 'package')}`,
    remove && `UNINSTALL ${count(remove, 'package')}`,
    deletions && `DELETE ${count(deletions, 'app bundle')}`,
    skipped + ignored && `skip ${count(skipped + ignored, 'program')}`,
  ].filter(Boolean).join(' · ') || 'Nothing to do';
}

/** Wraps the whole plan and computes which rows fit; nothing in it is ever truncated. */
export function layoutConfirmation({ plan, ignored, scroll }, { columns, rows }) {
  const width = Math.max(10, columns - 2);
  const summary = wrapText(summaryText(plan, ignored), width);
  const lines = describePlan(plan, { root }).flatMap(({ text, heading, destructive }) => (heading
    ? wrapText(text, width).map((row) => ({ text: row, heading }))
    : wrapText(text, width - 2).map((row) => ({ text: `  ${row}`, destructive }))));
  if (plan.operation === 'remove') {
    lines.push(...wrapText('Dependencies that are no longer needed are kept; run brew autoremove to remove them.', width)
      .map((text) => ({ text, muted: true })));
  }
  const viewport = Math.max(1, rows - summary.length - 5);
  const maxScroll = Math.max(0, lines.length - viewport);
  return { width, summary, lines, viewport, maxScroll, scroll: Math.min(scroll, maxScroll) };
}

export function Confirmation({ confirmation, columns, rows }) {
  const { width, summary, lines, viewport, maxScroll, scroll } = layoutConfirmation(confirmation, { columns, rows });
  const end = Math.min(lines.length, scroll + viewport);
  const position = maxScroll
    ? `Lines ${scroll + 1}-${end} of ${lines.length}${end < lines.length ? ` · ↓ ${lines.length - end} MORE` : ' · end'}`
    : '';
  const row = (key, text, style = {}) => React.createElement(Text, { key, ...style }, text || ' ');
  return React.createElement(Box, { flexDirection: 'column', height: rows, width: columns, paddingX: 1 },
    row('title', fitCell(titles[confirmation.plan.operation], width), { bold: true, color: 'yellow' }),
    ...summary.map((text, index) => row(`summary-${index}`, text, { bold: true })),
    row('gap', ''),
    ...lines.slice(scroll, end).map(({ text, heading, destructive, muted }, index) => row(`line-${index}`, text, {
      bold: heading, dimColor: muted, color: destructive ? 'red' : undefined,
    })),
    row('position', fitCell(position, width), { color: 'yellow' }),
    row('keys', fitCell(`Y confirm · N/Esc cancel${maxScroll ? ' · ↑↓ PgUp/PgDn scroll' : ''}`, width), { bold: true }));
}
