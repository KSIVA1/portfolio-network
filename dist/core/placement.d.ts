import type { ManifestPlacement, NetworkResult, PlacementContext } from './types.js';
export declare function matchesRoute(patterns: readonly string[], route: string): boolean;
export declare function findPlacement(network: NetworkResult, context: PlacementContext, format: ManifestPlacement['format']): ManifestPlacement | undefined;
