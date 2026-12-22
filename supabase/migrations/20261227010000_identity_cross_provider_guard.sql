-- =====================================================================================================================
-- RPS ARENA — Identity protection: no cross-provider identity on an existing Auth user (PD-12, Facebook Login POC)
-- Target: the current Supabase project. Run once in the SQL Editor (as postgres), after the read-only pre-checks in
-- supabase/operations/identity_cross_provider_guard_checks.sql. Rollback: supabase/operations/
-- identity_cross_provider_guard_rollback.sql. Verification: supabase/tests/identity_cross_provider_guard_verification.sql.
--
-- Why
--  * Supabase Auth links a new OAuth identity to an EXISTING Auth user when the verified emails match (automatic
--    identity linking; it cannot be switched off on hosted Supabase, and Facebook emails are always treated as
--    verified). rps_resolve_identity() then rejects the unrecorded identity (UNLINKED_IDENTITY) on EVERY later login,
--    so the existing Google account could no longer sign in at all.
--  * The Before User Created hook cannot prevent this: Supabase only calls it when it creates a NEW user, never on the
--    automatic-linking path.
--
-- What
--  * Trigger on auth.identities, BEFORE INSERT and BEFORE UPDATE OF user_id, provider: the row is rejected when its Auth
--    user already has an identity (another row) of a DIFFERENT provider: facebook onto google, google onto facebook,
--    email/phone/any other provider onto either.
--  * Supabase Auth inserts the linked identity inside its own transaction, so the exception rolls the whole sign-in
--    back: nothing is attached, the existing user and its identities are unchanged, and the browser is redirected to
--    /auth/callback with an OAuth error (shown by the app as its fixed provider_error message).
--  * Allowed, unchanged: the first identity of a new Auth user; a second identity of the SAME provider (RPS still
--    rejects it in rps_resolve_identity, as before); updates that do not change user_id or provider (every normal login
--    updates its own identity row); deletes. Guest / Computer Mode never reaches the database.
--  * There is no bypass switch. Synthetic verification data that needs a cross-provider state is written with
--    session_replication_role = 'replica', which only a superuser or a role explicitly granted that setting can set;
--    anon / authenticated / service_role cannot, and they cannot write auth.identities at all.
--  * Existing rows are not changed by this migration. rps_resolve_identity() and rps_current_user_id() are unchanged.
--
-- Concurrency
--  * Each check first takes a transaction-scoped advisory lock on the Auth user id, so two transactions adding
--    identities to the SAME Auth user run one after the other. Under READ COMMITTED (the PostgreSQL default, used by
--    Supabase Auth) the second one's check starts with a new snapshot after the first commits, sees the committed row
--    and is rejected. Different users never wait on each other (beyond a rare hash collision of the lock key).
--  * Limitation: a transaction running at REPEATABLE READ or SERIALIZABLE keeps its earlier snapshot after waiting, so
--    the lock alone would not make it see the other row. Supabase Auth does not use those levels (checked by C7).
--  * Reachability: a race needs an Auth user that is already committed with NO identity; Supabase Auth creates a user
--    and its first identity in one transaction, so the lock is defence in depth.
--
-- Limitations
--  * Explicit account linking (PD-12, not implemented) will be blocked too; it must revisit this guard.
--  * The error message is a fixed code; no user id, provider subject or email is included.
-- =====================================================================================================================

begin;

do $pre$
begin
  if to_regclass('auth.identities') is null then
    raise exception 'identity guard precondition failed: auth.identities is missing';
  end if;
  if exists (
    select 1 from pg_trigger t
    where t.tgrelid = 'auth.identities'::regclass and t.tgname = 'rps_identity_cross_provider_guard'
  ) then
    raise exception 'identity guard precondition failed: the trigger is already installed';
  end if;
end;
$pre$;

create function public.rps_identity_cross_provider_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- An UPDATE that keeps the owner and the provider (a normal login) is never checked.
  if tg_op = 'UPDATE' and new.user_id is not distinct from old.user_id and new.provider is not distinct from old.provider then
    return new;
  end if;

  -- Serialize identity changes of one Auth user (see Concurrency above). Released at commit or rollback.
  perform pg_advisory_xact_lock(hashtextextended('rps_identity_guard:' || new.user_id::text, 0));

  if exists (
    select 1
    from auth.identities ai
    where ai.user_id = new.user_id
      and ai.id is distinct from new.id
      and ai.provider is distinct from new.provider
  ) then
    raise exception 'CROSS_PROVIDER_IDENTITY_BLOCKED'
      using errcode = 'P0001',
            detail = 'This sign-in method cannot be added to an existing account.';
  end if;

  return new;
end;
$$;

-- Only the trigger runs it; no client role may call it.
revoke all on function public.rps_identity_cross_provider_guard() from public, anon, authenticated, service_role;

create trigger rps_identity_cross_provider_guard
before insert or update of user_id, provider on auth.identities
for each row
execute function public.rps_identity_cross_provider_guard();

commit;
