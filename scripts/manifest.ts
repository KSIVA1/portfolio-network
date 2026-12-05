import { link, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { dayMs, type Registry, validateSchema } from './registry.ts';

export async function createManifest(registry: Registry, commit: string, publishedAt: Date) {
  const timestamp = publishedAt.toISOString();
  const version = timestamp.slice(0, 10) + '.1-' + commit.slice(0, 12);
  const meta = {
    schemaVersion: registry.network.schemaVersion,
    version,
    commit,
    publishedAt: timestamp,
    expiresAt: new Date(publishedAt.getTime() + registry.network.policy.manifestTtlDays * dayMs).toISOString(),
    minPackage: '1.0.0',
    generator: 'portfolio-network/scripts/build-manifest.ts',
  };
  const { enabled, label, footerHeading, ownershipLine, policy } = registry.network;
  const assetsById = new Map(registry.assets.map(asset => [asset.id, asset]));
  const creativesById = new Map(registry.creatives.map(creative => [creative.id, creative]));
  const assets = registry.assets.map(({ category, audiences, owner, ...asset }) => asset);
  const placements = registry.placements.placements.map(({ notes, version, ...placement }) => placement);
  const campaigns = registry.campaigns.filter(campaign => campaign.status === 'active').map(campaign => {
    const { approvedBy, timeZone, creatives, ...publicCampaign } = campaign;
    const destination = assetsById.get(campaign.destination)!;
    return {
      ...publicCampaign,
      performance: 1,
      creatives: creatives.map(id => {
        const creative = creativesById.get(id)!;
        return {
          id,
          headline: creative.headline,
          description: creative.description,
          cta: creative.cta,
          href: destination.origin + creative.landingPath,
        };
      }),
    };
  });
  const manifest = {
    meta,
    network: {
      enabled, label, footerHeading, ownershipLine,
      policy: {
        epsilon: policy.epsilon,
        relevanceThreshold: policy.relevanceThreshold,
        expiryLookaheadDays: policy.expiryLookaheadDays,
      },
    },
    publishers: registry.placements.publishers,
    assets,
    placements,
    relevance: registry.relevance,
    campaigns,
  };
  await validateSchema('manifest.v1', manifest);
  return manifest;
}

export async function writeManifest(outputDirectory: string, manifest: Awaited<ReturnType<typeof createManifest>>) {
  const contents = JSON.stringify(manifest, null, 2) + '\n';
  const size = Buffer.byteLength(contents);
  if (size > 1024 * 1024) throw new Error('Manifest exceeds the 1 MiB loader limit');

  await mkdir(outputDirectory, { recursive: true });
  const work = await mkdtemp(join(outputDirectory, '.manifest-'));
  const temporary = join(work, 'manifest.json');
  const versioned = join(outputDirectory, 'manifest.' + manifest.meta.version + '.json');
  try {
    await writeFile(temporary, contents, { flag: 'wx' });
    try {
      await link(temporary, versioned);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      if (await readFile(versioned, 'utf8') !== contents) {
        throw new Error('Existing manifest version has different contents: ' + manifest.meta.version);
      }
    }
    await rename(temporary, join(outputDirectory, 'manifest.json'));
  } finally {
    await rm(work, { recursive: true, force: true });
  }
  return { version: manifest.meta.version, size };
}
