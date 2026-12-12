-- REQ-494 (owner Nov 8: "There are a ton of bookings that still show as active, but they've obviously ended and been
-- returned ... if return times arent in the messages, then itll be in the call transcripts"). A nightly job closes a
-- booking that is on rent, past its return time, and has a return in the renter's messages, texts or call transcripts:
--   1. app.return_evidence(booking): the latest statement from 6 hours before the booking's return time (or the pickup, when
--      later) that matches the Program setting close_returned_pattern and not close_returned_exclude. A mid-trip "I parked the
--      car" or "the keys are in the car" is never read as the return. Sources: messages (inbound), texts (Quo) and the
--      segments of call transcripts. A question and a plan ("I'll drop it off", "going to park") are never evidence.
--   2. app.close_returned_one(booking): records the return at the time of that statement through the normal record-now
--      return (app.handover_record_now), so the trip is completed as any recorded return is and the two-step deposit review
--      (REQ-236) opens by itself. Recording the return at that time does not bill a late fee by itself: a late return opens
--      the late return choice To do (2710) and nothing is charged until staff choose. The renter gets the normal return email
--      (renter_return_complete) with the recorded time. The minutes late kept here are the ones the return recorded. The
--      source, the quote and on time or late are kept in return_closures and on the booking's history. When the record-now refuses (a missing detail), the row says why and an Admin To do names the booking.
--   3. app.job_close_returned(): every night. A booking billed to an insurer, a long rental paid weekly, a placeholder, an Owner
--      Booking and a booking with provisional dates stay active, whatever the messages say. No evidence: stays active (it is
--      in the overdue list).
-- The words, the switch and the person it is recorded as are Program settings. No applied migration is edited.

alter table program_settings
  add column if not exists close_returned_enabled boolean not null default true,
  add column if not exists close_returned_pattern text not null default $p$(\m(returned|dropped off|dropped it off)\M|\mparked\M[^.!?]{0,30}\m(car|keys?)\M|\m(car|keys?)\M[^.!?]{0,30}\mparked\M|\mkeys? (are |is )?(in|at|back|left|dropped)\M|\mcar is back\M|\mleft (the|your) (car|keys?)\M)$p$,
  add column if not exists close_returned_exclude text not null default $p$(\m(will|would|going to|gonna|can i|could i|should i|when i|before i|haven't|have not|hasn't|didn't|did not|never|how do i|how to|unable to|plan to|planning to|need to|have to|about to|want to|i['’]ll|we['’]ll|i['’]m going to|i am going to|tomorrow|tonight|later)\M[^.!?]{0,40}\m(return|returned|returning|drop|dropped|dropping|park|parked|parking|leave)\M|\mnot (yet )?returned\M)$p$,
  add column if not exists close_returned_actor uuid references users (id);
create index if not exists program_settings_close_returned_actor_idx on program_settings (close_returned_actor) where close_returned_actor is not null;
comment on column program_settings.close_returned_enabled is 'REQ-494 (5831): the nightly job closes on-rent bookings past their return time when a message or call transcript says the car came back.';
comment on column program_settings.close_returned_pattern is 'REQ-494 (5831): the words (a PostgreSQL regular expression, any case) that say the car was returned.';
comment on column program_settings.close_returned_exclude is 'REQ-494 (5831): the words that make a statement NOT evidence (a plan, a question, a denial).';
comment on column program_settings.close_returned_actor is 'REQ-494 (5831): the staff account a closed return is recorded as. Empty: the signing officer, else the first active Admin.';

create table if not exists return_closures (
  id            uuid primary key default gen_random_uuid(),
  booking_id    uuid not null unique references bookings (id) on delete cascade,
  status        text not null check (status in ('closed', 'blocked')),
  source        text not null check (source in ('message', 'sms', 'call_transcript')),
  source_id     uuid,
  quote         text not null check (char_length(quote) <= 600),
  evidence_at   timestamptz not null,
  on_time       boolean,
  minutes_late  integer,
  error         text,
  attempts      integer not null default 1,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
alter table return_closures enable row level security;
drop policy if exists admin_all on return_closures;
create policy admin_all on return_closures for all to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on return_closures from public, anon;
comment on table return_closures is 'REQ-494 (5831): a booking closed as returned (or blocked) from a message, text or call transcript: the source, the words and on time or late.';
create trigger return_closures_updated before update on return_closures for each row execute function app.set_updated_at();

-- the booking's history has its own line
do $$
declare d text;
begin
  select pg_get_constraintdef(oid) into d from pg_constraint where conrelid = 'booking_events'::regclass and conname = 'booking_events_kind_check';
  if d is not null and d not like '%closed_from_evidence%' then
    if position('ARRAY[' in d) = 0 then raise exception 'booking_events_kind_check is no longer an ARRAY[...] list: add closed_from_evidence by hand (%)', d; end if;
    execute 'alter table booking_events drop constraint booking_events_kind_check';
    execute 'alter table booking_events add constraint booking_events_kind_check ' || replace(d, 'ARRAY[', 'ARRAY[''closed_from_evidence''::text, ');
  end if;
end $$;

insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description) values
  ('close_returned_blocked', 'fleet', 'A returned car could not be closed by itself', 'normal', 'opening_minutes', 240,
   'A message or call says the car came back, but recording the return was refused (the reason is on the task). Open the booking and check the car in by hand.')
on conflict (task_type) do update set queue = excluded.queue, title = excluded.title, priority = excluded.priority,
  due_kind = excluded.due_kind, due_amount = excluded.due_amount, description = excluded.description;

-- ================================================================ 1. the evidence
create function app.return_evidence(p_booking uuid, p_now timestamptz default now())
returns table (ev_source text, ev_source_id uuid, ev_quote text, ev_at timestamptz)
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  s program_settings := app.settings();
  v_since timestamptz;
begin
  select * into b from bookings where id = p_booking;
  if b.id is null then return; end if;
  -- only a statement near the end of the trip is evidence: a mid-trip "parked" or "keys in the car" is not the return
  v_since := greatest(coalesce(b.handed_over_at, b.pickup_at), b.return_at - interval '6 hours');
  return query
  select x.src, x.src_id, x.q, x.found_at from (
    select 'message'::text as src, m.id as src_id, left(btrim(m.body), 600) as q, m.occurred_at as found_at
      from messages m
     where m.direction = 'inbound' and m.body is not null and m.occurred_at >= v_since and m.occurred_at <= p_now
       and (m.booking_id = b.id or (m.booking_id is null and m.renter_id = b.renter_id))
       and m.body ~* s.close_returned_pattern and m.body !~* s.close_returned_exclude
    union all
    select 'sms', a.id, left(btrim(a.body), 600), a.started_at
      from phone_activity a
     where a.kind = 'text' and a.direction = 'in' and a.body is not null and a.started_at >= v_since and a.started_at <= p_now
       and (a.booking_id = b.id or (a.booking_id is null and a.renter_id = b.renter_id))
       and a.body ~* s.close_returned_pattern and a.body !~* s.close_returned_exclude
    union all
    select 'call_transcript', a.id, left(btrim(seg ->> 'text'), 600), a.started_at
      from phone_activity a
      cross join lateral jsonb_array_elements(case when jsonb_typeof(a.transcript) = 'array' then a.transcript else '[]'::jsonb end) seg
     where a.kind = 'call' and a.started_at >= v_since and a.started_at <= p_now
       and (a.booking_id = b.id or (a.booking_id is null and a.renter_id = b.renter_id))
       and seg ->> 'text' ~* s.close_returned_pattern and seg ->> 'text' !~* s.close_returned_exclude and seg ->> 'text' !~ '\?'
  ) x order by x.found_at desc limit 1;
end $$;

-- ================================================================ 2. close one booking
create function app.close_returned_actor() returns uuid
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(
    (select u.id from program_settings s join users u on u.id = s.close_returned_actor where u.status = 'active' and app.user_is_admin(u.id) limit 1),
    (select u.id from program_settings s join users u on u.id = s.signing_officer_user_id where u.status = 'active' and app.user_is_admin(u.id) limit 1),
    (select u.id from users u join user_roles r on r.user_id = u.id and r.role = 'admin' where u.status = 'active' order by u.created_at limit 1))
$$;

-- true when the booking must stay active whatever the messages say
create function app.close_returned_skips(p_booking uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select b.status::text <> 'on_rent' or b.bill_to <> 'renter' or b.booking_type = 'owner' or coalesce(b.is_placeholder, false) or b.dates_provisional
         or exists (select 1 from rolling_rentals r where r.booking_id = b.id and r.stopped_at is null)
    from bookings b where b.id = p_booking
$$;

create function app.close_returned_one(p_booking uuid, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  s program_settings := app.settings();
  ev record;
  v_actor uuid;
  v_late integer;
  v_on_time boolean;
  v_note text;
  v_err text;
  v_rec jsonb;
begin
  select * into b from bookings where id = p_booking;
  if b.id is null or app.close_returned_skips(b.id) or b.return_at > p_now then return jsonb_build_object('result', 'stays_active'); end if;
  select * into ev from app.return_evidence(b.id, p_now);
  if ev.ev_source is null then return jsonb_build_object('result', 'no_evidence'); end if;
  -- the same count as the recorded return (app.handover_record_now): whole minutes after the return time
  v_late := greatest(0, floor(extract(epoch from (ev.ev_at - b.return_at)) / 60))::integer;
  v_on_time := v_late <= s.kpi_on_time_grace_minutes;
  v_note := format('Closed as returned from the renter''s %s of %s (%s): "%s"',
    case ev.ev_source when 'message' then 'message' when 'sms' then 'text' else 'call' end, app.fmt_at(ev.ev_at),
    case when v_on_time then 'on time' else v_late || ' minutes late' end, left(ev.ev_quote, 160));
  v_actor := app.close_returned_actor();
  begin
    if v_actor is null then raise exception 'No active Admin account to record the return as: set close_returned_actor in Program settings'; end if;
    v_rec := app.handover_record_now(v_actor, jsonb_build_object('booking', b.id, 'kind', 'return', 'at', ev.ev_at, 'reason', v_note));
    v_late := coalesce((v_rec ->> 'minutes_late')::integer, v_late);
    v_on_time := v_late <= s.kpi_on_time_grace_minutes;
    insert into return_closures (booking_id, status, source, source_id, quote, evidence_at, on_time, minutes_late)
    values (b.id, 'closed', ev.ev_source, ev.ev_source_id, ev.ev_quote, ev.ev_at, v_on_time, v_late)
    on conflict (booking_id) do update set status = 'closed', source = excluded.source, source_id = excluded.source_id, quote = excluded.quote,
      evidence_at = excluded.evidence_at, on_time = excluded.on_time, minutes_late = excluded.minutes_late, error = null, attempts = return_closures.attempts + 1;
    perform app.log_booking_event(b.id, 'closed_from_evidence', 'on_rent', 'returned', null, v_note, null, 'system',
      jsonb_build_object('source', ev.ev_source, 'source_id', ev.ev_source_id, 'on_time', v_on_time, 'minutes_late', v_late));
    return jsonb_build_object('result', 'closed', 'source', ev.ev_source, 'on_time', v_on_time, 'minutes_late', v_late);
  exception when others then
    v_err := left(sqlerrm, 400);
  end;
  insert into return_closures (booking_id, status, source, source_id, quote, evidence_at, on_time, minutes_late, error)
  values (b.id, 'blocked', ev.ev_source, ev.ev_source_id, ev.ev_quote, ev.ev_at, v_on_time, v_late, v_err)
  on conflict (booking_id) do update set status = 'blocked', error = excluded.error, attempts = return_closures.attempts + 1,
    source = excluded.source, source_id = excluded.source_id, quote = excluded.quote, evidence_at = excluded.evidence_at;
  perform app.raise_task(p_type => 'close_returned_blocked', p_title => left(format('%s: the car came back but the return could not be recorded', b.booking_number), 200),
    p_detail => format('%s. Reason: %s', v_note, v_err), p_booking => b.id, p_vehicle => b.vehicle_id, p_renter => b.renter_id, p_dedupe => 'close_returned_blocked:' || b.id);
  return jsonb_build_object('result', 'blocked', 'error', v_err);
end $$;

-- ================================================================ 3. the nightly job
create function app.job_close_returned(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_run uuid;
  b record;
  r jsonb;
  v_closed integer := 0; v_blocked integer := 0; v_open integer := 0;
begin
  if not coalesce((app.settings()).close_returned_enabled, false) then return jsonb_build_object('result', 'off'); end if;
  v_run := app.job_claim('close-returned', app.local_date(p_now)::text);
  if v_run is null then return jsonb_build_object('result', 'already_run'); end if;
  begin
    for b in select x.id from bookings x where x.status = 'on_rent' and x.return_at <= p_now and not app.close_returned_skips(x.id) order by x.return_at loop
      r := app.close_returned_one(b.id, p_now);
      case r ->> 'result' when 'closed' then v_closed := v_closed + 1; when 'blocked' then v_blocked := v_blocked + 1; else v_open := v_open + 1; end case;
    end loop;
    perform app.job_succeed(v_run, jsonb_build_object('closed', v_closed, 'blocked', v_blocked, 'still_active', v_open));
    return jsonb_build_object('result', 'succeeded', 'closed', v_closed, 'blocked', v_blocked, 'still_active', v_open);
  exception when others then
    perform app.job_fail(v_run, sqlerrm);
    return jsonb_build_object('result', 'failed');
  end;
end $$;

do $$
begin
  if to_regclass('cron.job') is not null then
    perform cron.schedule('carmacars-close-returned', '41 8 * * *', $q$select app.job_close_returned()$q$);
  end if;
end $$;

revoke all on function app.return_evidence(uuid, timestamptz), app.close_returned_actor(), app.close_returned_skips(uuid),
  app.close_returned_one(uuid, timestamptz), app.job_close_returned(timestamptz) from public, anon, authenticated;
grant execute on function app.return_evidence(uuid, timestamptz), app.close_returned_actor(), app.close_returned_skips(uuid),
  app.close_returned_one(uuid, timestamptz), app.job_close_returned(timestamptz) to service_role;

select set_config('app.settings_gen', gen_random_uuid()::text, true);
