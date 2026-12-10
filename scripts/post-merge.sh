#!/bin/bash
set -e
pnpm install --frozen-lockfile
# Use the reviewed additive migration, not a global schema push that can
# propose destructive changes to unrelated user/payment tables.
node scripts/migrate-discovery-observations.mjs
node scripts/migrate-original-releases.mjs
node scripts/migrate-central-social-browser.mjs
node scripts/migrate-monetix-utility-card-reporting.mjs
