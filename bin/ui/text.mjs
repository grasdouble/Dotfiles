const controlCharacters = /\p{Cc}/gu;

export function stripControls(value) {
  return value.replace(controlCharacters, '');
}

export function fitCell(value, width) {
  const text = String(value);
  if (width < 1) return '';
  if (text.length > width) return `${text.slice(0, Math.max(0, width - 1))}…`;
  return text.padEnd(width);
}

// Counting wide scripts and emoji as two columns may wrap early, but never overflows a row.
const columnsOf = (character) => (character.codePointAt(0) >= 0x1100 && !/[\u2000-\u2bff]/.test(character) ? 2 : 1);

const columnsOfText = (characters) => characters.reduce((total, character) => total + columnsOf(character), 0);

/**
 * Splits text into rows of at most `width` columns, after a space when one is in the second half of the row.
 * Joining the rows gives the whole text back; control characters are replaced.
 */
export function wrapText(value, width) {
  const rows = [];
  let row = [];
  let used = 0;
  for (const character of value.replace(controlCharacters, '�')) {
    const columns = columnsOf(character);
    if (row.length && used + columns > width) {
      const space = row.lastIndexOf(' ') + 1;
      const end = space > row.length / 2 ? space : row.length;
      rows.push(row.slice(0, end).join(''));
      row = row.slice(end);
      used = columnsOfText(row);
    }
    row.push(character);
    used += columns;
  }
  return [...rows, row.join('')];
}

/** Keeps the end of the text, which is where typing happens. */
export function fitEnd(value, width) {
  const kept = [];
  let used = 0;
  for (const character of [...value].reverse()) {
    used += columnsOf(character);
    if (used > width) break;
    kept.unshift(character);
  }
  return kept.join('');
}

/** Joins items with separators on at most `maxRows` rows, dropping the lowest priorities to fit. */
export function fitItems(items, width, maxRows) {
  const kept = [...items];
  for (;;) {
    const rows = [];
    for (const { text } of kept) {
      const joined = rows.length ? `${rows.at(-1)} · ${text}` : text;
      if (rows.length && joined.length <= width) rows[rows.length - 1] = joined;
      else rows.push(text);
    }
    if (rows.length <= maxRows) return rows;
    const lowest = Math.min(...kept.map(({ priority }) => priority));
    kept.splice(kept.findLastIndex(({ priority }) => priority === lowest), 1);
  }
}
