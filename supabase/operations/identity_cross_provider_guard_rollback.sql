-- RPS ARENA — Rollback of 20261227010000_identity_cross_provider_guard.sql (SQL Editor, as postgres).
-- Removes only the guard trigger and its function. No identity, Auth user or RPS row is changed.
-- After this, Supabase automatic identity linking is no longer blocked: turn the Facebook provider OFF first.
begin;

drop trigger if exists rps_identity_cross_provider_guard on auth.identities;
drop function if exists public.rps_identity_cross_provider_guard();

commit;
