const titles = { install: 'INSTALLATION RESULTS', reinstall: 'REINSTALLATION RESULTS', remove: 'REMOVAL RESULTS' };
const groups = [
  { status: 'failed', label: 'failed', color: 'red' },
  { status: 'not-run', label: 'not run', color: 'yellow' },
  { status: 'succeeded', label: 'succeeded', color: 'green' },
  { status: 'skipped', label: 'skipped' },
];

export const canRetry = ({ status }) => status === 'failed' || status === 'not-run';

export function resultsScreen({ operation, results, stopped, logFile, logError, scroll }) {
  const grouped = groups.map((group) => ({ ...group, items: results.filter(({ status }) => status === group.status) }))
    .filter(({ items }) => items.length);
  const retryable = results.some(canRetry);
  return {
    title: `${titles[operation]}${stopped ? ' · STOPPED' : ''}`,
    color: retryable ? 'red' : 'green',
    summary: grouped.map(({ items, label }) => `${items.length} ${label}`).join(' · '),
    lines: [
      ...grouped.flatMap(({ items, label, color }) => items.flatMap(({ program, reason, excerpt }) => [
        { text: `${program.name} · ${label}${reason ? `: ${reason}` : ''}`, color, bold: true },
        ...excerpt.map((text) => ({ text, indent: 2 })),
      ])),
      { text: logFile ? `Log: ${logFile}` : `No log was written: ${logError}` },
    ],
    keys: `${retryable ? 'R retry failed and not run · ' : ''}Enter/Esc catalog · Q quit`,
    scroll,
  };
}
