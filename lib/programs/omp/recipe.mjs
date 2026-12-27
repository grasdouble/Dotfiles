export function describeOmpRecipe(operation) {
  if (operation === 'remove') return [];
  return ['synchronize pinned OMP plugins, ask whether to use the personal or professional OMP config, and link the selected config, extension, and French system prompt.'];
}

export async function applyOmpRecipe(operation, dryRun, { root, command }) {
  if (operation === 'remove') return true;
  if (dryRun) {
    for (const line of describeOmpRecipe(operation)) console.log(`Would ${line}`);
    return true;
  }
  for (const script of ['sync_plugins.sh', 'link_config.sh', 'link_extension.sh']) {
    const result = await command('bash', [`${root}/lib/programs/omp/scripts/${script}`]);
    if (result.error || result.status !== 0) return false;
  }
  return true;
}
