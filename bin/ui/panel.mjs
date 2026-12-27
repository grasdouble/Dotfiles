import React from 'react';
import { Box, Text } from 'ink';

export function Panel({ title, color = 'cyan', width, marginLeft = 0, children }) {
  return React.createElement(Box, {
    flexDirection: 'column',
    borderStyle: 'single',
    borderColor: color,
    paddingX: 1,
    width,
    marginLeft,
  },
  React.createElement(Text, { bold: true, color }, title),
  children);
}
