const titles = {
  install: 'INSTALLATION RESULTS', reinstall: 'REINSTALLATION RESULTS', upgrade: 'UPGRADE RESULTS', remove: 'REMOVAL RESULTS',
};
const groups = [
  { status: 'failed', label: 'failed', color: 'red' },
  { status: 'not-run', label: 'not run', color: 'yellow' },
  { status: 'succeeded', label: 'succeeded', color: 'green' },
  { status: 'skipped', label: 'skipped' },
];

export const canRetry = ({ status }) => status === 'failed' || status === 'not-run';

const logLine = ({ logFile, logError }) => ({ text: logFile ? `Log: ${logFile}` : `No log was written: ${logError}` });

export function taskReportScreen(report) {
  const { task, failed, reason, output, scroll } = report;
  return {
    title: task.name.toUpperCase(),
    color: failed ? 'red' : 'green',
    summary: failed ? `Failed: ${reason}` : 'Finished',
    lines: [logLine(report), ...output.map((text) => ({ text }))],
    keys: `${failed ? 'R run again · ' : ''}Enter/Esc catalog · Q quit`,
    scroll,
  };
}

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
      logLine({ logFile, logError }),
    ],
    keys: `${retryable ? 'R retry failed and not run · ' : ''}Enter/Esc catalog · Q quit`,
    scroll,
  };
}
