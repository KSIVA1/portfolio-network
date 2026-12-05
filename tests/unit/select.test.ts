import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { fnv1a32, isoWeek } from '../../src/core/hash.js';
import { selectCampaign } from '../../src/core/select.js';
import { context, network } from './helpers.ts';

const testKey = fc.uuid().map(id => '/tools/' + id + '/');
const supplyContext = { placementId: 'supplycalc.calculator.page-end', routeCategory: 'calculator:concrete', routeKey: '/concrete-calculator/' };

function expectedNoFill(name: string, reason: string) {
  expect(selectCampaign(network(name), context)).toMatchObject({ kind: 'no-fill', reason });
}

describe('selector eligibility', () => {
  it('respects the network, publisher, placement and campaign switches', () => {
    expect(selectCampaign({ status: 'unavailable', warnings: [] }, context)).toEqual({ kind: 'no-fill', reason: 'unavailable' });
    expectedNoFill('global-off', 'global_off');
    expectedNoFill('site-off', 'site_off');
    expectedNoFill('placement-off', 'placement_off');
    const paused = network();
    Object.assign(paused.manifest.campaigns[0], { status: 'paused' });
    expect(selectCampaign(paused, context)).toMatchObject({ reason: 'no_eligible' });
  });

  it('checks context, actual publisher, timing, route exclusions and relevance', () => {
    const valid = network();
    expect(selectCampaign(valid, { ...context, placementId: 'unknown' })).toMatchObject({ reason: 'placement_off' });
    expect(selectCampaign(valid, { ...context, routeCategory: 'guide' })).toMatchObject({ reason: 'route_ineligible' });
    expect(selectCampaign(valid, { ...context, routeKey: '/private/?value=1' })).toMatchObject({ reason: 'route_ineligible' });
    expect(selectCampaign(network('valid', 'supplycalc'), supplyContext)).toMatchObject({ reason: 'no_eligible' });
    expectedNoFill('unrelated', 'no_eligible');
    expectedNoFill('ending-soon', 'no_eligible');
    expect(selectCampaign({ ...valid, buildTime: '2027-01-10T23:59:59.999Z' }, context)).toMatchObject({ reason: 'no_eligible' });
    expect(selectCampaign(valid, { ...context, routeCategory: 'tool:hash' })).toMatchObject({ reason: 'no_eligible' });
    valid.manifest.campaigns[0].publishers = ['supplycalc'];
    expect(selectCampaign(valid, context)).toMatchObject({ reason: 'no_eligible' });
    valid.manifest.campaigns[0].publishers = ['clientops'];
    valid.manifest.assets.find(asset => asset.id === 'commerceprofitlab')!.status = 'paused';
    expect(selectCampaign(valid, context)).toMatchObject({ reason: 'no_eligible' });
  });

  it('drops self-promotion, unsafe creatives and reciprocal landings', () => {
    expectedNoFill('self-promo', 'no_eligible');
    expectedNoFill('malicious-href', 'no_eligible');
    const unsafe = network();
    unsafe.manifest.campaigns[0].creatives[0].href = 'https://example.invalid/';
    expect(selectCampaign(unsafe, context)).toMatchObject({ reason: 'no_eligible' });
    const reciprocal = network('reciprocal', 'inboxfornow');
    const guide = { placementId: 'inboxfornow.guide.end', routeCategory: 'guide:developer', routeKey: '/guides/testing-signup-emails/' };
    expect(selectCampaign(reciprocal, guide)).toMatchObject({ reason: 'no_eligible' });
    expect(selectCampaign(reciprocal, { ...guide, routeKey: '/guides/email-not-arriving/' })).toMatchObject({
      kind: 'fill', campaign: 'clientops-dev-tools',
    });
  });

  it('uses exact relevance before a wildcard, clamps malformed in-memory weights, and expires a boost', () => {
    const valid = network();
    valid.manifest.relevance.unshift({ source: 'clientops', destination: 'commerceprofitlab', routeCategories: ['tool:*'], r: 3 });
    const campaign = valid.manifest.campaigns[0];
    campaign.priority = 99;
    campaign.performance = 99;
    campaign.growthBoost = 99;
    campaign.boostExpiresAt = '2027-02-01T00:00:00Z';
    expect(selectCampaign(valid, context)).toMatchObject({ weights: [{ weight: 3.75, probability: 1 }] });
    expect(selectCampaign({ ...valid, buildTime: campaign.boostExpiresAt }, context)).toMatchObject({
      weights: [{ weight: 2.5, probability: 1 }],
    });
    campaign.priority = 0;
    campaign.performance = 0;
    expect(selectCampaign({ ...valid, buildTime: campaign.boostExpiresAt }, context)).toMatchObject({
      weights: [{ weight: 0.4, probability: 1 }],
    });
  });

  it('never fills when there are no eligible campaigns across seeded contexts', () => {
    fc.assert(fc.property(testKey, fc.constantFrom('self-promo', 'ending-soon', 'unrelated', 'global-off'), (routeKey, name) => {
      expect(selectCampaign(network(name), { ...context, routeKey }).kind).toBe('no-fill');
    }), { seed: 771, numRuns: 1_000 });
  });
});

describe('deterministic allocation', () => {
  it('matches FNV vectors and ISO-week rollover', () => {
    expect(fnv1a32('')).toBe(0x811c9dc5);
    expect(fnv1a32('hello')).toBe(0x4f9f2cab);
    expect(fnv1a32('🧪')).toBe(0x5817516d);
    expect(isoWeek(Date.parse('2021-01-01T23:59:59Z'))).toBe('2020-W53');
    expect(isoWeek(Date.parse('2021-01-04T00:00:00Z'))).toBe('2021-W01');
  });

  it('is deterministic, independent of campaign ordering, with normalized bounded weights', () => {
    const cold = network('cold-start', 'supplycalc');
    const shuffled = network('cold-start', 'supplycalc');
    shuffled.manifest.campaigns.reverse();
    fc.assert(fc.property(testKey, routeKey => {
      const route = { ...supplyContext, routeKey };
      const result = selectCampaign(cold, route);
      expect(result).toEqual(selectCampaign(cold, route));
      expect(result).toEqual(selectCampaign(shuffled, route));
      const weights = result.weights!;
      expect(weights.every(row => row.weight >= 0.4 && row.weight <= 11.25)).toBe(true);
      expect(weights.reduce((sum, row) => sum + row.probability, result.noFillProbability!)).toBeCloseTo(1, 9);
    }), { seed: 311, numRuns: 1_000 });
  });

  function sampleKeys(count: number, seed: number): string[] {
    return fc.sample(testKey, { seed, numRuns: count });
  }

  it('matches planned long-run shares for launch and cold-start campaigns', () => {
    const launch = network('reciprocal');
    launch.manifest.placements[0].noFillWeight = 0.5;
    const keys = sampleKeys(100_000, 902);
    for (const [input, template] of [
      [launch, context], [network('cold-start', 'supplycalc'), supplyContext],
    ] as const) {
      const counts = new Map<string, number>();
      for (const routeKey of keys) {
        const choice = selectCampaign(input, { ...template, routeKey });
        const id = choice.kind === 'fill' ? choice.campaign : 'none';
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }
      const example = selectCampaign(input, template);
      for (const value of example.weights!) {
        expect(Math.abs((counts.get(value.campaign) ?? 0) / keys.length - value.probability)).toBeLessThan(0.015);
      }
      expect(Math.abs((counts.get('none') ?? 0) / keys.length - example.noFillProbability!)).toBeLessThan(0.015);
    }
  });

  it('spreads hashes and creatives across seeded route keys', () => {
    const valid = network();
    const creatives = valid.manifest.campaigns[0].creatives;
    creatives.push({ ...creatives[0], id: 'cr-cpl-etsy-b1' }, { ...creatives[0], id: 'cr-cpl-etsy-c1' });
    const buckets = new Array<number>(10).fill(0);
    const counts = new Map<string, number>();
    for (const routeKey of sampleKeys(10_000, 461)) {
      const hash = fnv1a32('2027-01-11.1-3f9c2ab|2027-W02|clientops.tool.after-related|' + routeKey);
      buckets[Math.floor(hash / 0x1_0000_0000 * 10)]++;
      const result = selectCampaign(valid, { ...context, routeKey });
      if (result.kind === 'fill') counts.set(result.creative.id, (counts.get(result.creative.id) ?? 0) + 1);
    }
    const chiSquare = buckets.reduce((sum, count) => sum + (count - 1000) ** 2 / 1000, 0);
    expect(chiSquare).toBeLessThan(21.666); // 9 degrees of freedom, p > .01.
    for (const creative of creatives) {
      expect(Math.abs((counts.get(creative.id) ?? 0) / 10_000 - 1 / 3)).toBeLessThan(0.05);
    }
  });
});
