export function statusFor(program) {
  if (program.appdirOutdated) return 'APPDIR OLD';
  return program.installed === null ? 'UNKNOWN' : program.installed ? 'INSTALLED' : 'AVAILABLE';
}

export function statusColor(program) {
  if (program.appdirOutdated || program.installed === null) return 'yellow';
  return program.installed ? 'green' : 'gray';
}

/** The inventory has no installed formulae, not even an unknown list, until it is first read. */
export const isLoaded = ({ installedFormulae }) => installedFormulae !== undefined;

export function countPrograms({ programs }) {
  const installed = programs.filter((program) => program.installed === true).length;
  const available = programs.filter((program) => program.installed === false).length;
  return { total: programs.length, installed, available, unknown: programs.length - installed - available };
}

export function inventoryErrors({ errors, appdirError }) {
  return appdirError ? [...errors, `Moved apps cannot be detected: ${appdirError}`] : errors;
}
