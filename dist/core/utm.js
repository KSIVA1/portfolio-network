export const assetIdPattern = /^[a-z][a-z0-9]{2,23}$/;
const campaignIdPattern = /^[a-z0-9]+(?:-[a-z0-9]+){1,5}$/;
const creativeIdPattern = /^cr-[a-z0-9-]+-[a-z][0-9]+$/;
export const placementIdPattern = /^[a-z][a-z0-9]{2,23}\.[a-z0-9]+(?:-[a-z0-9]+)*\.[a-z0-9]+(?:-[a-z0-9]+)*$/;
const canonicalPathPattern = /^\/(?:[a-z0-9_-]+(?:\/[a-z0-9_-]+)*\/?)?$/;
export function isCanonicalPath(path) {
    return path.length <= 256 && canonicalPathPattern.test(path);
}
export function approvedDestination(href, asset) {
    try {
        const url = new URL(href);
        if (url.protocol !== 'https:' || url.origin !== asset.origin || url.href !== href ||
            !isCanonicalPath(url.pathname) || !asset.approvedLandingPaths.includes(url.pathname) ||
            href !== asset.origin + url.pathname)
            return null;
        return url;
    }
    catch {
        return null;
    }
}
export function withUtm(href, asset, attribution) {
    if (!assetIdPattern.test(attribution.source))
        return null;
    const url = approvedDestination(href, asset);
    if (!url)
        return null;
    let campaign;
    let content;
    if ('directory' in attribution) {
        if (attribution.directory !== 'footer' && attribution.directory !== 'about')
            return null;
        campaign = 'directory';
        content = attribution.directory;
    }
    else {
        const { campaign: id, creative, placement, source } = attribution;
        if (id.length > 40 || !campaignIdPattern.test(id) || creative.length > 40 ||
            !creativeIdPattern.test(creative) || placement.length > 80 ||
            !placementIdPattern.test(placement) || !placement.startsWith(source + '.'))
            return null;
        const [, template, slot] = placement.split('.');
        campaign = id;
        content = template + '-' + slot + '.' + creative;
    }
    url.search = new URLSearchParams({
        utm_source: attribution.source, utm_medium: 'network', utm_campaign: campaign, utm_content: content,
    }).toString();
    return url.href;
}
