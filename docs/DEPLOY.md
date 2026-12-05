# Deploying Optfall

Both Cloudflare Workers in this repository are built and deployed by
**Cloudflare Workers Builds**, Cloudflare's Git-connected CI. Nothing in GitHub
Actions deploys any more.

| Worker | Host | Wrangler file | Previews |
|---|---|---|---|
| `optfall` | optfall.com | `apps/site/wrangler.jsonc` | one per branch |
| `optfall-images` | images.optfall.com | `apps/images/wrangler.jsonc` | none, on purpose |

The repository holds every decision it can: the build steps are
`scripts/workers-build.sh`, the preview/production split is `isPreviewBuild`
in `apps/site/ssg/hostConfig.ts` (with a test), and the Bun version is
`packageManager` in the root `package.json` (held equal to `.bun-version` by
`check:bun-version`). What follows is the part that only exists in the
Cloudflare dashboard. **If you change a value here, change it there, and the
other way round.**

## What moved, and what did not

Until 2026-12 `.github/workflows/deploy-cloudflare.yml` built the site in
Actions, ran `wrangler deploy` for both Workers on a merge to `main`, and ran
`wrangler versions upload --preview-alias pr-<n>` on each pull request.
Workers Builds now does all of that.

- **PR previews** are now [Worker Previews](https://developers.cloudflare.com/workers/previews/):
  one stable URL per branch, `<branch>-optfall.<subdomain>.workers.dev`, posted
  to the pull request as a comment by Cloudflare's GitHub app. They are
  noindexed twice: the build merges `noindex` into `_headers`, and Cloudflare
  adds `X-Robots-Tag: noindex` to `workers.dev` Preview URLs itself.
- **Card faces** are not a deploy and did not move. Copying new faces into R2
  needs S3 keys that do not belong in a Cloudflare build, so that job stayed in
  Actions as `.github/workflows/ingest-faces.yml`, still triggered by merges
  that touch `data/**`. The daily spoilers job reaches it exactly as before.
- **The gate** is unchanged. `ci.yml` and `CI Success` still decide what can
  merge. Workers Builds deploys whatever lands on `main`, which is what the old
  workflow did too: it never depended on the gate either.

## Dashboard settings

Both Workers already exist on the account, so each is connected rather than
created: **Workers & Pages → the Worker → Settings → Builds → Connect**, pick
GitHub, then `alxjrvs/optfall`.

Cloudflare requires the Worker name in the dashboard to equal `name` in the
Wrangler file it finds in the root directory. They do today (`optfall`,
`optfall-images`); keep them equal.

### `optfall` (optfall.com)

| Setting | Value |
|---|---|
| Production branch | `main` — must equal `PRODUCTION_BRANCH` in `apps/site/ssg/hostConfig.ts` |
| Root directory | `apps/site` |
| Build command | `bash ../../scripts/workers-build.sh site` |
| Deploy command | `bunx wrangler deploy` |
| Preview builds | **on** |
| Preview command | `bunx wrangler preview` |
| Build variable | `SKIP_DEPENDENCY_INSTALL` = `1` |
| Build watch paths, include | `apps/site/*`, `packages/*`, `data/*`, `bun.lock`, `package.json`, `.bun-version`, `scripts/workers-build.sh` |
| Build watch paths, exclude | *(empty)* |
| API token | let Cloudflare create one |

If the Worker shows a **Set up Worker Previews** banner under Settings →
Builds, take it: it is Cloudflare's one-time switch from the older
version-upload previews, and it cannot be undone. The `previews` block it asks
for is already in `apps/site/wrangler.jsonc`, empty, because this Worker has
no bindings, variables or secrets for a Preview to isolate.

### `optfall-images` (images.optfall.com)

| Setting | Value |
|---|---|
| Production branch | `main` |
| Root directory | `apps/images` |
| Build command | `bash ../../scripts/workers-build.sh images` |
| Deploy command | `bunx wrangler deploy` |
| Preview builds | **off** — a preview would be another public host serving licensed card art; `preview_urls` is also `false` in its Wrangler file |
| Build variable | `SKIP_DEPENDENCY_INSTALL` = `1` |
| Build watch paths, include | `apps/images/*`, `apps/site/ssg/assets.ts`, `packages/*`, `bun.lock`, `package.json`, `.bun-version`, `scripts/workers-build.sh` |
| Build watch paths, exclude | *(empty)* |
| API token | let Cloudflare create one |

`apps/site/ssg/assets.ts` is in its watch list because `apps/images/src`
imports `THEME_COLOUR` from it, and that file imports `optfall-theme` and
`optfall-components`.

### Why each value is what it is

- **Root directory is the app, not the repository.** It is where Workers
  Builds looks for the Wrangler file and checks the Worker name.
- **`SKIP_DEPENDENCY_INSTALL=1`, and the build command installs instead.** This
  is a Bun workspace with one lockfile at the top and `workspace:*` and
  `catalog:` dependencies. `workers-build.sh` runs
  `bun install --frozen-lockfile` from the repository root, as CI does, rather
  than leaving Workers Builds to guess from inside `apps/site`.
- **`bunx wrangler`, not `npx wrangler`.** `bunx` resolves the `wrangler`
  pinned in the root `package.json` from the workspace install. If `npx` found
  no local copy it would fetch the latest from npm at deploy time, in a step
  holding a token that can deploy to the live zone.
- **One build command for production and previews.** Workers Builds tells them
  apart by injecting `WORKERS_CI_BRANCH`; `isPreviewBuild` reads it. Anything
  short of a non-production branch builds production, because a production
  build misread as a preview would noindex optfall.com.
- **Watch paths.** Each `*` matches across `/`. A push that touches none of a
  Worker's paths skips that Worker's build. Cloudflare builds anyway when a
  push has no file changes, 3,000 or more, or 20 or more commits.

## Bun

Workers Builds reads `packageManager` (`bun@1.4.5` at the time of writing)
from the root `package.json` to pick its Bun. `workers-build.sh` checks the
running Bun against `.bun-version` and fails the build if they differ. If that
ever fires while `packageManager` is right, add the build variable
`BUN_VERSION` with the version from `.bun-version` to both Workers, and say so
here.

## Retiring the old setup

Once a Workers Builds deploy of `main` has succeeded for both Workers:

- The repository secret `CLOUDFLARE_API_TOKEN` is no longer read by anything
  in this repository and can be deleted. `CLOUDFLARE_ACCOUNT_ID`,
  `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY` are still read by
  `ingest-faces.yml` and must stay.
- Old `pr-<n>` preview aliases from `wrangler versions upload` stop updating.
  They are not deleted automatically.
