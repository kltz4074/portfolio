# Portfolio CMS review and setup

**Release on hold.** All work so far is local. No account setup, network validation of providers, credentials, permissions, pushes or deployments are part of the local review. The external steps below are a checklist for a later authorized release. Do not perform them as part of local testing.

## Local review

The original portfolio directory was an unborn Git checkout with untracked files. The isolated worktree uses the locally cached origin/main at a21492b, with the local contact address, email icon and retro archive carried over. The cached Pages workflow served site/ directly. The root Vite application, older admin, editorial Astro experiment, legacy analytics workflow and their content remain separate. No remote comparison was made. Before release, verify that a21492b belongs to kltz4074/portfolio and reconcile the site, content and workflow with its latest main.

Use the worktree root and Node 24.22.3. The CMS requires no installed npm dependencies. The existing Vite project is still available as the legacy:dev script if already installed.

```powershell
Set-Location C:\Users\kltz4\Documents\portfolio\.cms-dev
git status --short --branch
node --test scripts/*.test.mjs cms/*.test.mjs
node cms/build.mjs
node cms/build.mjs --production
node cms/build.mjs --preview --serve
```

Open [local admin](http://127.0.0.1:4260/admin/), [home](http://127.0.0.1:4260/) or [retro](http://127.0.0.1:4260/retro/). Stop an existing preview with Ctrl+C before restarting. Rebuild after source changes. The server binds to IPv4 loopback and accepts the exact host above. It serves only the local artifact manifest plus a read-only local.json with the public baseline. Publishing, account access, GitHub and analytics calls are disabled. Do not serve the repository root or open production HTML in a browser during offline review.

| Command | Purpose |
| --- | --- |
| node cms/build.mjs --serve | Development build and local server, equivalent to npm run dev |
| node cms/build.mjs --preview --serve | Validate production output, then serve its beacon-free local counterpart, equivalent to npm run preview |
| node cms/build.mjs --production | Generate pages-dist/ with the public beacon, equivalent to npm run build:production |
| node cms/build.mjs | Generate dist/ without tracking, equivalent to npm run build |
| node --test scripts/*.test.mjs cms/*.test.mjs | Run all tests offline, equivalent to npm test |
| tsc -p worker/tsconfig.json | Strict Worker type check using an existing TypeScript compiler, equivalent to npm run typecheck |

The local machine had Node and an existing TypeScript 6.0.3 compiler inside the Angular editor extension. No global tsc, npm, Wrangler or configured lint command was available. The exact local compiler command was

```powershell
node "$env:USERPROFILE\.vscode\extensions\angular.ng-template-22.3.0\node_modules\typescript\lib\tsc.js" -p worker/tsconfig.json
```

Builds create a fresh directory, verify every expected file, check route handling and local references, and replace the output only after validation. Previous output directories are preserved under ignored .cms-build/ to avoid deleting unknown files. Repeated builds consume disk. Review and remove obsolete generated backups when appropriate. Never publish .cms-build/, dist/, CMS sources, test fixtures or the working directory.

## Content and editing

- cms/content.json is the source for English home and About sections, two manually maintained statistics, settings, retro copy, three initial games, six initial projects, media and gallery. cms/baseline.fixture.json is an independent regression fixture. Editing it does not edit the site.
- The public layouts use cms/home.html, cms/retro.html and cms/photography.html. The build generates metadata and the shared retro/projects.js. Older static site/index.html and site/retro/projects.js are retained for the original standalone version. The Pages artifact replaces both. Use the build commands above to see CMS edits.
- The first link retains the primary title/cover action. Featured entries need a screenshot. The original shelf and catalog layout determine what is displayed. Expandable game details show descriptions, release date, genres, tags, contributions, team, jam information, rankings, achievements and links when supplied. Project cover and video handling still depend on layout and available screenshots or poster. Media Library alt text is not consistently propagated into public images. The public homepage has no new counters or detail page.
- Deleting or discarding a staged photo removes its newly orphaned local upload. Shared images and published assets remain protected. Use Media Library to stage images, then choose them in editors or Appearance. Original assets are protected. Unlink and publish before deleting referenced uploads. IndexedDB stores the complete draft and optimized blobs on one browser and device. Web Locks limit concurrent editing. Ctrl+S saves locally. Settings exports JSON including staged files. Treat exports as private. A valid export can be imported for review. It does not back up every existing repository asset.
- Photography is initially disabled, with no navigation link and a noindex placeholder. Enabling it and publishing makes the gallery visible. Hidden items and all published media still exist in a public repository. Never publish private material. Capture date extraction is best effort for JPEG Exif DateTimeOriginal. Supply missing dates and cities manually. File inputs accept JPEG, PNG and WebP up to 40 MB. Canvas re-encodes opaque sRGB WebP at up to 2560 pixels and below 3 MB. Transparency, wide gamut and large originals may change. Keep originals separately. No GPS lookup or original EXIF copying occurs. There are no separate thumbnail derivatives.
- Review shows individual differences, ordering and deletions. Undo is in-memory. Discard all requires confirmation. Publication requires an explicit second action. One request supports up to 20 newly uploaded files and 14 MB including base64. Split larger sets before publication. Content is limited to 650 KB compact and under 950 KB formatted. The server checks single-frame VP8 structure, dimensions and container size. It is not a full image decoder.
- A confirmed commit appears with its link immediately, before browser bookkeeping. Deployment is tracked separately. If the deployment shortcut fails, look up that revision in History. If draft cleanup fails or times out after four seconds, an earlier draft may remain. Compare it with the confirmed commit and never publish it again just to clear local state. Reloading recognizes stored content identical to the current repository. If a response is lost, check History and the latest branch revision before retrying. A revision mismatch blocks publication. Export, reload, compare with the latest content, reconcile changes and review again. Import is whole-document replacement. Never approve unexplained differences. History covers the most recent 30 content commits. Restore checks the current revision, release inventory and historical media before offering to replace the draft. Confirm the counts of restored and removed uploads. Historical uploads reuse Git blob IDs in the same tree and commit and do not count toward the 20 new uploads. Missing or conflicting historical uploads block the restore. Publishing repeats these checks. Existing site assets remain protected. Removed files may be missing from preview until restored. A restore creates a new commit when published.
- Logout starts revocation independently of saving. The default retains drafts. Settings also offers removal at logout and after sign-out. Storage failures can leave previous drafts or lose recent unsaved edits. Clear site data on shared devices. A failed remote logout is reported separately. Retry it or let the 30-minute session expire.

## Preservation checks and known exceptions

The independent oracle in cms/published-a21492b.json contains the original Pages HTML, paths, project records and asset checksums extracted from the local a21492b Git object. Keep it separate from CMS edits and the migration fixture. The tests compare that fixed migration against the original, so future deliberate content edits remain possible. Original CSS is checked before the appended game detail rules. The original Gmail contact was intentionally replaced with contact@kltzqu.com and an envelope icon per the owner. Home and Retro share Settings → Email. Delivery has not been tested. Pages exposes their navigation and social labels independently. The lightweight DOM tests exercise event handlers and video configuration without proving visual parity, codec support, touch behavior or real playback.

The dashboard now uses cms:lastCommit:kltz4074/portfolio:main. The legacy unscoped lastCommit value is ignored and left intact because its repository and branch cannot be verified. Until a scoped publication is recorded the dashboard requests the latest Pages workflow for main. History can check specific revisions.

## Architecture and release controls

GitHub Pages serves the public site and /admin/. The API uses a TypeScript Worker at api.kltzqu.com, an AUTH SQLite-backed Durable Object for login states, session revocation and rate counters, and a private GitHub App for owner identity and short-lived repository access. HTTPS, an exact allowed origin, short-lived host-only HttpOnly cookies, one-use state, PKCE S256, a numeric owner check and session CSRF headers protect API requests. No session signing key is used. Session IDs are opaque, with digests stored server-side. The worker has no logging calls.

Only cms/content.json and generated site/uploads/<uuid>.webp paths can be written by the API. The Worker reads the exact revision's templates and regular file inventory, applies the proposed asset changes in memory and runs the same cms/artifact.mjs preflight as the builder before creating blobs. It creates one tree and one commit, rechecks main and requests a non-forced update. Failed attempts may leave unreachable Git objects. No workflow editing is permitted. Coordinate Worker releases with schema, validation and template changes. An older deployed Worker cannot predict a newer build implementation. Shared checks cannot guarantee provider availability, runner health, quotas or unrelated CI success.

The Pages workflow includes Worker-only changes. It pins Node, requires a runner-provided tsc, runs offline tests, and validates production output before artifact upload. The deployment job requires the build job. A missing compiler fails closed. Confirm the intended runner has a compatible compiler before release. No installation step for TypeScript is configured. This workflow does not deploy the Worker. GitHub branch rules, job results and provider configuration have not been checked live.

Draft frames use sandbox="allow-scripts" with an opaque origin, a fixed loader, escaped JSON, no direct API connections, no form submissions and no top navigation, popups or same-origin editor privileges. Preview links are intercepted. Staged images are represented as data URLs in the frame. This costs additional browser memory for large drafts. The public shell uses a meta CSP. Hosting-level response headers and clickjacking protections require separate review.

### Proposed reproducible CI toolchain, pending approval

The current workflow still depends on a runner-provided compiler. For a follow-up, keep Node 24.22.3 and use TypeScript 6.0.3, the exact versions tested locally. Isolate TypeScript in a tooling-only npm project with an exact devDependency and a reviewed npm lockfile including registry integrity hashes. Pin the package manager version and CI container image by digest, include the tooling manifest and lockfile in workflow path filters, and use a reviewed immutable checkout action revision. In a clean authorized build, run npm ci --ignore-scripts --no-audit --no-fund in the tooling directory and invoke its node_modules/typescript/bin/tsc explicitly from the project root with -p worker/tsconfig.json. Check node --version and the local compiler version before testing. Require a fresh-runner verification of type checks, tests and the Pages artifact before enabling release. No compiler download, installation, lockfile generation or CI execution was performed for this proposal.

## Future setup, only after explicit approval

The following official documentation links are references for the operator. Provider documentation and free-tier entitlements were not fetched or independently verified during offline work.

1. Review the actual latest main, the proposed workflow and [GitHub Pages publishing source](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site). Verify the existing custom domain and GitHub Actions source. Preserve the current DNS-only configuration for the public host. Check branch protection and whether a repository-scoped App may update main. Do not weaken branch protection to make the CMS work.
2. Use the existing private GitHub App installed only on `kltz4074/portfolio`. Its registered callback is exactly `https://api.kltzqu.com/auth/github/callback`. Keep the existing registration and installation. Check that the App has repository Contents read/write, Actions read and required Metadata read. The CMS needs no Workflows, administration, organization or email permissions. Verify [web authorization and PKCE](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app) and [installation tokens](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app).
3. Record the App ID and client ID, the installation ID from the installation settings, and the immutable numeric id for kltz4074 from GitHub's public user API. Verify ownership independently. Generate an App client secret and private key privately only after approval. The Worker needs unencrypted PKCS#8 PEM with real line breaks. If GitHub supplies PKCS#1, use an approved local conversion process outside the checkout. Never put keys, tokens or credentials in chat, Git, workflow files, frontend code or command arguments.
4. Use the Cloudflare account controlling kltzqu.com. Review [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/), [Durable Objects](https://developers.cloudflare.com/durable-objects/) and [custom domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/). Check Free plan support, available limits and any DNS record conflicts for api.kltzqu.com first. Use the existing worker/wrangler.toml with the AUTH binding and v1 SQLite migration. Keep workers.dev and preview URLs off. Use an approved Wrangler installation and Cloudflare login only when authorized. Validate the bundle with wrangler deploy --dry-run from worker/ before any release. Review account, route, storage and secret changes separately.
5. Provision the Worker secrets below using encrypted Worker secret inputs in the dashboard or interactive wrangler secret put NAME from worker/. If provisioning requires a first deployment, provision a route-free nonpublic version first and bind the API domain only after configuration and approval. Do not run the checked-in production route configuration to bootstrap an empty public Worker. Confirm the registered callback, TLS, Durable Object binding and deployment compatibility before allowing traffic.

| Worker secret name | Placeholder or purpose |
| --- | --- |
| APP_ID | <numeric GitHub App ID> |
| CLIENT_ID | <GitHub App client ID> |
| CLIENT_SECRET | <GitHub App client secret> |
| OWNER_ID | <verified numeric owner ID as text> |
| INSTALLATION_ID | <single repository installation ID> |
| PRIVATE_KEY | <PKCS#8 PEM with line breaks> |
| ACCOUNT_TAG | Optional Cloudflare account identifier |
| SITE_TAG | Optional Web Analytics site identifier verified for the dataset |
| ANALYTICS_TOKEN | Optional account-scoped read-only analytics token |

6. Cloudflare Web Analytics is already configured in manual snippet mode per the owner. Keep automatic injection disabled. cms/beacon.mjs includes only the supplied public beacon identifier. No additional tracking plugin is necessary. The production builder adds the exact snippet once to Home, Retro and enabled Photography. No beacon is included in admin, draft previews, local builds or the disabled gallery. Review [Web Analytics](https://developers.cloudflare.com/web-analytics/) and [GraphQL Analytics](https://developers.cloudflare.com/analytics/graphql-api/). Verify the account exposes rumPageloadEventsAdaptiveGroups, site and path filters, dimensions, visits and retention on the Free plan before enabling reporting. If available, use an analytics-read-only token scoped to that account. Leave all three optional settings absent otherwise. The adapter can show unavailable, empty or error states and omit unsupported dimensions. Date ranges and country calculations depend on actual dataset support. Page views are not unique visitors. No average duration or period comparison is claimed.
7. Only after a separate release decision, validate Wrangler authorization for the intended account, release the reviewed Worker bundle and route, and release the matching site changes through the existing reviewed main workflow. Check that the artifact contains only the intended static files and verify the Pages deployment and domain. Verify owner login, rejection of another account, CSRF, CORS, expiry, logout, a controlled test publish, conflict handling, restoration and actual analytics in an authorized environment. Confirm a single beacon request on each active public page and none on admin. Do not authorize production use on the basis of mock tests alone.

## Troubleshooting, recovery and costs

- Login denied — check exact origin, callback, numeric owner, cookie handling, App installation, session expiry and server time. A 429 requires waiting for the rate window. The single-owner rate bucket is shared, so heavy unauthenticated activity can affect login availability.
- Repository unavailable — check App permissions, key format, installation, API limits, repository size and presence of the matching CMS release. Truncated Git trees fail closed. Reported bytes approximate the current Git tree, excluding history. Maintain headroom for Pages and Git history.
- Deployment failed — inspect the specific Pages workflow and rerun the failed job after correcting the cause. The last successful Pages artifact remains in service until another deployment succeeds. Do not republish just to rerun Actions. For a content rollback use History, review and publish a new commit. For source changes use normal reviewed code recovery.
- Suspected compromise — disable API access and revoke affected sessions and provider credentials through their dashboards. Rotate the App private key, client secret or analytics token separately, update encrypted Worker secrets, verify the replacement, then retire any remaining old key. Changing the Durable Object namespace invalidates stored sessions and requires an approved migration. Preserve user drafts via private export when safe.
- Expected incremental infrastructure cost is **$0/month** within the existing GitHub and Cloudflare free allowances. Check [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) and [Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) before rollout. CPU cost for RSA signing, Git trees and large WebP requests, analytics retention, real throughput and mobile memory have not been measured on the providers. Do not enable billing automatically.
