import { pathToFileURL } from 'node:url';
import type { ManifestV1 } from 'portfolio-network/core';
import { getPublishedManifest } from './manifest-client.ts';

export async function checkLinks(manifest: ManifestV1, request: typeof fetch = fetch) {
  const hrefs = new Set(manifest.assets
    .filter(asset => asset.directory && asset.status === 'active')
    .map(asset => asset.origin + '/'));
  for (const campaign of manifest.campaigns) for (const creative of campaign.creatives) hrefs.add(creative.href);
  const results = [];
  for (const href of hrefs) {
    try {
      const response = await request(href, { redirect: 'manual', signal: AbortSignal.timeout(8_000) });
      void response.body?.cancel().catch(() => {});
      results.push({ href, status: response.status, ok: response.status === 200 && !response.redirected });
    } catch {
      results.push({ href, status: 0, ok: false });
    }
  }
  return results;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const results = await checkLinks(await getPublishedManifest(process.env.NETWORK_MANIFEST_URL));
    for (const result of results) console.log('%s %d %s', result.ok ? 'PASS' : 'FAIL', result.status, result.href);
    if (results.some(result => !result.ok)) process.exitCode = 1;
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Link check failed');
    process.exitCode = 1;
  }
}
