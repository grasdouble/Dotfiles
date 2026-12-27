import React from 'react';
import { render } from 'ink';
import { runMaintenance } from '../../lib/maintenance.mjs';
import { runBatch } from '../../lib/programs/batch.mjs';
import Dashboard from './dashboard.mjs';
import { createState, showResults, showTaskReport } from './state.mjs';
import { createInputDiscarder, preserveScrollback, releaseInput, withAlternateScreen } from './terminal.mjs';

/** Shows the dashboard until the user quits (undefined) or starts a plan or task (its state). */
async function showDashboard(state, stdout) {
  let confirmed;
  await withAlternateScreen(async () => {
    const app = render(React.createElement(Dashboard, {
      initialState: state,
      onExit: () => app.unmount(),
      onExecute(next) {
        confirmed = next;
        app.unmount();
      },
    }), { stdout });
    await app.waitUntilExit();
  });
  return confirmed;
}

/** Ink never runs during a batch: Homebrew gets the plain terminal, and its output stays in the scrollback. */
export async function runTui() {
  const stdout = preserveScrollback(process.stdout);
  let state = createState();
  for (;;) {
    const confirmed = await showDashboard(state, stdout);
    if (!confirmed) return;
    releaseInput();
    const { plan, task } = confirmed.confirmation;
    const options = { discardInput: createInputDiscarder() };
    state = task
      ? showTaskReport(confirmed, task, await runMaintenance(task, options))
      : showResults(confirmed, plan, await runBatch(plan, options));
  }
}
