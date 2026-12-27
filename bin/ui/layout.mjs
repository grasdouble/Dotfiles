import { wrapText } from './text.mjs';

export const MIN_COLUMNS = 60;
export const MIN_ROWS = 16;
export const FOOTER_ROWS = 2;
const CARD_ROWS = 5;
// Title, views, selection, list borders, position, table header, message and footer.
const FIXED_ROWS = 8 + FOOTER_ROWS;
const PREFERRED_PROGRAMS = 10;

export const isTooSmall = ({ columns, rows }) => columns < MIN_COLUMNS || rows < MIN_ROWS;

function errorRows(errors, width, maxRows) {
  const rows = errors.flatMap((error) => wrapText(error.split(/\r?\n/).slice(0, 2).join(' '), width));
  return rows.length > maxRows ? [...rows.slice(0, maxRows - 1), '… press E to read the full error'] : rows;
}

/** Assigns every row and column of the catalog, so that nothing has to shrink or overlap. */
export function layoutCatalog({ columns, rows, errors, showDetails }) {
  const width = columns - 2;
  const cards = columns >= 78 && rows >= 34;
  const canShowDetails = columns >= 100 && rows >= 24;
  const free = rows - FIXED_ROWS - (cards ? CARD_ROWS : 0);
  const shownErrors = errorRows(errors, width, Math.max(2, Math.min(6, free - PREFERRED_PROGRAMS)));
  const detailsWidth = canShowDetails && showDetails ? Math.floor(width * 0.38) : 0;
  return {
    width,
    cards,
    canShowDetails,
    detailsWidth,
    listWidth: detailsWidth ? width - detailsWidth - 1 : width,
    errorRows: shownErrors,
    viewport: free - shownErrors.length,
  };
}

/** First visible index: moves `top` only as far as needed to keep the cursor visible and the page full. */
export function windowStart({ top, cursor, total, viewport }) {
  const start = Math.min(Math.max(top, cursor - viewport + 1), cursor);
  return Math.max(0, Math.min(start, total - viewport));
}
