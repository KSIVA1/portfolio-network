import { describe, expect, it, vi } from 'vitest';
import { checkLinks } from '../scripts/check-links.ts';
import { fanout } from '../scripts/fanout.ts';
import { fixture } from './unit/helpers.ts';

describe('manifest operations', () => {
  it('flags a broken link in a controlled fixture', async () => {
    const manifest = fixture('valid');
    const broken = manifest.campaigns[0].creatives[0].href;
    const request = vi.fn(async input => new Response(null, { status: String(input) === broken ? 404 : 200 }));
    const results = await checkLinks(manifest, request);
    expect(results.filter(item => !item.ok)).toEqual([{ href: broken, status: 404, ok: false }]);
  });

  it('dry-runs only after the requested commit is published and sends no requests', async () => {
    const manifest = fixture('valid');
    const post = vi.fn();
    const options = {
      dryRun: true,
      expectedCommit: manifest.meta.commit,
      hooks: {},
      readManifest: async () => manifest,
      post,
      attempts: 1,
    };
    await expect(fanout(options)).resolves.toEqual([
      { site: 'clientops', outcome: 'dry-run' },
      { site: 'commerceprofitlab', outcome: 'dry-run' },
    ]);
    await expect(fanout({ ...options, expectedCommit: 'b'.repeat(40) })).rejects.toThrow('expected commit');
    expect(post).not.toHaveBeenCalled();
  });
});
