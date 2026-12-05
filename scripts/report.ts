import { mkdir, writeFile } from 'node:fs/promises';
import { getPublishedManifest } from './manifest-client.ts';
import { checkLinks } from './check-links.ts';

try {
  const manifest = await getPublishedManifest(process.env.NETWORK_MANIFEST_URL);
  const links = await checkLinks(manifest);
  const rows = await Promise.all(manifest.assets.filter(asset => asset.status === 'active').map(async asset => {
    try {
      const response = await fetch(asset.origin + '/about/', {
        redirect: 'manual', signal: AbortSignal.timeout(8_000),
      });
      if (!response.ok) {
        void response.body?.cancel().catch(() => {});
        return '| ' + asset.id + ' | unavailable |';
      }
      const html = await response.text();
      const match = /\bdata-pn-mv="([0-9a-f.-]+)"/.exec(html);
      return '| ' + asset.id + ' | ' + (match?.[1] ?? 'no rendered version') + ' |';
    } catch {
      return '| ' + asset.id + ' | unavailable |';
    }
  }));
  const failed = links.filter(link => !link.ok);
  const report = [
    '# Portfolio Network health', '',
    'Checked ' + new Date().toISOString() + '.', '',
    '- Manifest version: ' + manifest.meta.version,
    '- Global delivery: ' + (manifest.network.enabled ? 'enabled' : 'disabled'),
    '- Active campaigns: ' + manifest.campaigns.length,
    '- Links passed: ' + (links.length - failed.length) + ' of ' + links.length, '',
    '| Site | About-page manifest version |', '|---|---|', ...rows,
  ];
  if (failed.length) report.push('', '## Link failures', '', ...failed.map(link => '- ' + link.href + ' (HTTP ' + link.status + ')'));
  await mkdir('reports', { recursive: true });
  await writeFile('reports/health-latest.md', report.join('\n') + '\n');
  console.log('Wrote reports/health-latest.md');
  if (failed.length) process.exitCode = 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Health report failed');
  process.exitCode = 1;
}
