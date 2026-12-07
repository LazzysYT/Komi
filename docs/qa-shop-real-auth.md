# AniCoin checkout with local Auth

**QA branch only:** apply these files on `qa/local-shop-auth-20261207`, based on
the shop candidate. Do not merge the QA workflow or its Vercel override into a
feature or release branch. The QA-only Vercel rule disables this branch's builds.

The workflow is scoped to that branch and a fresh GitHub-hosted Ubuntu runner. It
starts pinned Supabase CLI 2.39.2 in a temporary directory, uses no repository
secrets, and fails unless the gateway and DB match the literal loopback addresses.
It does not link a project or contact KomiAnime, a hosted Supabase, or Vercel.
The isolated DB and accounts are discarded at the end.

The DB adapter uses the SQL sequence already proven in Animated shop release
checks. It removes the seven declarations for fake Auth from the bootstrap
fixture to leave the native Supabase Auth schema in place. It uses the canonical
cart/store/gift code from the repo and restricts direct fixture wallet reads.
The test creates two fresh password identities via native GoTrue and uses real
JWTs against PostgREST to test the private inventory, anonymous rejection,
foreign wallet isolation, exact prices, equip slots, persistent balance and
one debit for two concurrent submissions. It does not use a mock RPC.

This is real Auth plus the instance's actual checkout RPC and DB, **not** an
authenticated browser checkout of the hosted Preview and not a production RLS
audit. The public Preview's read-only policy remains unchanged. Keep the UI
fitting/purchase confirmation browser checks and performance gate separate.
A green workflow is required before claiming these Auth/RPC cases passed.
