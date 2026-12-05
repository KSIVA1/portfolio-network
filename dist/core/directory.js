import { findPlacement } from './placement.js';
import { withUtm } from './utm.js';
export function directoryLinks(network, context, format) {
    if (network.status !== 'ok' || !findPlacement(network, context, format))
        return [];
    const directory = format === 'footer' ? 'footer' : 'about';
    return network.manifest.assets
        .filter(asset => asset.id !== network.site && asset.directory && asset.status === 'active')
        .flatMap(asset => {
        const href = withUtm(asset.origin + '/', asset, { source: network.site, directory });
        return href ? [{ asset, href }] : [];
    })
        .sort((a, b) => {
        const left = a.asset.brand.toLowerCase();
        const right = b.asset.brand.toLowerCase();
        if (left !== right)
            return left < right ? -1 : 1;
        return a.asset.id < b.asset.id ? -1 : 1;
    });
}
