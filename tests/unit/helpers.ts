import { readFileSync } from 'node:fs';
import type { LoadedNetwork, ManifestV1, PlacementContext } from '../../src/core/types.js';

export const now = new Date('2027-01-11T00:00:00Z');
export const context: PlacementContext = {
  placementId: 'clientops.tool.after-related', routeCategory: 'tool:json', routeKey: '/tools/json-formatter/',
};
export function fixture(name = 'valid'): ManifestV1 {
  return JSON.parse(readFileSync(new URL('../../fixtures/' + name + '.json', import.meta.url), 'utf8'));
}
export function network(name = 'valid', site = 'clientops'): LoadedNetwork {
  return { status: 'ok', manifest: fixture(name), site, buildTime: now.toISOString(), warnings: [] };
}
