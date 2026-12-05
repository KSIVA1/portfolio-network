import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { getPublishedManifest } from './manifest-client.ts';

const expectedHookPath = /^\/client\/v4\/pages\/webhooks\/deploy_hooks\/[a-zA-Z0-9-]+$/;
const sites = ['clientops', 'commerceprofitlab'] as const;
type Site = (typeof sites)[number];

export async function fanout(options: {
  dryRun: boolean; expectedCommit: string; hooks: Partial<Record<Site, string>>; manifestUrl?: string;
  readManifest?: typeof getPublishedManifest; post?: typeof fetch; attempts?: number;
}) {
  const readManifest = options.readManifest ?? getPublishedManifest;
  const attempts = options.attempts ?? 40;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const manifest = await readManifest(options.manifestUrl).catch(() => null);
    if (manifest?.meta.commit === options.expectedCommit) {
      const results = [];
      for (const site of sites) {
        const hook = options.hooks[site];
        if (options.dryRun || !hook) {
          results.push({ site, outcome: options.dryRun ? 'dry-run' : 'hook unavailable' });
          continue;
        }
        const url = URL.parse(hook);
        if (!url || url.origin !== 'https://api.cloudflare.com' || url.username || url.password ||
            url.search || url.hash || !expectedHookPath.test(url.pathname)) {
          throw new Error('Invalid deploy hook configuration for ' + site);
        }
        const response = await (options.post ?? fetch)(url, {
          method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8_000),
        }).catch(() => { throw new Error('Deploy hook request failed for ' + site); });
        void response.body?.cancel().catch(() => {});
        if (!response.ok) throw new Error('Deploy hook failed for ' + site + ' with HTTP ' + response.status);
        results.push({ site, outcome: 'requested rebuild' });
      }
      return results;
    }
    if (attempt + 1 < attempts) await delay(15_000);
  }
  throw new Error('Published manifest did not reach the expected commit');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const expectedCommit = process.env.GITHUB_SHA;
    if (!expectedCommit || !/^[a-f0-9]{40}$/.test(expectedCommit)) throw new Error('Set the expected Git commit');
    const results = await fanout({
      expectedCommit, dryRun: process.env.DRY_RUN !== 'false', manifestUrl: process.env.NETWORK_MANIFEST_URL,
      hooks: { clientops: process.env.HOOK_CLIENTOPS, commerceprofitlab: process.env.HOOK_CPL },
    });
    for (const result of results) console.log('%s: %s', result.site, result.outcome);
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Fanout failed');
    process.exitCode = 1;
  }
}
