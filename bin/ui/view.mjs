import { confirmationScreen } from './confirmation.mjs';
import { helpScreen } from './help.mjs';
import { isTooSmall, layoutCatalog } from './layout.mjs';
import { detailsScreen } from './program-details.mjs';
import { inventoryErrors, isLoaded } from './program-status.mjs';
import { driftScreen, menuScreen, profilesScreen, taskConfirmationScreen } from './menus.mjs';
import { resultsScreen, taskReportScreen } from './results.mjs';
import { layoutScreen } from './screen.mjs';
import { activeProgram } from './selectors.mjs';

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

const overlayScreens = {
  help: ({ overlay }) => helpScreen(overlay.scroll),
  details: (state) => detailsScreen(activeProgram(state), state, state.overlay.scroll),
  error: ({ inventory, overlay }) => errorScreen(inventory, overlay.scroll),
  profiles: profilesScreen,
  menu: menuScreen,
  drift: driftScreen,
};

function currentScreen(state) {
  const { pendingReview, confirmation, report, overlay } = state;
  if (pendingReview) return null;
  if (confirmation) return confirmation.task ? taskConfirmationScreen(confirmation) : confirmationScreen(confirmation);
  if (report) return report.task ? taskReportScreen(report) : resultsScreen(report);
  return overlay ? overlayScreens[overlay.name](state) : null;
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

/** The program whose description is on screen or whose homepage was requested, when it still has to be read. */
export function wantedMetadata(state, { tooSmall, screen, layout }) {
  const { pendingReview, overlay, inventory, metadata, homepageRequest } = state;
  const onDetails = screen && overlay?.name === 'details' && !state.confirmation && !state.report;
  if (tooSmall || pendingReview || !isLoaded(inventory) || (screen && !onDetails)) return null;
  const program = activeProgram(state);
  const wanted = onDetails || layout.detailsWidth || homepageRequest === program?.id;
  return program && wanted && !metadata.has(program.id) ? program : null;
}
