# Portfolio Network

Shared tooling for build-time cross-promotion between independently operated websites. The registry defines placements, campaign eligibility, approved destinations and publication controls. Sites consume a validated manifest during their builds.

The project is in development. The registry contains approved creative copy and campaign configuration. Promotion delivery is switched off.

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

## Astro package

Install a reviewed Git revision of this repository alongside Astro 5 or 6.
Import build-time functions from `portfolio-network/core`, the three components
from `portfolio-network/astro`, and the CSS from `portfolio-network/astro/network.css`
once in the consumer's eligible layout. Reuse the loader's resolved result
throughout the build. Pages with private inbox content stay outside that layout
and integration.

```sh
npm run build:package
npm test -- --coverage
npx playwright install chromium
npm run test:astro -- 5
npm run test:astro -- 6
```

The fixture build installs the actual npm tarball into a temporary Astro
project. Each version renders static pages from valid, disabled, invalid,
expired, and unavailable fixture manifests. The browser tests cover light and
dark layouts without connecting to a live manifest.
