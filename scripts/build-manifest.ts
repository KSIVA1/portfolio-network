import { copyFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createManifest, writeManifest } from './manifest.ts';
import { readRegistry, repositoryRoot } from './registry.ts';

try {
  const gitOptions = { cwd: repositoryRoot, encoding: 'utf8' } as const;
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], gitOptions).trim();
  const epoch = execFileSync('git', ['log', '-1', '--format=%ct', 'HEAD'], gitOptions).trim();
  const publishedAt = new Date(Number(epoch) * 1_000);
  const registry = await readRegistry(fileURLToPath(new URL('registry/', repositoryRoot)), publishedAt);
  const manifest = await createManifest(registry, commit, publishedAt);
  const output = await writeManifest(fileURLToPath(new URL('public/v1/', repositoryRoot)), manifest);
  await copyFile(new URL('config/pages-headers', repositoryRoot), new URL('public/_headers', repositoryRoot));
  console.log('Manifest %s written (%d bytes, %d active campaigns).', output.version, output.size, manifest.campaigns.length);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
