# Portfolio Network

Shared tooling for build-time cross-promotion between independently operated websites. The registry defines placements, campaign eligibility, approved destinations and publication controls. Sites consume a validated manifest during their builds.

The project is in development. The current phase establishes the registry, schemas and CI. The seed registry contains draft campaigns and has promotion delivery switched off.

MIT licensed.

## Development

Use Node.js 22.18 or later on the 22.x line, or Node.js 24 or later.

```sh
npm ci --ignore-scripts
npm run typecheck
npm run validate
npm test
npm run build:manifest
```

The manifest build writes `public/v1/manifest.json` and a versioned sibling using the current Git commit and its UTC timestamp. Commit source changes before building a release artifact. See the [implementation notes](docs/design.md).
