# Catalog audio filter rollout
`?audio=ru` and `?audio=uk` use one bounded numeric flag in each existing public card row. The browser waits for the fresh full public catalog and a computed flag for every row before announcing coverage or enabling the filter. There is no new browser API request, player probe, URL publication or provider lookup.

Apply `20261201000000_komi_catalog_episode_counts.sql` first, then `20261201000100_komi_catalog_verified_dubs.sql`. The latter adds a nullable smallint and sets flags on future writes when episode data or sync status changes. Both old and new clients keep using the same public card view. The migration itself does not scan or rewrite all titles.

Before announcing availability, backfill in short independent transactions, one at a time. Run this only as the migration owner; do not grant a backfill endpoint to public roles. Start with ≤100 rows per batch and use a maintenance window. The trigger derives a real flag on each write (it ignores the proposed zero). Stop if the upstream catalog bot is busy, replicas lag or latency regresses. At 0 remaining, the backfill is complete.
```sql
begin;
set local lock_timeout='2s';
set local statement_timeout='8s';
with batch as (
 select shikimori_id from public.anime_catalog where komi_verified_dub_mask is null
 order by shikimori_id limit 100 for update skip locked
)
update public.anime_catalog a set komi_verified_dub_mask=0 from batch
where a.shikimori_id=batch.shikimori_id and a.komi_verified_dub_mask is null;
commit;
```
The episode-count migration also backfills, so coordinate these workloads; do not run them concurrently. The above does not touch `updated_at` deliberately: a rollout smoke must use a new/reloaded tab to pick up historic flags, while ordinary source updates propagate through the existing incremental catalog refresh.

Read-only post-backfill check (no source URLs or account data):
```sql
select komi_verified_dub_mask,count(*) from public.anime_catalog group by 1 order by 1;
```
At least one *main episode* must have an explicit RU/UA dub label and persisted supported playback URL. Unknown audio, provisional AniVibe, external title links, known bad source, subtitles, and supplemental-only tracks are not evidence. Native extensions and established embedded episode hosts are allowed with explicit language; this is stored availability and is not a real-time network health guarantee or complete season coverage. Existing unlabeled studio/provider prose is not enough to infer a language. If a language has no confirmed rows, its control stays disabled with a reason.
