-- =====================================================================================================================
-- RPS ARENA — Admin Dashboard: accounts that MAY be test accounts, for the PO to confirm. READ-ONLY.
-- PO only, in the SQL Editor (as postgres). Writes nothing and excludes nothing: no KPI changes because of this list
-- (PO decision 2026-12-24). The flags are hints, not proof; the PO decides account by account.
-- Needs 20261228000000_admin_dashboard.sql (rps_admins). Before it is applied, replace the admins CTE body with
--   select null::uuid as rps_user_id where false
-- (the two Admin flags are then never set).
--
-- Flags
--   name_pattern       Display Name looks like a test name (test, demo, qa, dev, bot, admin, tmp, dummy, sample).
--   admin_account      the account is an Admin (Admins usually test the game themselves).
--   played_vs_admin    played at least one Online match against an Admin account.
--   single_opponent    3 or more Online matches, all against one and the same opponent.
--   never_played       signed in to Online but never sat in a started match.
--   cancelled_only     every Online match it sat in was cancelled (no completed match).
-- Output: no e-mail, provider subject or token. To recognise an account, add u.email via auth.users yourself if needed.
-- =====================================================================================================================

with admins as (
  select a.rps_user_id from public.rps_admins a
), seats as (
  select mp.rps_user_id, m.id as match_id, m.status, opp.rps_user_id as opponent_id
  from public.rps_match_players mp
  join public.rps_matches m on m.id = mp.match_id and m.started_at is not null
  left join public.rps_match_players opp on opp.match_id = mp.match_id and opp.rps_user_id <> mp.rps_user_id
), per_user as (
  select u.id, u.display_name, u.created_at,
         (select string_agg(i.provider, ', ' order by i.provider) from public.rps_user_identities i where i.rps_user_id = u.id)
           as providers,
         count(s.match_id) as matches_started,
         count(s.match_id) filter (where s.status = 'completed') as matches_completed,
         count(distinct s.opponent_id) as distinct_opponents,
         bool_or(s.opponent_id in (select rps_user_id from admins)) as vs_admin
  from public.rps_users u
  left join seats s on s.rps_user_id = u.id
  group by u.id, u.display_name, u.created_at
)
select p.id as rps_user_id, p.display_name, p.created_at at time zone 'Asia/Ho_Chi_Minh' as created_at_vn, p.providers,
       p.matches_started, p.matches_completed, p.distinct_opponents,
       array_remove(array[
         case when p.display_name ~* '(test|demo|qa|dev|bot|admin|tmp|dummy|sample)' then 'name_pattern' end,
         case when p.id in (select rps_user_id from admins) then 'admin_account' end,
         case when coalesce(p.vs_admin, false) then 'played_vs_admin' end,
         case when p.matches_started >= 3 and p.distinct_opponents = 1 then 'single_opponent' end,
         case when p.matches_started = 0 then 'never_played' end,
         case when p.matches_started > 0 and p.matches_completed = 0 then 'cancelled_only' end
       ], null) as flags
from per_user p
order by cardinality(array_remove(array[
           case when p.display_name ~* '(test|demo|qa|dev|bot|admin|tmp|dummy|sample)' then 1 end,
           case when p.id in (select rps_user_id from admins) then 1 end,
           case when coalesce(p.vs_admin, false) then 1 end,
           case when p.matches_started >= 3 and p.distinct_opponents = 1 then 1 end,
           case when p.matches_started = 0 then 1 end,
           case when p.matches_started > 0 and p.matches_completed = 0 then 1 end], null)) desc,
         p.created_at;
