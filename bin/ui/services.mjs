import { getMetadata, getOutdated } from '../../lib/programs/homebrew-info.mjs';
import { getDrift, getInventory } from '../../lib/programs/manager.mjs';
import { spawnCommand } from '../../lib/programs/spawn-command.mjs';

/** Background reads must never update Homebrew itself. */
const readOnly = { HOMEBREW_NO_AUTO_UPDATE: '1' };
const runner = (signal, env) => (commandName, args, options) =>
  spawnCommand(commandName, args, { ...options, signal, env });

/** Everything the dashboard reads or opens. Each function stops when `signal` is aborted, and none rejects. */
export const services = {
  loadInventory: (signal) => getInventory({ includeAppTargets: true, run: runner(signal, readOnly) }),
  // The package list may be refreshed: outdated versions are meaningless without recent ones.
  loadOutdated: (signal) => getOutdated({ run: runner(signal, { ...readOnly, HOMEBREW_FORCE_API_AUTO_UPDATE: '1' }) }),
  loadMetadata: (program, signal) => getMetadata(program, { run: runner(signal, readOnly) }),
  loadDrift: (signal) => getDrift({ run: runner(signal, readOnly) })
    .then((report) => ({ report }), (error) => ({ error: error.message })),
  openUrl: (url) => spawnCommand('open', [url], { capture: true }),
};
