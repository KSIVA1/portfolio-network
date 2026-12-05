import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadNetwork } from '../../src/core/load.js';
import { fixture, now } from './helpers.ts';

const options = { site: 'clientops', url: 'https://example.invalid/v1/manifest.json', now };
const respond = (name: string) => new Response(JSON.stringify(fixture(name)));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('bounded manifest loading', () => {
  it('captures site and UTC build time and exposes no warning on valid data', async () => {
    const fetch = vi.fn().mockResolvedValue(respond('valid'));
    vi.stubGlobal('fetch', fetch);
    await expect(loadNetwork(options)).resolves.toMatchObject({
      status: 'ok', site: 'clientops', buildTime: now.toISOString(), warnings: [],
    });
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[0][1]).toMatchObject({ redirect: 'manual', credentials: 'omit', cache: 'no-store' });
  });

  it('does not fetch when locally disabled or the config cannot be trusted', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await expect(loadNetwork({ ...options, disabled: true })).resolves.toMatchObject({ status: 'disabled' });
    for (const change of [
      { url: 'bad url' }, { url: 'file:///tmp/fixture.json' }, { url: options.url + '?x=1' },
      { url: 'https://example.invalid@example.invalid/' }, { site: 'INVALID' }, { now: new Date(NaN) },
      { timeoutMs: 0 },
    ]) await expect(loadNetwork({ ...options, ...change })).resolves.toMatchObject({ status: 'invalid' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ['future-major', 'invalid'], ['malicious-href', 'invalid'], ['self-promo', 'invalid'],
    ['expired', 'expired'], ['empty', 'ok'], ['site-off', 'ok'], ['global-off', 'ok'],
  ])('classifies %s', async (name, status) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respond(name)));
    await expect(loadNetwork(options)).resolves.toMatchObject({ status });
  });

  it('rejects incompatible packages, future publications and malformed payloads', async () => {
    const newer = fixture();
    newer.meta.minPackage = '1.1.0';
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(newer)))
      .mockResolvedValueOnce(respond('valid'))
      .mockResolvedValueOnce(new Response('{broken'))
      .mockResolvedValueOnce(new Response(null));
    vi.stubGlobal('fetch', fetch);
    await expect(loadNetwork(options)).resolves.toEqual({ status: 'invalid', warnings: ['manifest_contract_invalid'] });
    await expect(loadNetwork({ ...options, now: new Date('2027-01-01T00:00:00Z') })).resolves.toMatchObject({ status: 'invalid' });
    await expect(loadNetwork(options)).resolves.toEqual({ status: 'invalid', warnings: ['manifest_json_invalid'] });
    await expect(loadNetwork(options)).resolves.toEqual({ status: 'invalid', warnings: ['manifest_empty'] });
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it('retries transient 5xx and transport errors, but rejects redirects and skips retrying 4xx', async () => {
    const fetch = vi.fn()
      .mockRejectedValueOnce(new Error('transport detail'))
      .mockResolvedValueOnce(new Response(null, { status: 500 }))
      .mockResolvedValueOnce(new Response(null, { status: 500 }))
      .mockResolvedValueOnce(respond('valid'))
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: 'https://example.invalid/redirect' } }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }));
    vi.stubGlobal('fetch', fetch);
    await expect(loadNetwork(options)).resolves.toEqual({ status: 'unavailable', warnings: ['manifest_http_error'] });
    await expect(loadNetwork(options)).resolves.toMatchObject({ status: 'ok' });
    await expect(loadNetwork(options)).resolves.toMatchObject({ status: 'unavailable' });
    await expect(loadNetwork(options)).resolves.toMatchObject({ status: 'unavailable' });
    expect(fetch).toHaveBeenCalledTimes(6);
  });

  it('retries a connection that drops while reading the body', async () => {
    const failedBody = new ReadableStream({ start: controller => controller.error(new TypeError('stream disconnected')) });
    const fetch = vi.fn().mockResolvedValueOnce(new Response(failedBody)).mockResolvedValueOnce(respond('valid'));
    vi.stubGlobal('fetch', fetch);
    await expect(loadNetwork(options)).resolves.toMatchObject({ status: 'ok' });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('caps both attempts including body consumption and returns one safe warning', async () => {
    vi.useFakeTimers();
    const stalledBody = new ReadableStream();
    const fetch = vi.fn().mockResolvedValueOnce(new Response(stalledBody)).mockImplementation(() => new Promise(() => {}));
    vi.stubGlobal('fetch', fetch);
    const request = loadNetwork({ ...options, timeoutMs: 50_000 });
    await vi.advanceTimersByTimeAsync(7_999);
    expect(fetch).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    await expect(request).resolves.toEqual({ status: 'unavailable', warnings: ['manifest_timeout'] });
    expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
    expect(fetch.mock.calls[1][1].signal.aborted).toBe(true);

    const noRetry = loadNetwork({ ...options, retries: 0, timeoutMs: 15 });
    await vi.advanceTimersByTimeAsync(15);
    await expect(noRetry).resolves.toMatchObject({ status: 'unavailable' });
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('enforces decoded bytes when content length is missing, inconsistent or compressed', async () => {
    const payload = JSON.stringify(fixture()).padEnd(1_048_577, ' ');
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response(payload))
      .mockResolvedValueOnce(new Response('{}', { headers: { 'content-length': '1048577' } }))
      .mockResolvedValueOnce(new Response(payload, { headers: { 'content-length': '42', 'content-encoding': 'gzip' } }))
      .mockResolvedValueOnce(new Response(new Uint8Array([0xff])))
      .mockResolvedValueOnce(new Response(payload.slice(0, -1)));
    vi.stubGlobal('fetch', fetch);
    for (let i = 0; i < 3; i++) {
      await expect(loadNetwork(options)).resolves.toEqual({ status: 'invalid', warnings: ['manifest_too_large'] });
    }
    await expect(loadNetwork(options)).resolves.toMatchObject({ status: 'invalid' });
    await expect(loadNetwork(options)).resolves.toMatchObject({ status: 'ok' });
    expect(fetch).toHaveBeenCalledTimes(5);
  });
});
