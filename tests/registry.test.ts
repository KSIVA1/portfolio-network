import { cp, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, stringify } from 'yaml';
import { describe, expect, it } from 'vitest';
import { createManifest, writeManifest } from '../scripts/manifest.ts';
import { readRegistry, repositoryRoot, validateSchema, type Registry } from '../scripts/registry.ts';

const seedDirectory = fileURLToPath(new URL('registry/', repositoryRoot));
const fixtures = fileURLToPath(new URL('fixtures/', repositoryRoot));
const date = new Date('2027-01-11T00:00:00Z');
const commit = '3f9c2ab' + '0'.repeat(33);

async function scratch<T>(run: (dir: string) => Promise<T>): Promise<T> {
  const directory = await mkdtemp(join(tmpdir(), 'pn-registry-'));
  try {
    return await run(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function updateRegistryFile<K extends keyof Registry>(
  directory: string, name: K, change: (input: Registry[K]) => void,
) {
  const file = join(directory, name + '.yaml');
  const value = parse(await readFile(file, 'utf8')) as Registry[K];
  change(value);
  await writeFile(file, stringify(value));
}

describe('registry rejects unsafe or inconsistent input', () => {
  function rejects<K extends keyof Registry>(
    name: string, file: K, change: (input: Registry[K]) => void, expected: RegExp,
  ) {
    it(name, () => scratch(async directory => {
      await cp(seedDirectory, directory, { recursive: true });
      await updateRegistryFile(directory, file, change);
      await expect(readRegistry(directory, date)).rejects.toThrow(expected);
    }));
  }

  rejects('rejects duplicate IDs', 'assets', assets => assets.push(structuredClone(assets[0])), /Duplicate asset/);
  rejects('rejects unapproved paths', 'creatives', creatives => {
    creatives[0].landingPath = '/unapproved/';
  }, /outside its destination allowlist/);
  rejects('rejects insecure origins', 'assets', assets => {
    assets[0].origin = 'http://example.invalid';
  }, /registry\.assets: \/0\/origin/);
  rejects('rejects self-promotion', 'campaigns', campaigns => {
    campaigns[0].destination = campaigns[0].publishers[0];
  }, /Self-promotion in campaign/);
  rejects('rejects publishers outside the campaign placements', 'campaigns', campaigns => {
    campaigns[0].publishers = ['supplycalc'];
  }, /publishers do not match/);
  rejects('rejects a wrong creative reference', 'campaigns', campaigns => {
    campaigns[0].creatives = [campaigns[1].creatives[0]];
  }, /different campaign/);
  it('rejects unapproved creatives on an active campaign', () => scratch(async directory => {
    await cp(seedDirectory, directory, { recursive: true });
    await updateRegistryFile(directory, 'campaigns', campaigns => {
      campaigns[0].status = 'active';
      campaigns[0].approvedBy = 'Test reviewer';
    });
    await updateRegistryFile(directory, 'creatives', creatives => {
      creatives[0].status = 'draft';
      creatives[0].approvedBy = null;
    });
    await expect(readRegistry(directory, date)).rejects.toThrow(/requires approved creatives/);
  }));
  rejects('rejects inverted campaign dates', 'campaigns', campaigns => {
    campaigns[0].startsAt = campaigns[0].endsAt;
  }, /start must precede/);
  rejects('rejects excessive boost dates', 'campaigns', campaigns => {
    campaigns[0].growthBoost = 1.5;
    campaigns[0].boostExpiresAt = '2027-12-31T00:00:00Z';
  }, /boost exceeds the publication window/);
  rejects('rejects copy that makes a prohibited claim', 'creatives', creatives => {
    creatives[0].headline = 'Guaranteed sales growth';
  }, /Invalid copy.*headline/);
  rejects('rejects URLs in promotion copy', 'creatives', creatives => {
    creatives[0].description = 'Visit example.invalid';
  }, /Invalid copy.*description/);
  rejects('rejects insufficient monogram contrast', 'assets', assets => {
    assets[0].monogram = { text: 'CO', fg: '#FFFFFF', bg: '#FFFFFF' };
  }, /Monogram contrast below/);
  rejects('rejects duplicate relevance scopes', 'relevance', relevance => {
    relevance.push(structuredClone(relevance[0]));
  }, /Duplicate relevance/);
  it('rejects duplicate YAML keys', () => scratch(async directory => {
    await cp(seedDirectory, directory, { recursive: true });
    const file = join(directory, 'network.yaml');
    await writeFile(file, await readFile(file, 'utf8') + '\nenabled: true\n');
    await expect(readRegistry(directory, date)).rejects.toThrow(/Map keys must be unique/);
  }));
});

describe('resolved manifest', () => {
  it('keeps inactive campaigns and registry-only data out of a disabled manifest', async () => {
    const registry = await readRegistry(seedDirectory, date);
    registry.network.enabled = false;
    registry.campaigns = registry.campaigns.map(campaign => ({ ...campaign, status: 'approved' }));
    const manifest = await createManifest(registry, commit, date);
    expect(manifest.network.enabled).toBe(false);
    expect(manifest.campaigns).toEqual([]);
    expect(manifest.assets).toHaveLength(4);
    expect(manifest.assets[0]).not.toHaveProperty('owner');
    expect(manifest.placements[0]).not.toHaveProperty('version');
    expect(manifest.meta.expiresAt).toBe('2027-04-11T00:00:00.000Z');
  });

  it('emits only active campaigns with resolved approved hrefs', () => scratch(async directory => {
    await cp(seedDirectory, directory, { recursive: true });
    const campaignFile = join(directory, 'campaigns.yaml');
    const creativeFile = join(directory, 'creatives.yaml');
    const campaigns = parse(await readFile(campaignFile, 'utf8')) as Registry['campaigns'];
    const creatives = parse(await readFile(creativeFile, 'utf8')) as Registry['creatives'];
    campaigns[0].status = 'active';
    campaigns[0].approvedBy = 'Test reviewer';
    for (const creative of creatives.filter(entry => campaigns[0].creatives.includes(entry.id))) {
      creative.status = 'approved';
      creative.factsVerifiedAt = '2027-01-11';
      creative.approvedBy = 'Test reviewer';
    }
    await Promise.all([writeFile(campaignFile, stringify(campaigns)), writeFile(creativeFile, stringify(creatives))]);
    const manifest = await createManifest(await readRegistry(directory, date), commit, date);
    expect(manifest.campaigns).toHaveLength(1);
    expect(manifest.campaigns[0].creatives[0].href).toBe('https://commerceprofitlab.com/platforms/etsy-fee-calculator/');
    expect(manifest.campaigns[0]).not.toHaveProperty('approvedBy');
  }));

  it('writes identical current and versioned output and rejects reuse of a version with different output', () => scratch(async directory => {
    const manifest = await createManifest(await readRegistry(seedDirectory, date), commit, date);
    const info = await writeManifest(directory, manifest);
    const versioned = join(directory, 'manifest.' + info.version + '.json');
    const latest = join(directory, 'manifest.json');
    const original = await readFile(latest, 'utf8');
    expect(await readFile(versioned, 'utf8')).toBe(original);
    await expect(writeManifest(directory, manifest)).resolves.toEqual(info);
    await expect(writeManifest(directory, { ...manifest, network: { ...manifest.network, enabled: !manifest.network.enabled } }))
      .rejects.toThrow(/Existing manifest version has different contents/);
    expect(await readFile(latest, 'utf8')).toBe(original);
  }));

  it('checks the frozen schema fixtures', async () => {
    const names = await readdir(fixtures);
    for (const name of names) {
      const value: unknown = JSON.parse(await readFile(join(fixtures, name), 'utf8'));
      const schema = name.startsWith('event-') ? 'event.v1' : 'manifest.v1';
      const error = {
        'future-major.json': /\/meta\/schemaVersion/,
        'malicious-href.json': /\/campaigns\/0\/creatives\/0\/href/,
      }[name];
      if (error) {
        await expect(validateSchema(schema, value)).rejects.toThrow(error);
      } else if (name !== 'oversized.json') {
        await expect(validateSchema(schema, value)).resolves.toBeUndefined();
      }
    }
  });
});
