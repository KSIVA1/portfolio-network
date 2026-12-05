import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { selectCampaign, type ManifestV1, type PlacementContext } from 'portfolio-network/core';
import { getPublishedManifest } from './manifest-client.ts';

const directory = new URL('../fixtures/', import.meta.url);
const fixtureTime = '2027-01-11T00:00:00.000Z';
const pilot: PlacementContext = {
  placementId: 'clientops.tool.after-related', routeCategory: 'tool:json', routeKey: '/tools/json-formatter/',
};
const calculator: PlacementContext = {
  placementId: 'supplycalc.calculator.page-end', routeCategory: 'calculator:concrete', routeKey: '/concrete-calculator/',
};

function preview(manifest: ManifestV1, site: string, context: PlacementContext, buildTime: string) {
  const result = selectCampaign({ status: 'ok', manifest, site, buildTime, warnings: [] }, context);
  return {
    selected: result.kind === 'fill' ? result.campaign : result.reason,
    noFill: result.noFillProbability ?? (result.kind === 'no-fill' ? 1 : 0),
    weights: result.weights ?? [],
  };
}

async function fixture(name: string): Promise<ManifestV1> {
  return JSON.parse(await readFile(new URL(name + '.json', directory), 'utf8')) as ManifestV1;
}

async function checkFixture() {
  const manifest = await fixture('valid');
  manifest.placements.find(item => item.id === pilot.placementId)!.noFillWeight = 0.5;
  const example = preview(manifest, 'clientops', pilot, fixtureTime);
  assert.ok(Math.abs(example.noFill - 1 / 3) < 0.02);
  const coldStart = preview(await fixture('cold-start'), 'supplycalc', calculator, fixtureTime);
  assert.ok(Math.abs(coldStart.weights.find(item => item.campaign === 'garden-planner')!.probability - 0.6021) < 0.02);
  for (const [label, modify] of [
    ['network', (m: ManifestV1) => { m.network.enabled = false; }],
    ['publisher', (m: ManifestV1) => { m.publishers.clientops.enabled = false; }],
    ['placement', (m: ManifestV1) => { m.placements.find(item => item.id === pilot.placementId)!.enabled = false; }],
    ['campaign', (m: ManifestV1) => { m.campaigns = []; }],
  ] as const) {
    const disabled = structuredClone(manifest);
    modify(disabled);
    assert.equal(preview(disabled, 'clientops', pilot, fixtureTime).weights.length, 0, label);
    console.log('PASS %s kill switch', label);
  }
  console.log('Pilot no-fill %s%%. Cold-start garden share %s%%.',
    (100 * example.noFill).toFixed(2),
    (100 * coldStart.weights.find(item => item.campaign === 'garden-planner')!.probability).toFixed(2));
}

async function sitemapPaths(origin: string, url = origin + '/sitemap.xml', depth = 0): Promise<string[]> {
  if (depth > 2 || new URL(url).origin !== origin) return [];
  const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(8_000) });
  if (!response.ok) throw new Error('Sitemap unavailable: ' + new URL(origin).hostname);
  const xml = await response.text();
  const entries = [...xml.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/g)]
    .flatMap(match => {
      const entry = URL.parse(match[1].trim().replaceAll('&amp;', '&'));
      return entry && entry.origin === origin && !entry.search && !entry.hash ? [entry] : [];
    });
  if (!xml.includes('<sitemapindex')) return entries.map(entry => entry.pathname);
  const childPaths = await Promise.all(entries.slice(0, 30).map(entry => sitemapPaths(origin, entry.href, depth + 1)));
  return childPaths.flat();
}

function siteContext(site: string, routeKey: string): PlacementContext | undefined {
  const first = /^\/([^/]+)(?:\/([^/]+))?/.exec(routeKey);
  if (!first) return;
  const [, section, slug] = first;
  if (site === 'clientops') {
    if (section === 'guides' && slug) return { placementId: 'clientops.guide.end', routeCategory: 'guide', routeKey };
    // These stable tool categories are explicit. Unknown tools need the consumer's catalog.
    const toolCategories: Record<string, string> = {
      'json-formatter': 'json', 'json-to-csv': 'convert', 'base64': 'encoding', 'jwt-decoder': 'security',
    };
    if (section === 'tools' && slug && Object.hasOwn(toolCategories, slug)) {
      return { placementId: 'clientops.tool.after-related', routeCategory: 'tool:' + toolCategories[slug], routeKey };
    }
  }
  if (site === 'supplycalc') {
    if (section === 'guides' && slug) return { placementId: 'supplycalc.guide.end', routeCategory: 'guide', routeKey };
    if (!slug && section.endsWith('-calculator')) {
      return { placementId: 'supplycalc.calculator.page-end', routeCategory: 'calculator:' + section, routeKey };
    }
  }
  if (site === 'commerceprofitlab') {
    if (section === 'guides' && slug) return { placementId: 'commerceprofitlab.guide.end', routeCategory: 'guide', routeKey };
    if (section === 'platforms' && slug?.endsWith('-calculator')) {
      return { placementId: 'commerceprofitlab.calculator.after-related', routeCategory: 'calculator:' + slug, routeKey };
    }
  }
  if (site === 'inboxfornow') {
    const developer = ['testing-signup-emails', 'email-not-arriving'];
    if (section === 'guides') {
      return { placementId: 'inboxfornow.guide.end', routeCategory: slug && developer.includes(slug) ? 'guide:developer' : 'guide', routeKey };
    }
    if (section === 'use-case' && slug && ['venmo', 'steam', 'spotify', 'notion', 'amazon'].includes(slug)) {
      return { placementId: 'inboxfornow.usecase-guide.end', routeCategory: 'usecase-guide', routeKey };
    }
  }
}

async function previewLive(url?: string) {
  const manifest = await getPublishedManifest(url);
  const buildTime = new Date().toISOString();
  console.log('Manifest %s, delivery %s', manifest.meta.version, manifest.network.enabled ? 'enabled' : 'disabled');
  for (const asset of manifest.assets.filter(item => item.status === 'active')) {
    const paths = new Set(await sitemapPaths(asset.origin));
    const assignments = new Map<string, number>();
    let classified = 0;
    for (const path of paths) {
      const context = siteContext(asset.id, path);
      if (!context) continue;
      classified++;
      const result = preview(manifest, asset.id, context, buildTime).selected;
      assignments.set(result, (assignments.get(result) ?? 0) + 1);
    }
    console.log('%s | %d classified paths of %d | %s', asset.id, classified, paths.size,
      [...assignments].map(([outcome, count]) => outcome + '=' + count).join(', ') || 'no card contexts');
  }
}

try {
  if (process.argv.includes('--fixture')) await checkFixture();
  else await previewLive(process.env.NETWORK_MANIFEST_URL);
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Preview failed');
  process.exitCode = 1;
}
