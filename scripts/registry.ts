import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { parseDocument } from 'yaml';

type Asset = {
  id: string;
  brand: string;
  status: 'onboarding' | 'active' | 'paused' | 'retired';
  origin: string;
  category: string;
  audiences: { primary: string[]; secondary: string[] };
  descriptor: string;
  monogram?: { text: string; bg: string; fg: string };
  approvedLandingPaths: string[];
  directory: boolean;
  owner?: string;
};
type Placement = {
  id: string;
  site: string;
  format: 'card' | 'footer' | 'projects';
  routeCategories: string[];
  enabled: boolean;
  noFillWeight?: number;
  version: number;
  notes?: string;
};
type Publisher = { enabled: boolean };
type Relevance = { source: string; destination: string; routeCategories: string[]; r: number };
type Bounds = { priority: [number, number]; growthBoost: [number, number]; performance: [number, number] };
type Network = {
  schemaVersion: 1;
  enabled: boolean;
  label: string;
  footerHeading: string;
  ownershipLine: string;
  policy: {
    epsilon: number;
    relevanceThreshold: number;
    expiryLookaheadDays: number;
    bounds: Bounds;
    maxBoostDays: number;
    manifestTtlDays: number;
  };
  allowedUtmMedium: 'network';
};
type Campaign = {
  id: string;
  destination: string;
  status: 'draft' | 'approved' | 'active' | 'paused' | 'ended';
  publishers: string[];
  placements: string[];
  priority: number;
  growthBoost: number;
  boostExpiresAt: string | null;
  startsAt: string;
  endsAt: string;
  timeZone: 'UTC';
  creatives: string[];
  excludeRouteCategories: string[];
  approvedBy: string | null;
};
type Creative = {
  id: string;
  campaign: string;
  format: 'card';
  headline: string;
  description: string;
  cta: string;
  landingPath: string;
  image: null;
  status: 'draft' | 'approved' | 'retired';
  factsVerifiedAt: string | null;
  approvedBy: string | null;
};

export type Registry = {
  network: Network;
  assets: Asset[];
  placements: { publishers: Record<string, Publisher>; placements: Placement[] };
  relevance: Relevance[];
  campaigns: Campaign[];
  creatives: Creative[];
};

export const dayMs = 86_400_000;
export const repositoryRoot = new URL('..', import.meta.url);
const keys = ['network', 'assets', 'placements', 'relevance', 'campaigns', 'creatives'] as const;
const ajv = new Ajv2020({ allErrors: true, strict: true });
addFormats.default(ajv);

export async function validateSchema(schema: string, value: unknown): Promise<void> {
  const existing = ajv.getSchema(schema);
  if (!existing) {
    const source = await readFile(new URL('schema/' + schema + '.schema.json', repositoryRoot), 'utf8');
    if (!ajv.getSchema(schema)) ajv.addSchema(JSON.parse(source), schema);
  }
  const validate = ajv.getSchema(schema)!;
  if (!validate(value)) {
    const details = (validate.errors ?? []).map(error => {
      return (error.instancePath || '/') + ' ' + error.message;
    }).join('; ');
    throw new Error(schema + ': ' + details);
  }
}

export async function readRegistry(directory: string, publishedAt: Date): Promise<Registry> {
  const entries = await Promise.all(keys.map(async name => {
    const filename = join(directory, name + '.yaml');
    const source = await readFile(filename, 'utf8');
    const document = parseDocument(source, { uniqueKeys: true, strict: true });
    if (document.errors.length || document.warnings.length) {
      throw new Error(name + '.yaml: ' + [...document.errors, ...document.warnings].map(issue => issue.message).join('; '));
    }
    const value: unknown = document.toJS({ maxAliasCount: 0 });
    await validateSchema('registry.' + name, value);
    return [name, value] as const;
  }));
  const registry = Object.fromEntries(entries) as Registry;
  validateReferences(registry, publishedAt);
  return registry;
}

function indexById<T extends { id: string }>(items: T[], kind: string): Map<string, T> {
  const indexed = new Map<string, T>();
  for (const item of items) {
    if (indexed.has(item.id)) throw new Error('Duplicate ' + kind + ': ' + item.id);
    indexed.set(item.id, item);
  }
  return indexed;
}

function mustGet<T>(items: Map<string, T>, id: string, label: string): T {
  const item = items.get(id);
  if (!item) throw new Error(label + ' references unknown ID: ' + id);
  return item;
}

function luminance(hex: string): number {
  const channels = [1, 3, 5].map(offset => {
    const channel = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function validateCopy(text: string, label: string): void {
  const bannedWords = /\b(?:best|guaranteed|today only|limited time|click here|advertisement|sponsored)\b|(?:^|\W)#1\b/i;
  const url = /https?:|www\.|\b[a-z\d-]+(?:\.[a-z\d-]+)*\.[a-z]{2,63}\b/i;
  if (!text.trim() || bannedWords.test(text) || url.test(text)) throw new Error('Invalid copy: ' + label);
}

function validateReferences(registry: Registry, publishedAt: Date): void {
  const assets = indexById(registry.assets, 'asset');
  const placements = indexById(registry.placements.placements, 'placement');
  const campaigns = indexById(registry.campaigns, 'campaign');
  const creatives = indexById(registry.creatives, 'creative');
  const publishers = registry.placements.publishers;
  const origins = new Set<string>();

  for (const [label, copy] of Object.entries({
    label: registry.network.label,
    footerHeading: registry.network.footerHeading,
    ownershipLine: registry.network.ownershipLine,
  })) validateCopy(copy, 'network.' + label);

  for (const asset of assets.values()) {
    if (new URL(asset.origin).origin !== asset.origin || origins.has(asset.origin)) {
      throw new Error('Noncanonical or duplicate origin: ' + asset.id);
    }
    origins.add(asset.origin);
    validateCopy(asset.brand, asset.id + '.brand');
    validateCopy(asset.descriptor, asset.id + '.descriptor');
    for (const path of asset.approvedLandingPaths) {
      const parsed = new URL(path, asset.origin);
      if (parsed.origin !== asset.origin || parsed.pathname !== path || parsed.search || parsed.hash) {
        throw new Error('Noncanonical landing path: ' + asset.id);
      }
    }
    if (asset.directory && !asset.approvedLandingPaths.includes('/')) {
      throw new Error('Directory asset requires an approved root path: ' + asset.id);
    }
    if (asset.monogram) {
      const shades = [luminance(asset.monogram.bg), luminance(asset.monogram.fg)];
      const ratio = (Math.max(...shades) + 0.05) / (Math.min(...shades) + 0.05);
      if (ratio < 4.5) throw new Error('Monogram contrast below 4.5:1: ' + asset.id);
    }
  }

  for (const site of Object.keys(publishers)) mustGet(assets, site, 'Publisher');
  for (const placement of placements.values()) {
    if (!placement.id.startsWith(placement.site + '.') || !Object.hasOwn(publishers, placement.site)) {
      throw new Error('Invalid publisher for placement: ' + placement.id);
    }
    if (placement.format === 'footer' && placement.id !== placement.site + '.site.footer') {
      throw new Error('Footer placement must use <site>.site.footer: ' + placement.id);
    }
  }

  const relevanceKeys = new Set<string>();
  for (const row of registry.relevance) {
    mustGet(assets, row.source, 'Relevance source');
    mustGet(assets, row.destination, 'Relevance destination');
    if (row.source === row.destination) throw new Error('Self-promotion in relevance: ' + row.source);
    for (const category of row.routeCategories) {
      const key = [row.source, row.destination, category].join(' ');
      if (relevanceKeys.has(key)) throw new Error('Duplicate relevance: ' + key);
      relevanceKeys.add(key);
    }
  }

  for (const campaign of campaigns.values()) {
    const destination = mustGet(assets, campaign.destination, campaign.id);
    const sites = new Set(campaign.placements.map(id => {
      const placement = mustGet(placements, id, campaign.id);
      if (placement.format !== 'card') throw new Error('Campaign references a non-card placement: ' + campaign.id);
      return placement.site;
    }));
    if (sites.has(destination.id)) throw new Error('Self-promotion in campaign: ' + campaign.id);
    if (sites.size !== campaign.publishers.length || campaign.publishers.some(site => !sites.has(site))) {
      throw new Error('Campaign publishers do not match its placements: ' + campaign.id);
    }
    if (Date.parse(campaign.startsAt) >= Date.parse(campaign.endsAt)) {
      throw new Error('Campaign start must precede its end: ' + campaign.id);
    }
    const boostLimit = publishedAt.getTime() + registry.network.policy.maxBoostDays * dayMs;
    if (campaign.growthBoost > 1 && Date.parse(campaign.boostExpiresAt!) > boostLimit) {
      throw new Error('Growth boost exceeds the publication window: ' + campaign.id);
    }
    if (campaign.status === 'active' && destination.status !== 'active') {
      throw new Error('Active campaign requires an active destination: ' + campaign.id);
    }
    for (const id of campaign.creatives) {
      const creative = mustGet(creatives, id, campaign.id);
      if (creative.campaign !== campaign.id) throw new Error('Creative belongs to a different campaign: ' + id);
      if (campaign.status === 'active' && creative.status !== 'approved') {
        throw new Error('Active campaign requires approved creatives: ' + campaign.id + ' / ' + id);
      }
    }
  }

  for (const creative of creatives.values()) {
    const campaign = mustGet(campaigns, creative.campaign, creative.id);
    if (!campaign.creatives.includes(creative.id)) throw new Error('Unlisted creative: ' + creative.id);
    const destination = assets.get(campaign.destination)!;
    if (!destination.approvedLandingPaths.includes(creative.landingPath)) {
      throw new Error('Creative path is outside its destination allowlist: ' + creative.id);
    }
    validateCopy(creative.headline, creative.id + '.headline');
    validateCopy(creative.description, creative.id + '.description');
    validateCopy(creative.cta, creative.id + '.cta');
  }
}
