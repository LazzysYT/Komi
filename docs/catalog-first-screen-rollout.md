# Catalog first-screen rollout

The first two catalog slots can load covers early over the existing image CDN.
This needs no database change and does not modify advertising.

The ordered first screen remains off until the read-only
`20261130131000_komi_catalog_first_screen.sql` migration has been verified on the
target database. Its invoker-rights view reads the existing public card
projection, not full episode data. Check the first 48 rows under `anon`,
including rating/year ties, and compare the query plan and latency against the
old query. Enable `KOMI_CATALOG_ORDERED_FIRST_SCREEN=1` on a preview environment
only after that. Remove the flag and redeploy to revert to the old result.
A missing view (400/404) falls back to the existing catalog during rollout.

Local browser command: `node scripts/catalog-poster-hydration-browser.cjs`.
This mocks the database and image CDN; check first and repeat views on the live
target separately rather than treating these tests as real speed metrics.
