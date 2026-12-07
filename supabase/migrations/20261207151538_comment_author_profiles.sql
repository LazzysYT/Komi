create or replace view public.komi_comment_author_profiles
with (security_invoker = true)
as
select
  comment.id as comment_id,
  profile.user_id,
  profile.username,
  profile.avatar_url
from public.komi_comments as comment
left join public.komi_profiles as profile on profile.user_id = comment.user_id;

revoke all on public.komi_comment_author_profiles from public, anon, authenticated;
grant select on public.komi_comment_author_profiles to authenticated;
