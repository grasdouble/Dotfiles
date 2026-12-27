import React from 'react';
import { render } from 'ink';
import { runBatch } from '../../lib/programs/batch.mjs';
import Dashboard from './dashboard.mjs';
import { createState, showResults } from './state.mjs';
import { createInputDiscarder, preserveScrollback, releaseInput, withAlternateScreen } from './terminal.mjs';

/** Shows the dashboard until the user quits (undefined) or confirms a plan (its state and confirmation). */
async function showDashboard(state, stdout) {
  let request;
  await withAlternateScreen(async () => {
    const app = render(React.createElement(Dashboard, {
      initialState: state,
      onExit: () => app.unmount(),
      onExecute(confirmed) {
        request = confirmed;
        app.unmount();
      },
    }), { stdout });
    await app.waitUntilExit();
  });
  return request;
}

/** Ink never runs during a batch: Homebrew gets the plain terminal, and its output stays in the scrollback. */
export async function runTui() {
  const stdout = preserveScrollback(process.stdout);
  let state = createState({ showDetails: (process.stdout.columns || 80) >= 78 });
  for (;;) {
    const request = await showDashboard(state, stdout);
    if (!request) return;
    releaseInput();
    const report = await runBatch(request.confirmation.plan, { discardInput: createInputDiscarder() });
    state = showResults(request.state, request.confirmation.plan, report);
  }
}
