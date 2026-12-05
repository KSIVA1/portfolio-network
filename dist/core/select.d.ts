import type { ManifestAsset, ManifestCreative, NetworkResult, PlacementContext } from './types.js';
export type Weight = {
    campaign: string;
    weight: number;
    probability: number;
};
type Fill = {
    kind: 'fill';
    campaign: string;
    asset: ManifestAsset;
    creative: ManifestCreative;
    href: string;
    weights: Weight[];
    noFillProbability: number;
};
type NoFill = {
    kind: 'no-fill';
    reason: 'disabled' | 'unavailable' | 'invalid' | 'expired' | 'global_off' | 'site_off' | 'placement_off' | 'route_ineligible' | 'no_eligible' | 'no_fill_draw' | 'invalid_href';
    weights?: Weight[];
    noFillProbability?: number;
};
export declare function selectCampaign(network: NetworkResult, context: PlacementContext): Fill | NoFill;
export {};
