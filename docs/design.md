# Build-time portfolio network

The registry is edited in YAML. The compiler validates file structure against the
[v1 schemas](../schema/), checks cross-file references and resolves approved
destinations. Its output is static JSON. Registry-only fields such as approval
metadata and audience tags stay out of the resolved artifact.

| Registry file | Purpose |
|---|---|
| `network.yaml` | Global switch, display labels and selection policy |
| `assets.yaml` | Public site origins, brands and approved landing paths |
| `placements.yaml` | Publisher switches and each placement's site and route categories |
| `relevance.yaml` | Source/destination applicability by coarse route category |
| `campaigns.yaml` | Campaign lifecycle, allowed placements and effective dates |
| `creatives.yaml` | Reviewed text, CTA and relative destination paths |

The seed registry uses example draft copy and placeholder dates. Promotion
delivery is disabled. The compiler emits active campaigns with approved
creatives and exact HTTPS links derived from their destination allowlists.
Schema versions also apply to the fixtures and click event definitions. Fixtures
contain synthetic test data. Loader and selector behaviors described below
belong to the later integration phase.

## Integration design

Sites will fetch one manifest at build time and render eligible placements as
static HTML. Global, publisher and placement switches control rendering.
Campaign state, date window and relevance control cards. The loader will
suppress promotions on fetch or validation failure while allowing the site
build to complete. An already deployed page changes on its site's next build.

The three planned placements are a text card after the visitor's task, a
footer directory and a list of related projects on the About page. Templates
choose eligible public route categories. Inbox and message-bearing surfaces
stay outside the integration.

## Repository and CI

The public repository contains schemas, fixture data, registry configuration,
shared build tools and implementation notes. Keep private operational evidence
and credentials outside its Git history. Run validation on pull requests with
read-only permissions. Deployment workflows belong on reviewed changes to
`main`. Use reviewed commit SHAs for site dependencies.

The manifest file current at `public/v1/manifest.json` matches its immutable
versioned sibling. Reusing an existing version with different contents fails
the build. The default checkout currently generates files locally or in CI.
