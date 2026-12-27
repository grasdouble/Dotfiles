import React from 'react';
import { Box, Text } from 'ink';
import { availableActions } from './help.mjs';
import { FOOTER_ROWS } from './layout.mjs';
import { Panel } from './panel.mjs';
import { detailsPanelRows } from './program-details.mjs';
import { ProgramList } from './program-list.mjs';
import { countPrograms, isLoaded } from './program-status.mjs';
import { activeProgram, hiddenSelectionCount, views } from './selectors.mjs';
import { fitCell, fitEnd, fitItems, stripControls } from './text.mjs';

const h = React.createElement;
const line = (key, text, style) => h(Text, { key, wrap: 'truncate', ...style }, text || ' ');

function Cards({ inventory, outdated, width }) {
  const { total, installed, available, attention } = countPrograms(inventory);
  const loaded = isLoaded(inventory);
  const cards = [
    { title: 'PROGRAMS', value: total, note: loaded && attention ? `${attention} need attention` : 'in catalog', color: 'cyan' },
    { title: 'INSTALLED', value: loaded ? installed : '…', note: outdated === 'ready' ? 'managed by Homebrew' : 'checking updates…', color: 'green' },
    { title: 'AVAILABLE', value: loaded ? available : '…', note: 'ready to install', color: 'yellow' },
  ];
  const cardWidth = Math.floor((width - 2) / 3);
  return h(Box, { flexShrink: 0 }, ...cards.map(({ title, value, note, color }, index) => h(Panel, {
    key: title,
    color,
    width: cardWidth,
    marginLeft: index ? 1 : 0,
    rows: [{ text: title, bold: true, color }, { text: String(value), bold: true, color }, { text: fitCell(note, cardWidth - 4), dimColor: true }],
  })));
}

function countsText(inventory) {
  const { total, installed, available, attention } = countPrograms(inventory);
  if (!isLoaded(inventory)) return `${total} programs`;
  return `${total} programs · ${installed} installed · ${available} available${attention ? ` · ${attention} attention` : ''}`;
}

function selectionText(state, width) {
  const { selected, query, filtering } = state;
  const selection = `${selected.size} selected (${hiddenSelectionCount(state)} hidden) · Filter: `;
  if (!query && !filtering) return `${selection}press /`;
  return `${selection}${fitEnd(query, width - selection.length - 1)}${filtering ? '▏' : ''}`;
}

function messageText({ pendingReview, loading, message }) {
  if (pendingReview) return 'Checking Homebrew before the review…';
  return loading ? 'Loading the Homebrew inventory…' : stripControls(message);
}

export function Catalog({ state, layout, columns, rows }) {
  const { inventory, view, query, filtering, outdated } = state;
  const { width, viewport, detailsWidth } = layout;
  const footer = fitItems(availableActions(state), width, FOOTER_ROWS);
  while (footer.length < FOOTER_ROWS) footer.push('');
  const viewTabs = views.map((name) => (name === view ? `[${name.toUpperCase()}]` : ` ${name.toUpperCase()} `)).join(' ');
  const detailRows = detailsWidth
    ? detailsPanelRows(activeProgram(state), state, { width: detailsWidth - 4, height: viewport + 2 })
    : [];
  while (detailsWidth && detailRows.length < viewport + 2) detailRows.push({ text: '' });

  return h(Box, { flexDirection: 'column', height: rows, width: columns, paddingX: 1 },
    line('title', fitCell(layout.cards ? 'DOTFILES · PROGRAM MANAGER' : countsText(inventory), width), { bold: true }),
    layout.cards ? h(Cards, { key: 'cards', inventory, outdated, width }) : null,
    ...layout.errorRows.map((text, index) => line(`error-${index}`, text, { color: 'yellow' })),
    line('views', fitCell(viewTabs, width), { color: 'cyan' }),
    line('selection', selectionText(state, width), { color: filtering || query ? 'cyan' : undefined }),
    h(Box, { key: 'panels', flexShrink: 0 },
      h(ProgramList, { state, layout }),
      detailsWidth ? h(Panel, { rows: detailRows, color: 'blue', width: detailsWidth, marginLeft: 1 }) : null),
    line('message', fitCell(messageText(state), width)),
    ...footer.map((text, index) => line(`footer-${index}`, text, { dimColor: true })));
}
