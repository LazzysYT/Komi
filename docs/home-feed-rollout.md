# Bounded homepage feed rollout

The new endpoint uses an anonymous, bounded projection of the existing published catalog and does not use service credentials. Existing catalogs, title details and signed-in flows still load their normal sources. No account rows or catalog records are modified by the migration.

1. Verify the locally tested migration on the target database plan during a quiet period. It creates four expression indexes and one security-invoker RPC; the index build can briefly block catalog writers. It aborts if the lock takes more than 1.5 s or a statement exceeds 8 s or the transaction exceeds 12 s. Do not repeatedly retry a busy database.
2. Keep the default application flag off while checking the new live RPC as anon. Validate fresh links, exclusions, ranking and stored calendar data against the same catalog revision. Confirm query plans, small responses and a subsequent real bot episode update.
3. Vercel preview builds default to the compact feed when the flag is unset. Keep `KOMI_HOME_FEED_ENABLED=0` during upstream preparation. Production and local builds still require explicit opt-in. The same flag gates the JSON endpoint and the boot marker. Test home first request, direct title, full catalog/search, sign-in, bad/expired upstream, and mobile/desktop Lighthouse. Do not enable production until the exact preview and CI pass.
4. For rollback, set `KOMI_HOME_FEED_ENABLED=0` and redeploy the prior site build. Removing this additive RPC/indexes is optional and should be done separately only after the rollback is verified.
5. Never activate the static lab fixture in production. If the stored calendar exceeds the result bound or an upstream response is incomplete, the homepage uses its existing complete catalog path.

The current catalog writer emits ISO UTC seconds/milliseconds for recent/next airing times. The format was verified on the working catalog before building the index; a writer migration must preserve it. All index expressions are timezone independent. API/cache window does not exceed 105 seconds.
