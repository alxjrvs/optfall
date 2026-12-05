#!/usr/bin/env bash
# The build step Workers Builds runs for both Cloudflare Workers in this repo.
#
#   bash ../../scripts/workers-build.sh site     # optfall.com
#   bash ../../scripts/workers-build.sh images   # images.optfall.com
#
# The dashboard holds one line per Worker that calls this file. Everything that
# is a decision lives here, in a reviewable diff, rather than in a settings
# page nobody re-reads. `docs/DEPLOY.md` lists the dashboard side.
#
# WHY IT INSTALLS DEPENDENCIES ITSELF. Each Worker's root directory is its app
# (`apps/site`, `apps/images`), because Workers Builds requires the Worker name
# to match the `name` in the Wrangler file it finds there. But this is a Bun
# workspace with ONE lockfile at the top, and `workspace:*` and `catalog:`
# dependencies that no other package manager understands. So the dashboard sets
# `SKIP_DEPENDENCY_INSTALL=1`, and the install below runs from the repository
# root with `--frozen-lockfile`, exactly as CI's `.github/actions/setup` does.
#
# WHY IT REFUSES THE WRONG BUN. Bun here is the runtime, the test runner and
# the script runner, so a build on a different Bun is a different build. CI
# pins it from `.bun-version`; Workers Builds picks Bun from `packageManager` in
# the root `package.json`, which `check:bun-version` holds equal to that file.
# If the image ever ignores it, failing here is the only thing that says so —
# `check:bun-version` only warns about a running binary, and on a deploy host a
# warning is a production build nobody tested.
#
# NO DEPLOY HERE. Workers Builds runs its own deploy command afterwards
# (`bunx wrangler deploy`, or `bunx wrangler preview` on other branches), and
# reads the Preview URL it posts to the pull request from that command's output.
#
# WHICH BUILD IS A PREVIEW is decided inside the site build by
# `isPreviewBuild` (`apps/site/ssg/hostConfig.ts`), from the `WORKERS_CI_BRANCH`
# Workers Builds injects — not here, so that it has a test.
#
# This file is public and must never contain a secret.
set -euo pipefail

target="${1:-}"
case "$target" in
  site | images) ;;
  *)
    echo "usage: workers-build.sh site|images" >&2
    exit 2
    ;;
esac

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"

want="$(tr -d '[:space:]' < .bun-version)"
have="$(bun --version)"
if [ "$have" != "$want" ]; then
  echo "✗ Bun $have is running, but .bun-version pins $want." >&2
  echo "  Workers Builds takes Bun from packageManager in package.json." >&2
  echo "  If that is right and this still fails, set the build variable" >&2
  echo "  BUN_VERSION=$want on this Worker (Settings > Builds)." >&2
  exit 1
fi

bun install --frozen-lockfile

# The images Worker has no build step: wrangler bundles `src/index.ts` itself
# during `wrangler deploy`, and its only static asset is robots.txt.
if [ "$target" = "site" ]; then
  # Deliberately the same command production has always run, so that a
  # deploy and the gate are attesting to the same thing.
  bun run build
fi
