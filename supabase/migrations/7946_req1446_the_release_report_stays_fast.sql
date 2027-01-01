-- REQ-1446 (7946): the release report stays inside the database's time limit, and a run that fails tells an Admin.
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '7946: patch of % does not match once', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1. The cause, measured live on Jan 1: each deposit took about 5 seconds, all of it one question, "was this deposit moved
-- here from another rental", which read the whole audit log (7.5 million lines). A deposit moves only between one renter's
-- bookings (app.deposit_move), and its line is kept under the booking it left, so only that renter's bookings are looked
-- up, by the index. The payment the move writes on this booking ("Moved from ...") says it too, also when a renter's
-- accounts were joined or a booking changed hands since.
select pg_temp.patch_fn('app.money_auto_deposit_checks(uuid)', $o$not exists (
         select 1 from audit_log al where al.action = 'deposit_move' and al.after ->> 'to' = b.id::text))$o$,
  $n$not exists (
         select 1 from audit_log al where al.entity_table = 'bookings' and al.entity_id = any (array(select x.id::text from bookings x where x.renter_id = b.renter_id))
            and al.action = 'deposit_move' and al.after ->> 'to' = b.id::text)
         and not exists (select 1 from manual_payments mp where mp.booking_id = b.id and mp.covers = 'deposit' and mp.note like 'Moved from %'))$n$);

-- 2. A run that timed out sent nothing (the call is undone) but told nobody: one failure every 15 minutes never reached
-- the error spike alarm. Two failures in a row now raise one To do; the next good run closes it. Each run's time is kept.
alter table public.money_auto
  add column failed_runs integer not null default 0,
  add column last_ok_at timestamptz,
  add column last_run_ms integer;

create function public.server_money_auto_run(p_ms integer, p_error text default null) returns void
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_n integer;
begin
  update money_auto set last_run_ms = p_ms, failed_runs = case when p_error is null then 0 else failed_runs + 1 end,
         last_ok_at = case when p_error is null then now() else last_ok_at end
   where id returning failed_runs into v_n;
  if p_error is null then
    update tasks set status = 'done', completed_at = now(), completion_note = 'The automatic release check ran again'
     where dedupe_key = 'money_auto_run' and status in ('open', 'in_progress', 'waiting');
  elsif v_n >= 2 and not exists (select 1 from tasks where dedupe_key = 'money_auto_run' and status in ('open', 'in_progress', 'waiting')) then
    perform app.raise_task(p_type => 'money_auto_held', p_title => 'The automatic release check is failing',
      p_detail => left(format('It failed %s times in a row, so nothing is being checked or sent. Last error: %s', v_n, p_error), 1000),
      p_dedupe => 'money_auto_run');
  end if;
end $$;
revoke all on function public.server_money_auto_run(integer, text) from public, anon, authenticated;
grant execute on function public.server_money_auto_run(integer, text) to service_role;
