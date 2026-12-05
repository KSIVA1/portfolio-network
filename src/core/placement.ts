import type { ManifestPlacement, NetworkResult, PlacementContext } from './types.js';
import { isCanonicalPath } from './utm.js';

export function matchesRoute(patterns: readonly string[], route: string): boolean {
  const separator = route.indexOf(':');
  return patterns.includes(route) || (separator >= 0 && patterns.includes(route.slice(0, separator) + ':*'));
}

export function findPlacement(
  network: NetworkResult, context: PlacementContext, format: ManifestPlacement['format'],
): ManifestPlacement | undefined {
  if (network.status !== 'ok' || !network.manifest.network.enabled ||
      !Object.hasOwn(network.manifest.publishers, network.site) ||
      !network.manifest.publishers[network.site].enabled || !isCanonicalPath(context.routeKey)) return;
  const placement = network.manifest.placements.find(item =>
    item.id === context.placementId && item.site === network.site && item.format === format && item.enabled,
  );
  if (placement && matchesRoute(placement.routeCategories, context.routeCategory)) return placement;
}
