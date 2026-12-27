import { confirmationScreen } from './confirmation.mjs';
import { helpScreen } from './help.mjs';
import { isTooSmall, layoutCatalog } from './layout.mjs';
import { detailsScreen } from './program-details.mjs';
import { inventoryErrors } from './program-status.mjs';
import { resultsScreen } from './results.mjs';
import { layoutScreen } from './screen.mjs';
import { activeProgram } from './state.mjs';

function errorScreen(inventory, scroll) {
  return {
    title: 'HOMEBREW INVENTORY ERROR',
    color: 'yellow',
    summary: 'Resolve the error, then press U in the catalog to refresh.',
    lines: inventoryErrors(inventory).flatMap((error) => error.split(/\r?\n/)).map((text) => ({ text })),
    keys: 'E/Esc close · Q quit',
    scroll,
  };
}

function currentScreen(state) {
  const { pendingReview, confirmation, report, overlay, inventory } = state;
  if (pendingReview) return null;
  if (confirmation) return confirmationScreen(confirmation);
  if (report) return resultsScreen(report);
  if (overlay?.name === 'help') return helpScreen(overlay.scroll);
  if (overlay?.name === 'details') return detailsScreen(activeProgram(state), inventory, overlay.scroll);
  if (overlay?.name === 'error') return errorScreen(inventory, overlay.scroll);
  return null;
}

/** What is on screen: `tooSmall`, a scrollable `screen`, or the catalog; with its `layout`, which keys depend on. */
export function currentView(state, size) {
  if (isTooSmall(size)) return { tooSmall: true };
  const screen = currentScreen(state);
  if (screen) return { screen, layout: layoutScreen(screen, size) };
  return {
    layout: layoutCatalog({ ...size, errors: inventoryErrors(state.inventory), showDetails: state.showDetails }),
  };
}
