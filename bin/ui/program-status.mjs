export function statusFor(program) {
  if (program.appdirOutdated) return 'APPDIR OLD';
  if (program.outdated) return 'OUTDATED';
  return program.installed === null ? 'UNKNOWN' : program.installed ? 'INSTALLED' : 'AVAILABLE';
}

export const needsAttention = (program) =>
  program.installed === null || program.appdirOutdated || Boolean(program.outdated);

export function statusColor(program) {
  if (needsAttention(program)) return 'yellow';
  return program.installed ? 'green' : 'gray';
}

/** The inventory has no installed formulae, not even an unknown list, until it is first read. */
export const isLoaded = ({ installedFormulae }) => installedFormulae !== undefined;

export function countPrograms({ programs }) {
  const installed = programs.filter((program) => program.installed === true).length;
  const available = programs.filter((program) => program.installed === false).length;
  return { total: programs.length, installed, available, attention: programs.filter(needsAttention).length };
}

export function inventoryErrors({ errors, appdirError, outdatedError }) {
  return [
    ...errors,
    ...(appdirError ? [`Moved apps cannot be detected: ${appdirError}`] : []),
    ...(outdatedError ? [`Updates cannot be detected: ${outdatedError}`] : []),
  ];
}
