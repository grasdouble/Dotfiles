import React from 'react';
import { Box, Text } from 'ink';

/** A bordered box of exactly `rows.length + 2` rows. Rows must already fit `width - 4` columns. */
export function Panel({ rows, color = 'cyan', width, marginLeft = 0 }) {
  return React.createElement(Box, {
    flexDirection: 'column', flexShrink: 0, borderStyle: 'single', borderColor: color, paddingX: 1, width, marginLeft,
  }, ...rows.map(({ text, ...style }, index) => React.createElement(Text, { key: index, ...style }, text || ' ')));
}
