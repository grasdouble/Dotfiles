import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const bundledFormulae = ['qemu', 'docker', 'docker-buildx'];

async function resolveDockerPluginDirectory(command, printError) {
  const result = await command('brew', ['--prefix'], { capture: true });
  const prefix = (result.stdout || '').trim();
  if (result.error || result.status !== 0 || !prefix) {
    printError('Could not resolve the Homebrew prefix for Docker Buildx.');
    return null;
  }
  return path.join(prefix, 'lib/docker/cli-plugins');
}

function updateDockerConfig(operation, pluginDirectory, printError) {
  const configPath = path.join(process.env.HOME || os.homedir(), '.docker', 'config.json');
  let configFile = configPath;
  const linkStat = fs.lstatSync(configPath, { throwIfNoEntry: false });
  if (!linkStat && operation === 'remove') return true;
  if (linkStat?.isSymbolicLink()) {
    try {
      configFile = fs.realpathSync(configPath);
    } catch (error) {
      printError(`Could not resolve Docker config symlink ${configPath}: ${error.message}`);
      return false;
    }
  } else if (linkStat && !linkStat.isFile()) {
    printError(`Docker config path is not a regular file: ${configPath}`);
    return false;
  }

  let config = {};
  let fileStat;
  if (linkStat) {
    try {
      config = JSON.parse(fs.readFileSync(configFile, 'utf8'));
      fileStat = fs.statSync(configFile);
    } catch (error) {
      printError(`Could not read Docker config ${configPath}: ${error.message}`);
      return false;
    }
    if (!config || Array.isArray(config) || typeof config !== 'object' || !fileStat.isFile()) {
      printError(`Docker config must contain a JSON object: ${configPath}`);
      return false;
    }
  }

  const pluginDirectories = config.cliPluginsExtraDirs;
  if (operation === 'install') {
    if (pluginDirectories !== undefined && !Array.isArray(pluginDirectories)) {
      printError(`Docker config cliPluginsExtraDirs must be an array: ${configPath}`);
      return false;
    }
    if (pluginDirectories?.includes(pluginDirectory)) return true;
    config.cliPluginsExtraDirs = [...(pluginDirectories || []), pluginDirectory];
  } else {
    if (!Array.isArray(pluginDirectories)) return true;
    const remaining = pluginDirectories.filter((directory) => directory !== pluginDirectory);
    if (remaining.length === pluginDirectories.length) return true;
    if (remaining.length) config.cliPluginsExtraDirs = remaining;
    else delete config.cliPluginsExtraDirs;
  }

  const mode = fileStat ? fileStat.mode & 0o777 : 0o600;
  const temporaryPath = `${configFile}.dotfiles-${process.pid}.tmp`;
  try {
    fs.mkdirSync(path.dirname(configFile), { recursive: true });
    fs.writeFileSync(temporaryPath, `${JSON.stringify(config, null, 2)}\n`, { mode });
    fs.renameSync(temporaryPath, configFile);
    return true;
  } catch (error) {
    try { fs.rmSync(temporaryPath, { force: true }); } catch {}
    printError(`Could not update Docker config ${configPath}: ${error.message}`);
    return false;
  }
}

export function describeColimaRecipe(operation, { packages, pluginDirectory = "Homebrew's lib/docker/cli-plugins" }) {
  const removing = operation === 'remove';
  const configPath = path.join(process.env.HOME || os.homedir(), '.docker', 'config.json');
  return [
    ...(packages.length ? [`run: brew ${removing ? 'uninstall' : 'install'} --formula ${packages.join(' ')}`] : []),
    `${removing ? 'remove' : 'add'} ${pluginDirectory} ${removing ? 'from' : 'to'} ${configPath}.`,
  ];
}

export async function applyColimaRecipe(operation, dryRun, {
  command, packages = bundledFormulae, printError = console.error,
}) {
  const pluginDirectory = await resolveDockerPluginDirectory(command, printError);
  if (!pluginDirectory) return false;
  const brewOperation = operation === 'remove' ? 'uninstall' : 'install';
  if (dryRun) {
    for (const line of describeColimaRecipe(operation, { packages: bundledFormulae, pluginDirectory })) console.log(`Would ${line}`);
    return true;
  }

  let formulae = packages;
  if (operation === 'remove') {
    const result = await command('brew', ['list', '--formula', '--versions'], { capture: true });
    if (result.error || result.status !== 0) return false;
    const installed = new Set((result.stdout || '').split(/\r?\n/)
      .map((line) => line.trim().split(/\s+/, 1)[0])
      .filter(Boolean)
      .map((name) => name.split('/').at(-1)));
    formulae = packages.filter((name) => installed.has(name));
  }

  if (formulae.length) {
    const result = await command('brew', [brewOperation, '--formula', ...formulae]);
    if (result.error || result.status !== 0) return false;
  }
  return updateDockerConfig(operation === 'remove' ? 'remove' : 'install', pluginDirectory, printError);
}
