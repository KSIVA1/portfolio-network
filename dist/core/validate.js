import validate from '#manifest-validator';
const dayMs = 86_400_000;
function unique(items) {
    return new Set(items).size === items.length;
}
export function isManifest(value) {
    if (!validate(value))
        return false;
    const manifest = value;
    const { meta, assets, placements, publishers, relevance, campaigns } = manifest;
    const published = Date.parse(meta.publishedAt);
    const expires = Date.parse(meta.expiresAt);
    if (published >= expires || expires - published > 90 * dayMs ||
        !meta.commit.startsWith(meta.version.split('-').at(-1)))
        return false;
    if (!unique(assets.map(asset => asset.id)) || !unique(assets.map(asset => asset.origin)) ||
        !unique(placements.map(placement => placement.id)) || !unique(campaigns.map(campaign => campaign.id)) ||
        !unique(campaigns.flatMap(campaign => campaign.creatives.map(creative => creative.id))))
        return false;
    const assetIds = new Set(assets.map(asset => asset.id));
    const byPlacement = new Map(placements.map(placement => [placement.id, placement]));
    if (Object.keys(publishers).some(id => !assetIds.has(id)) ||
        placements.some(placement => !placement.id.startsWith(placement.site + '.') ||
            !Object.hasOwn(publishers, placement.site)))
        return false;
    const relevanceKeys = new Set();
    for (const rule of relevance) {
        if (!assetIds.has(rule.source) || !assetIds.has(rule.destination) || rule.source === rule.destination)
            return false;
        for (const category of rule.routeCategories) {
            const key = [rule.source, rule.destination, category].join('|');
            if (relevanceKeys.has(key))
                return false;
            relevanceKeys.add(key);
        }
    }
    for (const campaign of campaigns) {
        if (!assetIds.has(campaign.destination) || campaign.publishers.includes(campaign.destination) ||
            Date.parse(campaign.startsAt) >= Date.parse(campaign.endsAt) ||
            (campaign.boostExpiresAt && Date.parse(campaign.boostExpiresAt) > published + 90 * dayMs))
            return false;
        const sites = new Set();
        for (const id of campaign.placements) {
            const placement = byPlacement.get(id);
            if (placement?.format !== 'card')
                return false;
            sites.add(placement.site);
        }
        if (sites.size !== campaign.publishers.length || !campaign.publishers.every(site => sites.has(site)))
            return false;
    }
    return true;
}
export function compatiblePackage(minimum) {
    const [major, minor, patch] = minimum.split('.').map(Number);
    return major < 1 || (major === 1 && minor === 0 && patch === 0);
}
