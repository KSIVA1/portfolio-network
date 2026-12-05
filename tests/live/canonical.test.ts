import assert from 'node:assert/strict';
import { test } from 'node:test';

const destinations = [
  'https://clientops.dev/',
  'https://clientops.dev/tools/base64/',
  'https://supplycalc.com/',
  'https://supplycalc.com/concrete-calculator/',
  'https://commerceprofitlab.com/',
  'https://commerceprofitlab.com/platforms/etsy-fee-calculator/',
  'https://inboxfornow.com/',
  'https://inboxfornow.com/guides/testing-signup-emails/',
];

for (const expected of destinations) {
  test(`UTMs preserve the canonical for ${expected}`, async () => {
    const tagged = new URL(expected);
    tagged.search = new URLSearchParams({
      utm_source: 'qa', utm_medium: 'referral', utm_campaign: 'canonical-check', utm_content: 'health',
    }).toString();
    const response = await fetch(tagged, { redirect: 'manual', signal: AbortSignal.timeout(8_000) });
    assert.equal(response.status, 200);
    const canonicals = [...(await response.text()).matchAll(/<link\b[^>]*>/gi)]
      .map(([tag]) => tag)
      .filter(tag => /\brel=["']canonical["']/i.test(tag))
      .map(tag => tag.match(/\bhref=["']([^"']+)["']/i)?.[1]);
    assert.deepEqual(canonicals, [expected]);
  });
}
