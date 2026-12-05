import { describe, expect, it } from 'vitest';
import { approvedDestination, withUtm } from '../../src/core/utm.js';
import { fixture } from './helpers.ts';

const asset = fixture().assets.find(entry => entry.id === 'commerceprofitlab')!;
const path = 'https://commerceprofitlab.com/platforms/etsy-fee-calculator/';
const attribution = { source: 'clientops', campaign: 'cpl-seller-fees', placement: 'clientops.tool.after-related', creative: 'cr-cpl-etsy-a1' };

describe('tracked destinations', () => {
  it('generates only the ordered four allowed parameters', () => {
    expect(withUtm(path, asset, attribution)).toBe(path + '?utm_source=clientops&utm_medium=network&utm_campaign=cpl-seller-fees&utm_content=tool-after-related.cr-cpl-etsy-a1');
    for (const directory of ['footer', 'about'] as const) {
      expect(withUtm(asset.origin + '/', asset, { source: 'clientops', directory })).toBe(
        asset.origin + '/?utm_source=clientops&utm_medium=network&utm_campaign=directory&utm_content=' + directory,
      );
    }
  });

  it.each([
    '//example.invalid/', 'https://example.invalid/', 'http://commerceprofitlab.com/',
    'https://commerceprofitlab.com/not-approved/', path + '?', path + '?other=value', path + '#',
    'https://example.invalid@commerceprofitlab.com/', 'https://commerceprofitlab.com:443/',
  ])('rejects a destination outside the exact canonical allowlist: %s', href => {
    expect(approvedDestination(href, asset)).toBeNull();
    expect(withUtm(href, asset, attribution)).toBeNull();
  });

  it.each([
    { source: 'BAD' }, { campaign: 'unexpected' }, { campaign: 'a-' + 'b'.repeat(39) },
    { creative: 'other' }, { creative: 'cr-' + 'a'.repeat(37) + '-a1' },
    { placement: 'invalid' }, { placement: 'other.tool.end' }, { placement: 'clientops.' + 'a'.repeat(70) + '.slot' },
  ])('rejects invalid attribution metadata: %j', changes => {
    expect(withUtm(path, asset, { ...attribution, ...changes })).toBeNull();
  });

  it('rejects an invalid directory content value', () => {
    expect(withUtm(path, asset, { source: 'clientops', directory: 'other' as 'about' })).toBeNull();
  });
});
