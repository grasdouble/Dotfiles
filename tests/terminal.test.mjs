import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { render } from 'ink';
import React from 'react';
import Dashboard from '../bin/ui/dashboard.mjs';
import { createState } from '../bin/ui/state.mjs';
import { preserveScrollback } from '../bin/ui/terminal.mjs';
import { idleServices } from './dashboard-harness.mjs';

test('full-height frames and resizes never clear the terminal scrollback', async (t) => {
  const { CI } = process.env;
  const stdin = Object.assign(new PassThrough(), { isTTY: true, setRawMode() {}, ref() {}, unref() {} });
  const terminal = Object.assign(new PassThrough(), { isTTY: true, columns: 120, rows: 40 });
  let output = '';
  terminal.on('data', (data) => { output += data; });
  const app = render(React.createElement(Dashboard, {
    initialState: createState(), onExit() {}, onExecute() {}, services: idleServices,
  }), { stdin, stdout: preserveScrollback(terminal), stderr: new PassThrough(), patchConsole: false });
  t.after(() => app.unmount());
  await delay(100);
  stdin.write('d');
  await delay(100);
  terminal.rows = 24;
  terminal.emit('resize');
  await delay(100);
  if (!CI) assert.match(output, /\u001b\[2J/); // Ink does not redraw in CI.
  assert.ok(!output.includes('\u001b[3J'));
});
