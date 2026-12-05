import type { ManifestV1 } from './types.js';
export declare function isManifest(value: unknown): value is ManifestV1;
export declare function compatiblePackage(minimum: string): boolean;
