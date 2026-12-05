import type { ManifestAsset, PlacementId } from './types.js';
export declare const assetIdPattern: RegExp;
export declare const placementIdPattern: RegExp;
export declare function isCanonicalPath(path: string): boolean;
export declare function approvedDestination(href: string, asset: ManifestAsset): URL | null;
export type Attribution = {
    source: string;
    campaign: string;
    placement: PlacementId;
    creative: string;
} | {
    source: string;
    directory: 'footer' | 'about';
};
export declare function withUtm(href: string, asset: ManifestAsset, attribution: Attribution): string | null;
