/** Ink's color library ignores NO_COLOR and reads FORCE_COLOR only while it is imported. */
export async function loadTui() {
  if (!process.env.NO_COLOR) return import('./tui.mjs');
  const { FORCE_COLOR } = process.env;
  process.env.FORCE_COLOR = '0';
  try {
    return await import('./tui.mjs');
  } finally {
    // Homebrew and the recipes must not inherit it.
    if (FORCE_COLOR === undefined) delete process.env.FORCE_COLOR;
    else process.env.FORCE_COLOR = FORCE_COLOR;
  }
}
