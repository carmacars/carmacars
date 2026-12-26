-- REQ-1447 (the owner Dec 26): "We can't be returning a single deposit until you have checked tickets and tools across all cars."
-- A deposit is released only when the 407 trips are known up to the day the car came back. It lifts booking by booking.

create table public.toll_account_checks (
  id uuid primary key default gen_random_uuid(),
  authority text not null default '407 ETR',
  checked_through date not null,
  newest_trip_on date,
  note text not null,
  checked_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now());
comment on table public.toll_account_checks is 'REQ-1447 (7830): each time the 407 account was read: every trip up to checked_through is on file.';
create index toll_account_checks_through_idx on public.toll_account_checks (checked_through desc);
create index toll_account_checks_checked_by_idx on public.toll_account_checks (checked_by);
alter table public.toll_account_checks enable row level security;
create policy admin_all on public.toll_account_checks for all to authenticated using (app.is_admin()) with check (app.is_admin());

-- the trips on file before this migration came from one statement
insert into public.toll_account_checks (checked_through, newest_trip_on, note)
select app.local_date(max(t.occurred_at)) - 1, app.local_date(max(t.occurred_at)), 'The trips on file when this check began'
  from toll_tickets t where t.kind = 'toll_invoice' and t.authority like '407%' and t.occurred_at < now() having count(*) > 0;

-- the last day every 407 trip is known for: a recorded read of the account, or the day before the newest trip of a statement (its own
-- day can still be incomplete, and a bill dated the 18th can stop at the 14th, so the bill's date is never used). Null: no 407 data yet.
create function app.tolls_checked_until() returns date
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select greatest((select max(c.checked_through) from toll_account_checks c),
                  (select app.local_date(max(t.occurred_at)) - 1 from toll_tickets t
                    where t.kind = 'toll_invoice' and t.authority like '407%' and (t.import_batch_id is not null or t.statement_number is not null) and t.occurred_at < now()))
$$;
comment on function app.tolls_checked_until() is 'REQ-1447 (7830): 407 trips are known up to and including this day.';

-- the 407 account was read (record_ticket_check, place 407): refused while the account shows a trip that is not on file
create function app.toll_account_check(p_user uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  v_through date := nullif(p ->> 'checked_through', '')::date;
  v_newest date := nullif(p ->> 'newest_trip_on', '')::date;
  v_note text := left(nullif(btrim(coalesce(p ->> 'note', '')), ''), 500);
  v_have date;
begin
  if not app.user_runs_finance(p_user) then raise exception 'Finance or an Admin checks the 407 account' using errcode = '42501'; end if;
  if coalesce(p ->> 'result', '') <> 'complete' then raise exception '407: result complete, only when every trip the account shows is on file' using errcode = '22023'; end if;
  if v_through is null or v_newest is null or v_note is null then
    raise exception '407: give checked_through (the last day read), newest_trip_on (the newest trip the account shows) and a note of what was read' using errcode = '22023';
  end if;
  -- 407 shows a trip up to three days after it was driven
  if v_through > app.today() - 3 then raise exception '407: trips take three days to show, so checked_through is % at the latest', app.today() - 3 using errcode = '22023'; end if;
  select app.local_date(max(t.occurred_at)) into v_have from toll_tickets t where t.kind = 'toll_invoice' and t.authority like '407%' and t.occurred_at < now();
  if v_have is null or v_newest > v_have then
    raise exception '407: the account shows a trip on % and the newest on file is %: read the newer statement or trips in first (read_toll_notice)', v_newest, coalesce(v_have::text, 'none') using errcode = '23514';
  end if;
  insert into toll_account_checks (checked_through, newest_trip_on, note, checked_by) values (v_through, v_newest, v_note, p_user);
  return jsonb_build_object('place', '407', 'result', 'complete', 'tolls_checked_until', app.tolls_checked_until());
end $$;

-- the hold: one more thing that keeps a deposit, beside the others (an Admin can still release with a reason, as for each of them)
alter function app.deposit_blockers(uuid) rename to deposit_blockers_pre7830;
create function app.deposit_blockers(p_booking uuid) returns jsonb
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select app.deposit_blockers_pre7830(p_booking)
    || coalesce((select jsonb_build_array(jsonb_build_object('kind', 'toll_data', 'label',
         format('407 tolls are checked up to %s and the car came back %s', to_char(c.until, 'Mon FMDD'), to_char(r.back, 'Mon FMDD'))))
       from bookings b
       join deposits d on d.booking_id = b.id and d.status not in ('pending', 'failed', 'carried_forward') and d.amount_cents - d.applied_cents - d.released_cents > 0
       cross join lateral (select app.local_date(coalesce(b.checked_in_at, b.return_at)) back) r
       cross join lateral (select app.tolls_checked_until() until) c
      where b.id = p_booking and b.status in ('returned', 'closed') and r.back > c.until), '[]'::jsonb)
$$;

create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception '% does not hold once: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.ticket_sweep_record(uuid,jsonb)', $o$  select * into w from deposit_review_sweeps order by run_on desc, created_at desc limit 1 for update;$o$,
  $n$  if v_key = '407' then return app.toll_account_check(p_user, p); end if;
  select * into w from deposit_review_sweeps order by run_on desc, created_at desc limit 1 for update;$n$);
select pg_temp.patch_fn('app.ticket_sweep_state(uuid)', $o$'not_checked', ($o$, $n$'tolls_checked_until', app.tolls_checked_until(), 'not_checked', ($n$);
select pg_temp.patch_fn('app.agent_finance_steps(text)', $o$read_toll_notice it with file = its name. A code asked for$o$,
  $n$read_toll_notice it with file = its name. Then read the trips not billed yet: when every trip the account shows is on file, record_ticket_check place 407, result complete, checked_through (three days ago at the latest), newest_trip_on and a note. Deposits are held until then. A code asked for$n$);

revoke all on table public.toll_account_checks from anon;
revoke all on function app.tolls_checked_until(), app.toll_account_check(uuid, jsonb), app.deposit_blockers(uuid) from public, anon, authenticated;
grant execute on function app.tolls_checked_until(), app.toll_account_check(uuid, jsonb), app.deposit_blockers(uuid) to service_role;
