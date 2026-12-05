import type { ManifestAsset, NetworkResult, PlacementContext } from './types.js';
type DirectoryLink = {
    asset: ManifestAsset;
    href: string;
};
export declare function directoryLinks(network: NetworkResult, context: PlacementContext, format: 'footer' | 'projects'): DirectoryLink[];
export {};
