import { fnv1a32, isoWeek } from './hash.js';
import { findPlacement, matchesRoute } from './placement.js';
import type {
  ManifestAsset, ManifestCampaign, ManifestCreative, ManifestV1, NetworkResult, PlacementContext,
} from './types.js';
import { approvedDestination, withUtm } from './utm.js';

const dayMs = 86_400_000;
const hashSpace = 0x1_0000_0000;

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function relevance(manifest: ManifestV1, source: string, destination: string, category: string): number {
  const rules = manifest.relevance.filter(rule => rule.source === source && rule.destination === destination);
  const exact = rules.find(rule => rule.routeCategories.includes(category));
  return exact?.r ?? rules.find(rule => matchesRoute(rule.routeCategories, category))?.r ?? 0;
}

function inWindow(campaign: ManifestCampaign, buildTime: number, lookahead: number): boolean {
  return Date.parse(campaign.startsAt) <= buildTime && buildTime < Date.parse(campaign.endsAt) - lookahead;
}

export type Weight = { campaign: string; weight: number; probability: number };
type Fill = {
  kind: 'fill';
  campaign: string;
  asset: ManifestAsset;
  creative: ManifestCreative;
  href: string;
  weights: Weight[];
  noFillProbability: number;
};
type NoFill = {
  kind: 'no-fill';
  reason: 'disabled' | 'unavailable' | 'invalid' | 'expired' | 'global_off' | 'site_off' |
    'placement_off' | 'route_ineligible' | 'no_eligible' | 'no_fill_draw' | 'invalid_href';
  weights?: Weight[];
  noFillProbability?: number;
};

export function selectCampaign(network: NetworkResult, context: PlacementContext): Fill | NoFill {
  if (network.status !== 'ok') return { kind: 'no-fill', reason: network.status };
  const { manifest, site } = network;
  if (!manifest.network.enabled) return { kind: 'no-fill', reason: 'global_off' };
  if (!Object.hasOwn(manifest.publishers, site) || !manifest.publishers[site].enabled) {
    return { kind: 'no-fill', reason: 'site_off' };
  }
  const rawPlacement = manifest.placements.find(item => item.id === context.placementId && item.site === site);
  if (!rawPlacement?.enabled || rawPlacement.format !== 'card') return { kind: 'no-fill', reason: 'placement_off' };
  const placement = findPlacement(network, context, 'card');
  if (!placement) return { kind: 'no-fill', reason: 'route_ineligible' };

  const time = Date.parse(network.buildTime);
  const { policy } = manifest.network;
  const lookahead = policy.expiryLookaheadDays * dayMs;
  const source = manifest.assets.find(asset => asset.id === site);
  const inbound = new Set<string>();
  if (source) {
    for (const item of manifest.campaigns) {
      if (item.status !== 'active' || item.destination !== site || !inWindow(item, time, lookahead)) continue;
      if (item.creatives.some(creative => approvedDestination(creative.href, source)?.pathname === context.routeKey)) {
        for (const publisher of item.publishers) inbound.add(publisher);
      }
    }
  }

  const eligible: { id: string; asset: ManifestAsset; creatives: ManifestCreative[]; weight: number }[] = [];
  for (const campaign of manifest.campaigns) {
    if (campaign.status !== 'active' || campaign.destination === site || inbound.has(campaign.destination) ||
        !campaign.publishers.includes(site) || !campaign.placements.includes(placement.id) ||
        !inWindow(campaign, time, lookahead) || matchesRoute(campaign.excludeRouteCategories, context.routeCategory)) continue;
    const asset = manifest.assets.find(item => item.id === campaign.destination && item.status === 'active');
    if (!asset) continue;
    const score = relevance(manifest, site, asset.id, context.routeCategory);
    if (score < policy.relevanceThreshold) continue;
    const creatives = campaign.creatives.filter(creative => approvedDestination(creative.href, asset) !== null);
    if (!creatives.length) continue;
    const boost = campaign.boostExpiresAt && time < Date.parse(campaign.boostExpiresAt)
      ? clamp(campaign.growthBoost, 1, 1.5) : 1;
    const weight = score * clamp(campaign.priority, 0.5, 2) * boost * clamp(campaign.performance, 0.8, 1.25);
    eligible.push({ id: campaign.id, asset, creatives, weight });
  }
  if (!eligible.length) return { kind: 'no-fill', reason: 'no_eligible' };

  eligible.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const total = eligible.reduce((sum, item) => sum + item.weight, 0);
  const noFillWeight = clamp(placement.noFillWeight ?? 1, 0, 2);
  const noFillProbability = noFillWeight / (noFillWeight + total);
  const remaining = 1 - noFillProbability;
  const weights = eligible.map(item => ({
    campaign: item.id, weight: item.weight,
    probability: remaining * ((1 - policy.epsilon) * item.weight / total + policy.epsilon / eligible.length),
  }));
  const seed = [manifest.meta.version, isoWeek(time), placement.id, context.routeKey].join('|');
  const draw = fnv1a32(seed) / hashSpace;
  if (draw < noFillProbability) {
    return { kind: 'no-fill', reason: 'no_fill_draw', weights, noFillProbability };
  }
  let upper = noFillProbability;
  const index = weights.findIndex(item => {
    upper += item.probability;
    return draw < upper;
  });
  const selected = eligible[index < 0 ? eligible.length - 1 : index];
  const creative = selected.creatives[fnv1a32(String(draw) + '|creative') % selected.creatives.length];
  const href = withUtm(creative.href, selected.asset, {
    source: site, campaign: selected.id, placement: placement.id, creative: creative.id,
  });
  if (!href) return { kind: 'no-fill', reason: 'invalid_href' };
  return { kind: 'fill', campaign: selected.id, asset: selected.asset, creative, href, weights, noFillProbability };
}
