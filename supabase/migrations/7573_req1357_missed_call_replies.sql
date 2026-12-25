-- 7573 (REQ-1357, REQ-1358): a missed call or a voicemail gets a reply that fits. Dec 24: "a system that responds like human-like to
-- missed calls, and it also looks through voicemail transcripts and it gives relevant messages back to them. It should be done with code
-- first and then AI and then prompted to a human if needed."
--   1. missed_call_replies: one row a missed call, made by a trigger; due three minutes after the call, at once when its voicemail has words.
--   2. server_missed_call_due: claims what is due with what our records say (the caller's booking, today or not). The website decides the
--      words (features/phone/missed-reply.ts: code, then the FAQ and the assistant).
--   3. server_missed_call_done: sends the text, or emails it while texts are paused; writes the voicemail and the answer on the call-back
--      task; alerts a person at once when one is needed now.
--   4. A reply that could not go out later (refused, stale) becomes a person's; one still waiting is dropped once a person answered.
-- Nothing is ever written to an insurance company, an owner or a number that opted out: their voicemail goes to a person (hold). Staff
-- and machines are left out. The switch is Program settings, Answer texts
-- automatically (auto_reply_sms).
set local check_function_bodies = off;

create table missed_call_replies (
  activity_id uuid primary key references phone_activity(id) on delete cascade,
  thread_id uuid not null references phone_threads(id) on delete cascade,
  due_at timestamptz not null,
  status text not null default 'waiting' check (status in ('waiting', 'working', 'sent', 'person', 'skipped')),
  attempts integer not null default 0,
  claimed_at timestamptz,
  how text check (how in ('code', 'faq', 'assistant', 'person')),
  topic text check (length(topic) <= 60),
  answer text check (length(answer) <= 1600),
  reason text check (length(reason) <= 300),
  hold text check (length(hold) <= 80),
  booking_id uuid references bookings(id) on delete set null,
  outbox_id uuid references phone_outbox(id) on delete set null,
  created_at timestamptz not null default now(),
  done_at timestamptz
);
comment on table missed_call_replies is '7573 (REQ-1357): the automatic reply to each missed call on the main line: what was answered, by what (code, FAQ, assistant), or why a person was asked.';
create index missed_call_replies_due on missed_call_replies (due_at) where status in ('waiting', 'working');
create index missed_call_replies_thread on missed_call_replies (thread_id, created_at desc);
create index missed_call_replies_outbox on missed_call_replies (outbox_id) where outbox_id is not null;
create index missed_call_replies_booking on missed_call_replies (booking_id) where booking_id is not null;
alter table missed_call_replies enable row level security;
revoke all on missed_call_replies from public, anon, authenticated;
grant select, insert, update, delete on missed_call_replies to service_role;
create policy admin_all on missed_call_replies for all to authenticated using (app.is_admin()) with check (app.is_admin());
create trigger audit_missed_call_replies after insert or update or delete on missed_call_replies for each row execute function app.audit_row();

-- ================================================================ 1. a missed call waits for its reply
-- the booking a renter most likely calls about: the car they have, else the nearest pickup, else an offer or a request
create function app.missed_call_booking(p_renter uuid) returns bookings
language sql stable security definer set search_path = public, app, pg_temp as $$
  select x.* from bookings x
   where x.renter_id = p_renter and x.status::text in ('on_rent', 'confirmed', 'pending_payment', 'tentative', 'offered', 'requested')
     and (x.status::text = 'on_rent' or x.pickup_at > now() - interval '1 day')
   order by case x.status::text when 'on_rent' then 0 when 'confirmed' then 1 else 2 end, x.pickup_at limit 1
$$;
-- 'pickup' or 'return' when it is today (a return that is overdue too), else null
create function app.missed_call_today(b bookings) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when b.status::text in ('confirmed', 'pending_payment') and app.local_date(b.pickup_at) = app.local_date(now()) then 'pickup'
              when b.status::text = 'on_rent' and app.local_date(b.return_at) <= app.local_date(now()) then 'return' end
$$;
-- a person called them back, talked to them or wrote since, from here or in the Quo app (the phone line's own "Sorry we missed your call" text
-- and our automatic ones do not count)
create function app.missed_call_person_since(p_thread uuid, p_from timestamptz) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from phone_activity x where x.thread_id = p_thread and x.started_at > p_from
    and ((x.kind = 'call' and (x.answered_at is not null or x.direction = 'out'))
         or (x.kind = 'text' and x.direction = 'out' and (x.sent_by is not null or (x.quo_user_id is not null and x.outbox_id is null and coalesce(x.body, '') !~* '^\s*sorry,? we missed your call'))))
    and not exists (select 1 from phone_outbox o where x.kind = 'text' and o.thread_id = x.thread_id and o.kind = 'auto_reply' and o.body = x.body))
$$;

create function app.missed_call_queue() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_wait interval := interval '3 minutes';
begin
  -- a call Quo reports hours late (its retries) gets no reply
  if new.kind <> 'call' or new.direction <> 'in' or new.answered_at is not null or not (new.missed or new.voicemail_text is not null)
     or new.started_at < now() - interval '2 hours' then return null; end if;
  -- a pickup or a return today does not wait: the phone job runs every five minutes
  if app.missed_call_today(app.missed_call_booking((select t.renter_id from phone_threads t where t.id = new.thread_id))) is not null then v_wait := interval '20 seconds'; end if;
  insert into missed_call_replies (activity_id, thread_id, due_at)
  values (new.id, new.thread_id, case when nullif(btrim(new.voicemail_text), '') is null then now() + v_wait else now() end)
  on conflict (activity_id) do update set status = 'waiting', due_at = now(), attempts = 0, claimed_at = null
     -- the voicemail's words arrived: they are answered, also after a reply that did not know them
     where nullif(btrim(new.voicemail_text), '') is not null and (tg_op = 'INSERT' or new.voicemail_text is distinct from old.voicemail_text);
  return null;
exception when others then
  raise warning 'missed call reply not queued for %: %', new.id, sqlerrm;
  return null;
end $$;
create trigger missed_call_queue after insert or update of missed, voicemail_text on phone_activity for each row execute function app.missed_call_queue();

-- ================================================================ 2. what is due, with what our records say
create function app.server_missed_call_due(p_limit integer default 10) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  m missed_call_replies;
  a phone_activity;
  t phone_threads;
  b bookings;
  v_vehicle text;
  v_why text;
  v_hold text;
  v_vm boolean;
  v_calls integer;
  v_today text;
  v_out jsonb := '[]'::jsonb;
begin
  if not app.auto_reply_on('sms') then return v_out; end if;
  for m in select * from missed_call_replies q
            where q.due_at <= now() and (q.status = 'waiting' or (q.status = 'working' and q.claimed_at < now() - interval '10 minutes'))
            order by q.due_at limit greatest(1, least(p_limit, 50)) for update skip locked loop
    select * into a from phone_activity where id = m.activity_id;
    select * into t from phone_threads where id = m.thread_id;
    v_vm := nullif(btrim(a.voicemail_text), '') is not null;
    select count(*) into v_calls from phone_activity x where x.thread_id = t.id and x.kind = 'call' and x.direction = 'in' and x.missed and x.answered_at is null and x.started_at > now() - interval '2 hours';
    v_why := case
      when t.staff_user_id is not null or t.match_kind = 'staff' then 'staff'
      when t.automated or app.sender_is_automated(t.number, null) then 'a machine'
      when app.missed_call_person_since(t.id, a.started_at) then 'a person answered them already'
      -- a second try right after: the last call is the one answered
      when not v_vm and exists (select 1 from phone_activity x where x.thread_id = t.id and x.kind = 'call' and x.direction = 'in' and x.started_at > a.started_at) then 'they called again'
      when not v_vm and v_calls < 3 and exists (select 1 from missed_call_replies x where x.thread_id = t.id and x.activity_id <> m.activity_id
                     and x.status in ('sent', 'person') and x.done_at > now() - interval '2 hours') then 'answered in the last two hours'
      when m.attempts >= 3 then 'tried three times'
      when a.started_at < now() - interval '12 hours' then 'too late' end;
    if v_why is not null then
      update missed_call_replies set status = case when m.attempts >= 3 and v_why = 'tried three times' then 'person' else 'skipped' end, reason = v_why, done_at = now() where activity_id = m.activity_id;
      -- ours to fix, not the caller's: somebody calls back
      if v_why = 'tried three times' or (v_why = 'too late' and v_vm and a.started_at > now() - interval '24 hours') then
        perform app.missed_call_person(m.activity_id, v_why = 'tried three times', 'No automatic reply went out, so call them back', 'none');
      end if;
      continue;
    end if;
    -- no text to these, and a person reads their voicemail
    v_hold := case
      when t.insurer_id is not null or app.insurer_for_number(t.number) is not null then 'an insurance company'
      when t.owner_id is not null or t.match_kind = 'owner' or exists (select 1 from partners p where app.phone_e164(p.phone) = t.number)
           or exists (select 1 from owners w left join users u on u.id = w.user_id where t.number in (app.phone_e164(w.phone), app.phone_e164(u.phone))) then 'an owner'
      when t.opted_out_at is not null or exists (select 1 from renters r where r.id = t.renter_id and r.sms_opt_out_at is not null) then 'opted out of texts'
      -- a landline of a company, or a number our texts do not go to
      when app.phone_country(t.number) = 'other' or t.number ~ '^\+1(800|833|844|855|866|877|888)' then 'a number our automatic texts do not go to'
      when v_vm and t.renter_id is null and exists (select 1 from insurers i, lateral (select btrim(regexp_replace(i.name, '\m(the|insurance|canada|company|group|general|mutual)\M', '', 'gi')) n) c
             where i.is_active and length(c.n) >= 5 and lower(c.n) <> 'personal' and position(lower(c.n) in lower(a.voicemail_text)) > 0) then 'they name an insurance company'
      when not v_vm and v_calls >= 3 and exists (select 1 from missed_call_replies x where x.thread_id = t.id and x.activity_id <> m.activity_id and x.outbox_id is not null and x.done_at > now() - interval '2 hours')
        then 'answered in the last two hours'
      when (select count(*) from missed_call_replies x where x.thread_id = t.id and x.outbox_id is not null and x.done_at >= app.local_midnight(app.local_date(now())))
             >= (app.settings()).auto_reply_per_sender_day then 'the automatic answers of the day are used' end;
    b := app.missed_call_booking(t.renter_id);
    v_today := app.missed_call_today(b);
    update missed_call_replies set status = 'working', attempts = attempts + 1, claimed_at = clock_timestamp(), hold = v_hold, booking_id = b.id where activity_id = m.activity_id returning * into m;
    v_vehicle := null;
    if b.id is not null then select concat_ws(' ', v.year, v.make, v.model) into v_vehicle from vehicles v where v.id = b.vehicle_id; end if;
    v_out := v_out || jsonb_build_object('id', m.activity_id, 'claim', extract(epoch from m.claimed_at)::text, 'hold', v_hold, 'calls', v_calls,
      'name', case when t.renter_id is not null then (select split_part(btrim(r.legal_name), ' ', 1) from renters r where r.id = t.renter_id)
                   when t.lead_id is not null then (select split_part(btrim(l.name), ' ', 1) from leads l where l.id = t.lead_id) end,
      'voicemail', left(case when v_vm then btrim(a.voicemail_text) end, 1500),
      -- the phone line's own text, or any other, a moment after the call
      'texted', exists (select 1 from phone_activity x where x.thread_id = t.id and x.kind = 'text' and x.direction = 'out' and x.started_at > a.started_at),
      'booking', case when b.id is not null then jsonb_build_object('number', b.booking_number, 'status', b.status, 'car', nullif(v_vehicle, ''),
          'pickup', app.phone_when(b.pickup_at), 'return', app.phone_when(b.return_at),
          'pickup_today', coalesce(v_today = 'pickup', false), 'return_today', coalesce(v_today = 'return', false)) end);
  end loop;
  return v_out;
end $$;

-- ================================================================ 3. the reply, or a person
insert into staff_alert_rules (rule, label, grp, who, tier, topic, wired, hint, sort, pref_type)
select 'missed_call_person', 'A missed caller needs a person now', 'Messages', '{admin,on_duty:cs}', 'urgent', 'messages', true,
       'A missed call or voicemail about a pickup or return today, an accident, a stuck payment, or one our reply could not reach (7573).', 163,
       (select pref_type from staff_alert_rules where rule = 'staff_unanswered')
on conflict (rule) do nothing;

create function app.missed_call_person(p_id uuid, p_urgent boolean, p_why text, p_topic text) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  m missed_call_replies;
  a phone_activity;
  t phone_threads;
  v_task uuid;
  v_line text;
begin
  select * into m from missed_call_replies where activity_id = p_id;
  select * into a from phone_activity where id = p_id;
  select * into t from phone_threads where id = m.thread_id;
  v_line := left(concat_ws(' ', case when nullif(btrim(a.voicemail_text), '') is not null then format('Voicemail: "%s".', left(btrim(a.voicemail_text), 600)) end,
    case when m.answer is not null then format('Our automatic reply: "%s".', left(m.answer, 500)) end, nullif(p_why, '') || '.'), 1400);
  select k.id into v_task from tasks k where k.dedupe_key = 'phone_missed:' || t.id and k.status = 'open' order by k.created_at desc limit 1;
  if v_task is null then
    v_task := app.raise_task(p_type => 'phone_missed_call', p_queue => 'cs', p_title => left(format('Missed call from %s', coalesce(t.name, app.phone_display(t.number))), 200),
      p_detail => 'Call back, or reply in Live chat, Texts and calls.', p_booking => coalesce(m.booking_id, t.booking_id), p_renter => t.renter_id, p_related_table => 'phone_threads', p_related_id => t.id,
      p_dedupe => 'phone_missed:' || t.id);
  end if;
  update tasks set detail = left(coalesce(detail, '') || E'\n' || v_line, 4000) where id = v_task and position(v_line in coalesce(detail, '')) = 0;
  if p_urgent then
    -- one alert a caller and subject in two hours: a later accident is told even when the pickup already was
    perform app.staff_alert('missed_call_person', 'phone_thread', t.id, concat_ws(':', 'missed', t.id, coalesce(p_topic, 'none'), floor(extract(epoch from now()) / 7200)), left(format('%s called and needs a person now', coalesce(t.name, 'A caller')), 140),
      left(concat_ws(' ', nullif(p_why, '') || '.', 'Voicemail: ' || nullif(btrim(a.voicemail_text), '')), 240),
      jsonb_build_object('path_admin', '/admin/unanswered', 'path_staff', '/staff/unanswered'));
  end if;
end $$;

-- p: id, claim (the one server_missed_call_due gave: an older run that lost the call changes nothing), answer (empty: none), how, topic, person (a person is needed), urgent, why
create function app.server_missed_call_done(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  m missed_call_replies;
  t phone_threads;
  o phone_outbox;
  v_a text := left(nullif(btrim(coalesce(p ->> 'answer', '')), ''), 1000);
  v_person boolean := coalesce((p ->> 'person')::boolean, false);
  v_urgent boolean := coalesce((p ->> 'urgent')::boolean, false);
  v_why text := left(nullif(btrim(coalesce(p ->> 'why', '')), ''), 280);
  v_when timestamptz := app.auto_reply_quiet_end(now());
  v_paused boolean := app.quo_paused();
  v_back text;
begin
  select * into m from missed_call_replies where activity_id = (p ->> 'id')::uuid and status = 'working'
     and extract(epoch from claimed_at)::text = p ->> 'claim' for update;
  if m.activity_id is null then return jsonb_build_object('ok', false); end if;
  select * into t from phone_threads where id = m.thread_id;
  if m.hold is not null then v_a := null; end if;
  if v_a is not null then
    -- the reply to the call itself still waits when the voicemail's words arrive: one text, the one that knows them
    update phone_outbox set status = 'skipped', status_reason = 'not sent: a newer reply replaces it' where id = m.outbox_id and status = 'queued';
    o := app.phone_outbox_put(t.number, v_a, 'auto_reply', p_booking => m.booking_id, p_renter => t.renter_id, p_send_after => v_when,
           p_status => case when v_paused or v_when > now() then 'queued' else 'sending' end, p_dedupe => 'missed_reply:' || m.activity_id || ':' || md5(v_a));
    -- the phone company refuses our texts for now: the same words go by email
    if o.status = 'queued' and v_paused then
      v_back := app.text_fall_back(o.id, 'texts are paused');
      select * into o from phone_outbox where id = o.id;
    end if;
    if o.id is null or (o.status in ('skipped', 'failed', 'suppressed') and coalesce(v_back, '') <> 'not sent: fell back to email') then
      v_person := true; v_urgent := v_urgent or v_paused; v_why := left(concat_ws('. ', v_why, 'Our reply could not reach them, so call them back'), 280);
    end if;
  end if;
  update missed_call_replies set status = case when v_person then 'person' when v_a is null then 'skipped' else 'sent' end, done_at = now(), how = p ->> 'how',
         topic = left(p ->> 'topic', 60), answer = case when o.status in ('sending', 'queued', 'sent') or v_back = 'not sent: fell back to email' then v_a end,
         reason = coalesce(v_why, m.hold), outbox_id = coalesce(o.id, outbox_id)
   where activity_id = m.activity_id;
  if v_person or v_a is not null then perform app.missed_call_person(m.activity_id, v_person and v_urgent, case when v_person then v_why end, p ->> 'topic'); end if;
  return jsonb_build_object('ok', true, 'send', case when o.status = 'sending' then jsonb_build_array(jsonb_build_object('id', o.id, 'to', o.to_number, 'body', o.body)) else '[]'::jsonb end);
end $$;

-- ================================================================ 4. a reply that did not go out after all
create function app.missed_call_lost(p_outbox uuid) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare m missed_call_replies;
begin
  select * into m from missed_call_replies where outbox_id = p_outbox and answer is not null for update;
  if m.activity_id is null then return; end if;
  update missed_call_replies set status = 'person', answer = null, reason = 'Our reply could not reach them' where activity_id = m.activity_id;
  perform app.missed_call_person(m.activity_id, true, 'Our reply could not reach them, so call them back', 'unreached');
exception when others then
  raise warning 'missed call reply % lost, nobody told: %', p_outbox, sqlerrm;
end $$;
-- Read at the end of the transaction: a refused text may have gone by email in it (server_phone_sent). A text put back for another try waits.
create function app.missed_call_text_lost() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if tg_table_name = 'phone_activity' then
    -- Quo took the text and the phone company did not deliver it (a landline)
    perform app.missed_call_lost(new.outbox_id);
  elsif exists (select 1 from phone_outbox o where o.id = new.id and o.status in ('failed', 'skipped', 'suppressed')
      and coalesce(o.status_reason, '') !~ '^not sent: (fell back to email|a person answered|a newer reply)') then
    perform app.missed_call_lost(new.id);
  end if;
  return null;
end $$;
create constraint trigger missed_call_text_lost after update of status on phone_outbox deferrable initially deferred
  for each row when (new.kind = 'auto_reply' and new.status in ('failed', 'skipped', 'suppressed') and old.status is distinct from new.status) execute function app.missed_call_text_lost();
create trigger missed_call_text_lost after update of status on phone_activity
  for each row when (new.outbox_id is not null and new.status in ('undelivered', 'failed') and old.status is distinct from new.status) execute function app.missed_call_text_lost();

-- a reply that waited for the morning, or for another try, is dropped once a person answered
alter function app.text_drop_reason(phone_outbox, timestamptz) rename to text_drop_reason_pre7573;
create function app.text_drop_reason(o phone_outbox, p_now timestamptz default now()) returns text
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if o.kind = 'auto_reply' and exists (select 1 from missed_call_replies m join phone_activity a on a.id = m.activity_id
       where m.outbox_id = o.id and app.missed_call_person_since(m.thread_id, a.started_at)) then
    return 'not sent: a person answered them already';
  end if;
  return app.text_drop_reason_pre7573(o, p_now);
end $$;

-- the phone job runs while one is due
alter function app.server_jobs_due() rename to server_jobs_due_pre7573;
create function app.server_jobs_due() returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  return app.server_jobs_due_pre7573() || case when app.auto_reply_on('sms') and exists (select 1 from missed_call_replies q
    where q.due_at <= now() and (q.status = 'waiting' or (q.status = 'working' and q.claimed_at < now() - interval '10 minutes'))) then '{"phone": true}'::jsonb else '{}'::jsonb end;
end $$;

create function public.server_missed_call_due(p_limit integer default 10) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.server_missed_call_due(p_limit) $$;
create function public.server_missed_call_done(p jsonb) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.server_missed_call_done(p) $$;

revoke all on function app.missed_call_booking(uuid), app.missed_call_today(bookings), app.missed_call_person_since(uuid, timestamptz), app.missed_call_queue(), app.server_missed_call_due(integer),
  app.missed_call_person(uuid, boolean, text, text), app.server_missed_call_done(jsonb), app.missed_call_lost(uuid), app.missed_call_text_lost(), app.text_drop_reason(phone_outbox, timestamptz), app.text_drop_reason_pre7573(phone_outbox, timestamptz),
  app.server_jobs_due(), app.server_jobs_due_pre7573(), public.server_missed_call_due(integer), public.server_missed_call_done(jsonb) from public, anon, authenticated;
grant execute on function app.missed_call_booking(uuid), app.missed_call_today(bookings), app.missed_call_person_since(uuid, timestamptz), app.missed_call_queue(), app.server_missed_call_due(integer),
  app.missed_call_person(uuid, boolean, text, text), app.server_missed_call_done(jsonb), app.missed_call_lost(uuid), app.missed_call_text_lost(), app.text_drop_reason(phone_outbox, timestamptz), app.text_drop_reason_pre7573(phone_outbox, timestamptz),
  app.server_jobs_due(), app.server_jobs_due_pre7573(), public.server_missed_call_due(integer), public.server_missed_call_done(jsonb) to service_role;
