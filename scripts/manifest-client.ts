import { loadNetwork, type ManifestV1 } from 'portfolio-network/core';

export const defaultManifestUrl = 'https://portfolio-network.pages.dev/v1/manifest.json';

export async function getPublishedManifest(url?: string): Promise<ManifestV1> {
  const result = await loadNetwork({ site: 'clientops', url: url || defaultManifestUrl, now: new Date(), retries: 0 });
  if (result.status !== 'ok') throw new Error('Manifest read failed: ' + result.status);
  return result.manifest;
}
