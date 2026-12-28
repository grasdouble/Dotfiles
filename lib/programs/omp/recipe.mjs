export function describeOmpRecipe(operation) {
  if (operation === 'remove') return [];
  return ['ask whether to use the personal or professional OMP config, synchronize the pinned plugins of that profile, and link its config and model providers file, the extension, and the French system prompt.'];
}

export async function applyOmpRecipe(operation, dryRun, { root, command }) {
  if (operation === 'remove') return true;
  if (dryRun) {
    for (const line of describeOmpRecipe(operation)) console.log(`Would ${line}`);
    return true;
  }
  // link_config.sh runs first: the other scripts follow the profile it links.
  for (const script of ['link_config.sh', 'sync_plugins.sh', 'link_extension.sh']) {
    const result = await command('bash', [`${root}/lib/programs/omp/scripts/${script}`]);
    if (result.error || result.status !== 0) return false;
  }
  return true;
}
