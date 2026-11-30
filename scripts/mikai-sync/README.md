# Mikai metadata discovery prototype for KomiAnime

This dependency-free Node 22+ module only reads [the public Mikai API](https://api.mikai.me/public/docs). It is not connected to a database, scheduled process, browser player or deployment. No keys, credentials, changes to the schema, or production calls are required. Run:

```sh
node --test mikai-metadata.test.cjs
```

## Use in an explicitly enabled bot lane

```js
const {makeMikaiMetadataClient} = require('./mikai-metadata.cjs');
const mikai = makeMikaiMetadataClient();

// A caller must have independently mapped this specific Komi/season record to
// a numeric MAL ID. Never use a fuzzy title or assume every row has a mapping.
const listing = await mikai.titleByMalId(5114); // null if absent; no sources
// Optional {includeEpisodes:true} returns bounded, provider-reported numbers only.

// Start with an explicit UTC timestamp for a limited initial catch-up window.
// Reuse serialized "next" after each successfully consumed page.
const {events,next,more} = await mikai.readUpdatesPage({since:'2026-11-30T00:00:00Z'});
```

- Metadata is Ukrainian (`language: "uk"`) with separate voice and subtitle release kinds, credited team IDs and names, exact MAL/Mikai identity, and an attribution link. Counts and episode numbers are reported metadata only; do not turn them into a KomiPlayable flag, an ad-free badge, a fresh-series notification, or an entry in the actual playback source map. The metadata client never emits player/stream URLs or infers Russian audio anywhere. The module intentionally does not infer a Komi season/index from Mikai episode labels.
- The player summary is the cheapest exact identity lookup; opt into full episode metadata only with a concrete purpose. Feed rows have multiple provider entries, so the module suppresses same-release/episode copies at the same published timestamp. Also upsert metadata idempotently by release, title and episode at the caller: a different provider can report the same release again later. An explicit license flag prevents a title response from returning any release entries. Frontend displays should retain Mikai credit, team names and the official Mikai page link, not copy video.
- Ack/store `next` only **after** the events have been consumed successfully; keep the same size while `more:true`. The cursor retains the original anchor during pagination, advances after draining that query, and overlaps the boundary on the next poll so equal timestamps are not skipped. Store this cursor durably when integrating; a fetch/parse error does not modify caller state. Published-time ascending order is based on Mikai's documented ordering. No metadata poll promises recovery of data retroactively inserted well before the high-watermark; a bounded explicit backfill is separate.
- Poll no more frequently than once per minute in a single bot lane and cap catch-up work per cycle. Use one client: it serializes requests and spaces them at least 400 ms apart, fails closed on redirect/invalid payload/oversized response, and surfaces a typed HTTP 429 with the requested retry delay instead of retrying. A supervising worker should honor that delay across restarts and avoid parallel callers on the same IP. Production eligibility, persistence, schema and user approvals belong in a later integration.
