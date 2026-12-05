import type { LoadNetworkOptions, NetworkResult, NetworkStatus } from './types.js';
import { assetIdPattern } from './utm.js';
import { compatiblePackage, isManifest } from './validate.js';

const maxBytes = 1_048_576;
const maxAttemptMs = 4_000;

function failure(status: NetworkStatus, warning?: string): NetworkResult {
  return { status, warnings: warning ? [warning] : [] };
}

type Attempt =
  | { kind: 'data'; text: string }
  | { kind: 'invalid'; code: string }
  | { kind: 'unavailable'; code: string; retry: boolean };

async function readBody(response: Response): Promise<Attempt> {
  const contentLength = Number(response.headers.get('content-length'));
  if (!response.headers.has('content-encoding') && contentLength > maxBytes) {
    void response.body?.cancel().catch(() => {});
    return { kind: 'invalid', code: 'manifest_too_large' };
  }
  const reader = response.body?.getReader();
  if (!reader) return { kind: 'invalid', code: 'manifest_empty' };
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let text = '';
  try {
    while (true) {
      const chunk = await reader.read();
      size += chunk.value?.byteLength ?? 0;
      if (size > maxBytes) return { kind: 'invalid', code: 'manifest_too_large' };
      try {
        text += decoder.decode(chunk.value, { stream: !chunk.done });
      } catch {
        return { kind: 'invalid', code: 'manifest_body_invalid' };
      }
      if (chunk.done) return { kind: 'data', text };
    }
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

async function fetchManifest(url: URL, signal: AbortSignal): Promise<Attempt> {
  try {
    const response = await fetch(url, { redirect: 'manual', cache: 'no-store', credentials: 'omit', signal });
    if (response.redirected || !response.ok) {
      void response.body?.cancel().catch(() => {});
      return { kind: 'unavailable', code: 'manifest_http_error', retry: !response.redirected && response.status >= 500 };
    }
    return await readBody(response);
  } catch {
    return { kind: 'unavailable', code: 'manifest_transport_error', retry: true };
  }
}

async function attempt(url: URL, milliseconds: number): Promise<Attempt> {
  const controller = new AbortController();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<Attempt>(resolve => {
    timeout = setTimeout(() => {
      resolve({ kind: 'unavailable', code: 'manifest_timeout', retry: true });
      controller.abort();
    }, milliseconds);
  });
  try {
    return await Promise.race([fetchManifest(url, controller.signal), deadline]);
  } finally {
    clearTimeout(timeout);
  }
}

export async function loadNetwork(options: LoadNetworkOptions): Promise<NetworkResult> {
  try {
    if (options.disabled) return failure('disabled');
    const url = new URL(options.url);
    const now = options.now.getTime();
    const timeout = options.timeoutMs ?? maxAttemptMs;
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
        !assetIdPattern.test(options.site) || !Number.isFinite(now) || !Number.isFinite(timeout) || timeout <= 0) {
      return failure('invalid', 'manifest_config_invalid');
    }
    const limit = Math.min(timeout, maxAttemptMs);
    let result = await attempt(url, limit);
    if (result.kind === 'unavailable' && result.retry && options.retries !== 0) {
      result = await attempt(url, limit);
    }
    if (result.kind !== 'data') return failure(result.kind, result.code);
    let data: unknown;
    try {
      data = JSON.parse(result.text);
    } catch {
      return failure('invalid', 'manifest_json_invalid');
    }
    if (!isManifest(data) || !compatiblePackage(data.meta.minPackage) || Date.parse(data.meta.publishedAt) > now) {
      return failure('invalid', 'manifest_contract_invalid');
    }
    if (now >= Date.parse(data.meta.expiresAt)) return failure('expired', 'manifest_expired');
    return { status: 'ok', manifest: data, site: options.site, buildTime: new Date(now).toISOString(), warnings: [] };
  } catch {
    return failure('invalid', 'manifest_config_invalid');
  }
}
