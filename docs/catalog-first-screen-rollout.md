# Catalog first-screen rollout

An unfiltered `/catalog` renders the first 24 cards from
`komi_catalog_first_screen`. Cold navigation inside the app uses the same
view. Cards with synced, verified episode counts lead by release year and
rating, with ascending Shikimori ID as the tie-breaker.

Apply the `komi_catalog_watchable_first_screen` migration first. The
security-invoker view selects card data through `komi_catalog_cards` and
uses a bounded index scan for the ranked IDs. On production, the index can
be created concurrently before applying the migration. Verify the index
is ready and valid, and run the first-page query as `anon`.

Setting `KOMI_CATALOG_ORDERED_FIRST_SCREEN=0` disables the ordered HTML
path. A missing view or rank column falls back to the older HTML shell.
Search and filter routes keep their existing full-catalog behavior.

Run `node scripts/catalog-poster-hydration-browser.cjs` for browser checks
with a database fixture. Measure time to the first visible card on the
deployed site for both direct navigation and entry from the homepage.
