export type AssetId = string;
export type PlacementId = string;
export type RouteCategory = string;
export interface ManifestAsset {
    id: AssetId;
    brand: string;
    origin: string;
    descriptor: string;
    monogram?: {
        text: string;
        bg: string;
        fg: string;
    };
    approvedLandingPaths: string[];
    directory: boolean;
    status: 'onboarding' | 'active' | 'paused' | 'retired';
}
export interface ManifestPlacement {
    id: PlacementId;
    site: AssetId;
    format: 'card' | 'footer' | 'projects';
    routeCategories: string[];
    enabled: boolean;
    noFillWeight?: number;
}
export interface ManifestCreative {
    id: string;
    headline: string;
    description: string;
    cta: string;
    href: string;
}
export interface ManifestCampaign {
    id: string;
    destination: AssetId;
    status: 'active';
    publishers: AssetId[];
    placements: PlacementId[];
    priority: number;
    growthBoost: number;
    boostExpiresAt: string | null;
    performance: number;
    startsAt: string;
    endsAt: string;
    excludeRouteCategories: string[];
    creatives: ManifestCreative[];
}
export interface ManifestV1 {
    meta: {
        schemaVersion: 1;
        version: string;
        commit: string;
        publishedAt: string;
        expiresAt: string;
        minPackage: string;
        generator: 'portfolio-network/scripts/build-manifest.ts';
    };
    network: {
        enabled: boolean;
        label: string;
        footerHeading: string;
        ownershipLine: string;
        policy: {
            epsilon: number;
            relevanceThreshold: number;
            expiryLookaheadDays: number;
        };
    };
    publishers: Record<AssetId, {
        enabled: boolean;
    }>;
    assets: ManifestAsset[];
    placements: ManifestPlacement[];
    relevance: {
        source: AssetId;
        destination: AssetId;
        routeCategories: string[];
        r: number;
    }[];
    campaigns: ManifestCampaign[];
}
export type NetworkStatus = 'disabled' | 'unavailable' | 'invalid' | 'expired';
export type LoadedNetwork = {
    status: 'ok';
    manifest: ManifestV1;
    site: AssetId;
    buildTime: string;
    warnings: readonly string[];
};
export type NetworkResult = LoadedNetwork | {
    status: NetworkStatus;
    warnings: readonly string[];
};
export interface LoadNetworkOptions {
    site: AssetId;
    url: string;
    now: Date;
    disabled?: boolean;
    timeoutMs?: number;
    retries?: 0 | 1;
}
export interface PlacementContext {
    placementId: PlacementId;
    routeCategory: RouteCategory;
    routeKey: string;
}
