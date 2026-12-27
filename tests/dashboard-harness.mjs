import { PassThrough } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import { render } from 'ink';
import React from 'react';
import Dashboard from '../bin/ui/dashboard.mjs';
import { createState } from '../bin/ui/state.mjs';
import { manifest } from '../lib/programs/manager.mjs';

export function inventoryOf({ installed = [], formulae = [], staleApps = {}, errors = [], appdirError = null } = {}) {
  return {
    programs: manifest.programs.map((program) => ({
      ...program,
      installed: installed.includes(program.id),
      version: null,
      appdirOutdated: Boolean(staleApps[program.id]),
      outdatedAppTargets: staleApps[program.id] ?? [],
    })),
    installedFormulae: new Map(formulae.map((name) => [name, '1.0'])),
    errors,
    appdirError,
  };
}

const never = () => new Promise(() => {});
export const idleServices = { loadInventory: never, loadOutdated: never, loadMetadata: never, loadDrift: never, openUrl: never };

export async function openDashboard(t, {
  columns = 120, rows = 40, inventory = {}, initialState = createState(), onLoad = async () => {}, services = {},
} = {}) {
  const stdin = Object.assign(new PassThrough(), {
    isTTY: true, setRawMode() {}, ref() {}, unref() {},
  });
  const stdout = Object.assign(new PassThrough(), { isTTY: true, columns, rows });
  let frame = '';
  stdout.on('data', (data) => { frame = data.toString().replace(/\u001b\[[0-9;?]*[A-Za-z]/g, ''); });
  const executed = [];
  let exits = 0;
  let loads = 0;
  const opened = [];
  const app = render(React.createElement(Dashboard, {
    initialState,
    onExit: () => { exits += 1; },
    onExecute: (request) => { executed.push(request); },
    services: {
      async loadInventory() {
        loads += 1;
        await onLoad(loads, stdin);
        return inventoryOf(typeof inventory === 'function' ? inventory(loads) : inventory);
      },
      loadOutdated: async () => ({ versions: new Map(), error: null }),
      loadMetadata: async () => ({ description: 'A description', homepage: 'https://example.com' }),
      loadDrift: async () => ({ error: 'no drift report' }),
      openUrl: async (url) => {
        opened.push(url);
        return { status: 0 };
      },
      ...services,
    },
  }), { stdin, stdout, stderr: new PassThrough(), debug: true, patchConsole: false, exitOnCtrlC: false });
  t.after(() => app.unmount());
  const settle = () => delay(120);
  await settle();
  return {
    executed,
    opened,
    frame: () => frame,
    exits: () => exits,
    loads: () => loads,
    settle,
    async resize(size) {
      Object.assign(stdout, size);
      stdout.emit('resize');
      await settle();
    },
    async press(...keys) {
      for (const key of keys) {
        stdin.write(key);
        await settle();
      }
    },
  };
}
