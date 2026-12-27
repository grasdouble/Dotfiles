import { brewFailure } from './manager.mjs';

const shortName = (packageName) => packageName.split('/').at(-1);

async function readJson(args, run) {
  const result = await run('brew', args, { capture: true });
  if (result.error || result.status !== 0) return { error: brewFailure(args, result) };
  try {
    return { data: JSON.parse(result.stdout) };
  } catch (error) {
    return { error: `brew ${args.join(' ')} returned invalid JSON:\n${error.message}` };
  }
}

/** Reads the packages `brew upgrade` would upgrade, as `versions` by `packageKey`. Pinned ones are left out. */
export async function getOutdated({ run }) {
  const { data, error } = await readJson(['outdated', '--json=v2'], run);
  const versions = new Map();
  for (const [kind, packages] of [['formula', data?.formulae ?? []], ['cask', data?.casks ?? []]]) {
    for (const { name, installed_versions: installed, current_version: available, pinned } of packages) {
      if (!pinned) versions.set(`${kind}:${shortName(name)}`, { installed: installed.join(', '), available });
    }
  }
  return { versions, error: error ?? null };
}

export const packageKey = ({ kind, package: packageName }) => `${kind}:${shortName(packageName)}`;

/** Returns the normalized address, in which control characters are percent-encoded, or null when it is not a web address. */
function webAddress(value) {
  if (!URL.canParse(value)) return null;
  const { protocol, href } = new URL(value);
  return ['http:', 'https:'].includes(protocol) ? href : null;
}

/** Reads the description and homepage of one program. `unavailable` explains why they are missing. */
export async function getMetadata(program, { run }) {
  // Asking Homebrew about a package of a missing tap would add that tap.
  if (program.package.includes('/') && !program.installed) return { unavailable: 'shown once installed (third-party tap)' };
  const args = ['info', '--json=v2', program.kind === 'cask' ? '--cask' : '--formula', program.package];
  const { data, error } = await readJson(args, run);
  if (error) return { unavailable: 'brew info failed' };
  const [info] = [...(data.formulae ?? []), ...(data.casks ?? [])];
  if (!info) return { unavailable: 'unknown to Homebrew' };
  return { description: info.desc || null, homepage: webAddress(info.homepage) };
}
