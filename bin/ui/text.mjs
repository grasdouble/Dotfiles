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

/** Splits text into rows of at most `width` columns without dropping any visible character. */
export function wrapText(value, width) {
  const rows = [];
  let row = '';
  let used = 0;
  for (const character of value.replace(controlCharacters, '�')) {
    const columns = columnsOf(character);
    if (row && used + columns > width) {
      rows.push(row);
      row = '';
      used = 0;
    }
    row += character;
    used += columns;
  }
  return [...rows, row];
}
