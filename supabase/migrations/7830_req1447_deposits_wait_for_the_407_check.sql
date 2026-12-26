-- REQ-1447 (the owner Dec 26): "We can't be returning a single deposit until you have checked tickets and tools across all cars."
-- A deposit is released only when the 407 trips are known up to the day the car came back. It lifts booking by booking.

create table public.toll_account_checks (
  id uuid primary key default gen_random_uuid(),
  authority text not null default '407 ETR',
  checked_through date not null,
  newest_trip_on date,
  trips integer,
  note text not null,
  checked_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  voided_by uuid references public.users(id) on delete set null,
  voided_at timestamptz);
comment on table public.toll_account_checks is 'REQ-1447 (7830): each time the 407 account was read: the trips up to checked_through were compared with the trips on file.';
create index toll_account_checks_through_idx on public.toll_account_checks (checked_through desc);
create index toll_account_checks_checked_by_idx on public.toll_account_checks (checked_by);
create index toll_account_checks_voided_by_idx on public.toll_account_checks (voided_by);
alter table public.toll_account_checks enable row level security;
create trigger audit_toll_account_checks after insert or update or delete on public.toll_account_checks for each row execute function app.audit_row();
create policy admin_all on public.toll_account_checks for all to authenticated using (app.is_admin()) with check (app.is_admin());

-- the trips on file before this migration came from one statement; its newest day can be incomplete, so it counts to the day before
insert into public.toll_account_checks (checked_through, newest_trip_on, note)
select app.local_date(max(t.occurred_at)) - 1, app.local_date(max(t.occurred_at)), 'The trips on file when this check began'
  from toll_tickets t where t.kind = 'toll_invoice' and t.authority like '%407%' and t.occurred_at < now() having count(*) > 0;

-- the last day every 407 trip is known for. Only a recorded read of the account moves it: a newer statement says nothing about one that
-- is missing before it, and a bill dated the 18th can stop at the 14th. Null: 407 was never used here.
create function app.tolls_checked_until() returns date
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select max(c.checked_through) from toll_account_checks c where c.voided_at is null
$$;
comment on function app.tolls_checked_until() is 'REQ-1447 (7830): 407 trips are known up to and including this day.';

-- the 407 account was read (record_ticket_check, place 407): the trips it shows from the day after the last check are counted against
-- the trips on file, so nothing is skipped between two checks
create function app.toll_account_check(p_user uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  v_result text := coalesce(p ->> 'result', '');
  v_from date;
  v_through date := nullif(p ->> 'checked_through', '')::date;
  v_newest date := nullif(p ->> 'newest_trip_on', '')::date;
  v_trips integer := nullif(p ->> 'trips', '')::integer;
  v_note text := left(nullif(btrim(coalesce(p ->> 'note', '')), ''), 500);
  v_diff text := nullif(btrim(coalesce(p ->> 'difference', '')), '');
  v_have integer;
  v_last date;
begin
  if not app.user_runs_finance(p_user) then raise exception 'Finance or an Admin checks the 407 account' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('toll_account_checks'));
  if v_result = 'void' then
    if not app.user_is_admin(p_user) then raise exception 'An Admin takes a 407 check back' using errcode = '42501'; end if;
    -- with no check left there is no day to hold by, and every hold would lift
    if (select count(*) from toll_account_checks where voided_at is null) < 2 then raise exception 'This is the first 407 check on record: it stays, or no deposit would be held' using errcode = '23514'; end if;
    update toll_account_checks set voided_at = now(), voided_by = p_user where id = (select id from toll_account_checks where voided_at is null order by checked_through desc, created_at desc limit 1);
    return jsonb_build_object('place', '407', 'result', 'void', 'tolls_checked_until', app.tolls_checked_until());
  end if;
  if v_result <> 'complete' then raise exception '407: result complete, only when every trip the account shows is on file' using errcode = '22023'; end if;
  v_from := app.tolls_checked_until() + 1;
  if v_through is null or v_trips is null or v_note is null or (v_trips > 0 and v_newest is null) then
    raise exception '407: give checked_through (the last day read), trips (how many the account shows from % to that day), newest_trip_on (the newest of them) and a note of what was read', coalesce(v_from::text, 'the start') using errcode = '22023';
  end if;
  -- 407 shows a trip up to three days after it was driven
  if v_through > app.today() - 3 then raise exception '407: trips take three days to show, so checked_through is % at the latest', app.today() - 3 using errcode = '22023'; end if;
  if v_through < v_from then raise exception '407: already checked up to %', v_from - 1 using errcode = '22023'; end if;
  select count(*), max(app.local_date(t.occurred_at)) into v_have, v_last from toll_tickets t
   where t.kind = 'toll_invoice' and t.authority like '%407%' and app.local_date(t.occurred_at) between coalesce(v_from, '2000-01-01') and v_through;
  if v_trips <> v_have or (v_trips > 0 and v_newest is distinct from v_last) then
    -- the numbers on file are not said: the count comes from the account, never from here. An Admin explains a trip that is not ours or is listed twice
    if not app.user_is_admin(p_user) or length(v_diff) < 10 or v_diff is null then
      raise exception '407: the trips the account shows from % to % do not match the trips on file (how many, or the newest day). Read the missing statement or trips in first (read_toll_notice), then check again. An Admin can record it with difference, the reason they differ',
        coalesce(v_from::text, 'the start'), v_through using errcode = '23514';
    end if;
    v_note := left(format('%s. Differs from the %s on file: %s', v_note, v_have, v_diff), 1000);
  end if;
  insert into toll_account_checks (checked_through, newest_trip_on, trips, note, checked_by) values (v_through, v_newest, v_trips, v_note, p_user);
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
       cross join lateral (select app.tolls_checked_until() until offset 0) c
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
  $n$read_toll_notice it with file = its name. Then read the trips not billed yet: when every trip the account shows is on file, record_ticket_check place 407, result complete, checked_through (three days ago at the latest), trips (how many the account shows from the day after tolls_checked_until), newest_trip_on and a note. Deposits are held until then. A code asked for$n$);


-- the other way out: a refund that names the deposit's own payment. One guard for every place that approves or sends one. A refund
-- already sent is always recorded (processing to paid, approved to paid by hand)
create function app.deposit_refund_waits() returns trigger
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare v text;
begin
  if new.status not in ('approved', 'processing') or (tg_op = 'UPDATE' and new.status = old.status)
     or not exists (select 1 from payments y where y.id = new.payment_id and y.purpose = 'deposit') then return new; end if;
  -- the booking of the payment, and every booking the deposit was carried to
  with recursive c as (
    select new.booking_id booking_id
    union
    select n.booking_id from c join deposits o on o.booking_id = c.booking_id join deposits n on n.carried_from_deposit_id = o.id)
  select string_agg(w.why, '; ') into v from c join bookings b on b.id = c.booking_id cross join lateral (
    select 'the car is still out' why where b.status = 'on_rent'
    union all
    select x ->> 'label' from jsonb_array_elements(app.deposit_blockers(b.id)) x where b.status <> 'on_rent' and x ->> 'kind' in ('toll', 'toll_data')) w;
  if v is not null then
    raise exception 'This refund is the deposit, and it waits: %. After the return an Admin can release it on the booking''s Money tab with the reason.', v using errcode = '23514';
  end if;
  return new;
end $$;
create trigger refunds_deposit_waits before insert or update of status on public.refunds for each row execute function app.deposit_refund_waits();

revoke all on table public.toll_account_checks from anon;
revoke all on function app.tolls_checked_until(), app.toll_account_check(uuid, jsonb), app.deposit_blockers(uuid), app.deposit_refund_waits() from public, anon, authenticated;
grant execute on function app.tolls_checked_until(), app.toll_account_check(uuid, jsonb), app.deposit_blockers(uuid), app.deposit_refund_waits() to service_role;
