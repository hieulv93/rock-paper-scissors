-- =================================================================================================
-- RPS ARENA — Phase 1 background sweep: run public.rps_sweep_games() once a minute with pg_cron (PO-ON-19).
-- Manual, by the PO, after the pre-checks in docs/implementation/active/PHASE-1-MATCH-CLOCK-RUNBOOK.md, Section 5.
--
-- Safe to run again: it replaces only the job named below, in one transaction, and leaves exactly one active job.
-- (cron.schedule alone would update an existing job but leave a deactivated one inactive.) Any problem changes nothing.
-- Undo:  select cron.unschedule('rps-arena-phase1-match-sweep');
-- =================================================================================================
do $$
declare
  v_name constant text := 'rps-arena-phase1-match-sweep';
  v_old bigint;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise exception 'pg_cron is not enabled: do step B of the runbook first';
  end if;
  if to_regprocedure('public.rps_sweep_games(integer)') is null then
    raise exception 'public.rps_sweep_games is missing: the Phase 1 migration is not applied';
  end if;
  if exists (select 1 from cron.job j
             where (j.jobname = v_name and j.username <> current_user)
                or (j.jobname is distinct from v_name and j.command ilike '%rps_sweep_games%')) then
    raise exception 'Another job already runs rps_sweep_games, or another role owns this job. Check pre-check A2; nothing was changed';
  end if;

  select j.jobid into v_old from cron.job j where j.jobname = v_name and j.username = current_user;
  if v_old is not null then
    perform cron.unschedule(v_old);
  end if;
  perform cron.schedule(v_name, '* * * * *', 'select public.rps_sweep_games();');
end;
$$;

select jobid, jobname, schedule, command, active, username
from cron.job
where jobname = 'rps-arena-phase1-match-sweep';
