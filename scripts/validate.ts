import { fileURLToPath } from 'node:url';
import { readRegistry, repositoryRoot } from './registry.ts';

const registryDirectory = fileURLToPath(new URL('registry/', repositoryRoot));

try {
  const registry = await readRegistry(registryDirectory, new Date());
  console.log('Registry valid: %d assets, %d placements, %d campaigns, %d creatives.',
    registry.assets.length, registry.placements.placements.length, registry.campaigns.length, registry.creatives.length);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
