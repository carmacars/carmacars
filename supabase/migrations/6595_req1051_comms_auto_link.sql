-- 6595 (REQ-1051, owner Dec 12 2026): calls, texts and emails tie themselves to their booking, going forward and back.
-- The owner (REQ-999, Dec 11): "make sure all of the QUO messages and calls, and possibly emails as well, are connected to
-- bookings". 6394 ties a number when its call or text arrives, but a number first heard from before the person was on the
-- site (a renter who signs up later, a sign-in phone that is not the renter's mobile) stayed "unknown" for good, calls and
-- texts made before a booking existed never got one, and the Unmatched list was full of numbers that are not customers.
--   1. app.phone_match also finds a renter by the phone they sign in with (users.phone), not only renters.mobile.
--   2. app.comms_booking_at: the booking a call, text or email of a renter falls in by date (from 3 days before the
--      request or the pickup, whichever is first, to 7 days after the return; a live booking before an expired or cancelled one, then the nearest pickup).
--   3. app.job_comms_relink (every 15 minutes, and once now for the past): re-matches unknown and lead numbers that now
--      belong to a renter, owner or staff member; ties an unknown number to the one renter whose name is the Quo contact
--      name; gives each call, text and email of a renter the booking it falls in; ties an insurer adjuster's calls and
--      texts to the insurer rental; ties emails whose sender is now a renter or owner. Never changes what staff linked.
--   4. The Unmatched list leaves out job applicants (they are on the hiring pages; owner applicants are owners already), toll-free business
--      numbers, numbers that only ever got a sign-in code, and conversations whose calls or texts are already on a booking.
--      list_unmatched_comms with id gives that conversation's calls and texts, so staff and the connector can read it
--      before tying it.
set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

-- ================================================================ 1. a renter by their sign-in phone
alter function app.phone_match(text) rename to phone_match_pre6595;
create function app.phone_match(p_number text) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  m jsonb := app.phone_match_pre6595(p_number);
  n text := app.phone_e164(p_number);
  v_r uuid;
  v_name text;
begin
  if n is null or m ->> 'kind' not in ('unknown', 'lead') then return m; end if;
  select r.id, r.legal_name into v_r, v_name from renters r join users u on u.id = r.user_id
   where app.phone_e164(u.phone) = n and r.merged_into is null
   order by r.created_at desc limit 1;
  if v_r is null then return m; end if;
  return m || jsonb_build_object('kind', 'renter', 'renter_id', v_r, 'name', coalesce(v_name, m ->> 'name'),
    'booking_id', app.phone_current_booking(v_r));
end $$;
select pg_temp.copy_grants('app.phone_match(text)'::regprocedure, 'app.phone_match_pre6595(text)'::regprocedure);
revoke all on function app.phone_match_pre6595(text) from public, anon, authenticated;

-- ================================================================ 2. the booking a moment falls in
create function app.comms_booking_at(p_renter uuid, p_at timestamptz) returns uuid
language sql stable security definer set search_path = public, app, pg_temp as $$
  select b.id from bookings b
   where b.renter_id = p_renter and p_renter is not null and p_at is not null
     and p_at >= least(b.requested_at, b.pickup_at) - interval '3 days' and p_at <= b.return_at + interval '7 days'
   order by (p_at between b.pickup_at and b.return_at) desc, (b.status in ('tentative', 'expired', 'declined', 'cancelled', 'no_show')),
            abs(extract(epoch from (p_at - b.pickup_at)))
   limit 1
$$;
revoke all on function app.comms_booking_at(uuid, timestamptz) from public, anon, authenticated;
grant execute on function app.comms_booking_at(uuid, timestamptz) to service_role;

-- ================================================================ 3. the job
-- an email tied by the claim number it names (step g)
alter table inbound_emails drop constraint inbound_emails_match_how_check;
alter table inbound_emails add constraint inbound_emails_match_how_check check (match_how in ('booking_number', 'renter_email', 'owner_email', 'staff', 'claim_number'));

create function app.job_comms_relink(p_now timestamptz default now(), p_days integer default 30) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_since timestamptz := p_now - make_interval(days => least(greatest(coalesce(p_days, 30), 1), 400));
  t record;
  e record;
  v_r uuid;
  v_o uuid;
  v_n integer;
  n_rematch integer := 0;
  n_name integer := 0;
  n_calls integer := 0;
  n_adjuster integer := 0;
  n_claim integer := 0;
  n_emails integer := 0;
begin
  -- a. numbers heard before their person was on the site: only numbers now on someone are re-matched (one pass over the
  --    people, not one a conversation)
  create temp table if not exists tmp_known_numbers (n text primary key) on commit drop;
  truncate tmp_known_numbers;
  insert into tmp_known_numbers
  select distinct x.n from (
    select app.phone_e164(r.mobile) n from renters r where r.mobile is not null
    union all select app.phone_e164(u.phone) from users u where u.phone is not null
    union all select app.phone_e164(d.mobile) from drivers d where d.is_account_holder and d.mobile is not null
    union all select app.phone_e164(o.phone) from owners o where o.phone is not null
    union all select app.phone_e164(p.phone) from partners p where p.phone is not null) x
  where x.n is not null
  on conflict do nothing;
  for t in select pt.number from phone_threads pt join tmp_known_numbers k on k.n = pt.number
            where not pt.manual and pt.renter_id is null and pt.owner_id is null and pt.staff_user_id is null
              and pt.match_kind in ('unknown', 'lead') loop
    if app.phone_match(t.number) ->> 'kind' in ('staff', 'renter', 'owner') then
      perform app.phone_thread_for(t.number);
      n_rematch := n_rematch + 1;
    end if;
  end loop;

  -- b. an unknown number whose Quo contact name is exactly one renter's name
  for t in select pt.id, pt.name from phone_threads pt
            where not pt.manual and pt.match_kind = 'unknown' and pt.renter_id is null and pt.owner_id is null
              and pt.staff_user_id is null and btrim(coalesce(pt.name, '')) ~ '\S+\s+\S+' and pt.last_at >= v_since loop
    select min(r.id::text)::uuid, count(*) into v_r, v_n from renters r
     where lower(btrim(r.legal_name)) = lower(btrim(t.name)) and r.merged_into is null;
    -- a second sign: one of this number's calls or texts falls in one of that renter's bookings
    if v_n = 1 and exists (select 1 from phone_activity a where a.thread_id = t.id and app.comms_booking_at(v_r, a.started_at) is not null) then
      update phone_threads set renter_id = v_r, match_kind = 'renter', manual = true, linked_at = p_now,
             booking_id = app.phone_current_booking(v_r)
       where id = t.id and not manual;
      insert into audit_log (action, entity_table, entity_id, after)
      values ('comms_auto_link', 'phone_threads', t.id::text, jsonb_build_object('renter_id', v_r, 'how', 'quo_contact_name'));
      n_name := n_name + 1;
    end if;
  end loop;

  -- c. calls and texts follow their conversation's person
  update phone_activity a set renter_id = pt.renter_id, owner_id = pt.owner_id
    from phone_threads pt
   where a.thread_id = pt.id and a.renter_id is null and a.owner_id is null and a.started_at >= v_since
     and (pt.renter_id is not null or pt.owner_id is not null);

  -- d. each call and text of a renter gets the booking it falls in
  update phone_activity a set booking_id = x.b
    from (select a2.id, app.comms_booking_at(a2.renter_id, a2.started_at) b from phone_activity a2
           where a2.booking_id is null and a2.renter_id is not null and a2.started_at >= v_since) x
   where a.id = x.id and x.b is not null and a.booking_id is null;
  get diagnostics n_calls = row_count;

  -- e. an insurer adjuster's calls and texts go on the insurer rental (the number stays on no renter)
  create temp table if not exists tmp_adjuster_numbers (n text, booking_id uuid, from_at timestamptz, to_at timestamptz, pickup_at timestamptz) on commit drop;
  truncate tmp_adjuster_numbers;
  insert into tmp_adjuster_numbers
  select app.phone_e164(b.insurer_adjuster_phone), b.id, least(b.requested_at, b.pickup_at) - interval '7 days', b.return_at + interval '30 days', b.pickup_at
    from bookings b where nullif(b.insurer_adjuster_phone, '') is not null and b.return_at >= v_since;
  update phone_activity a set booking_id = x.b
    from (select a2.id, (select j.booking_id from tmp_adjuster_numbers j
                          where j.n = pt.number and a2.started_at between j.from_at and j.to_at
                          order by (a2.started_at between j.pickup_at and j.to_at - interval '30 days') desc, abs(extract(epoch from (a2.started_at - j.pickup_at))) limit 1) b
            from phone_activity a2 join phone_threads pt on pt.id = a2.thread_id
           where a2.booking_id is null and a2.started_at >= v_since
             and pt.renter_id is null and pt.owner_id is null and pt.staff_user_id is null
             and pt.number in (select j.n from tmp_adjuster_numbers j)) x
   where a.id = x.id and x.b is not null and a.booking_id is null;
  get diagnostics n_adjuster = row_count;

  -- f. emails: a sender who is now a renter or owner; a renter's email gets the booking it falls in
  for e in select ie.id, ie.from_address, ie.received_at, ie.renter_id from inbound_emails ie
            where not ie.automated and ie.owner_id is null and ie.received_at >= v_since and ie.booking_id is null and ie.match_how is distinct from 'staff'
              and not exists (select 1 from comms_reviewed c where c.kind = 'email' and c.item_id = ie.id) loop
    v_r := coalesce(e.renter_id, app.comms_renter(e.from_address, null));
    if v_r is not null then
      update inbound_emails set renter_id = v_r, owner_id = null, match_how = coalesce(match_how, 'renter_email'),
             booking_id = coalesce(app.comms_booking_at(v_r, e.received_at), app.phone_current_booking(v_r))
       where id = e.id and owner_id is null and match_how is distinct from 'staff' and (renter_id is distinct from v_r or booking_id is null);
      n_emails := n_emails + 1;
    elsif e.renter_id is null then
      select o.id into v_o from owners o left join users u on u.id = o.user_id
       where lower(o.email) = lower(e.from_address) or lower(u.email) = lower(e.from_address) order by o.created_at limit 1;
      if v_o is not null then
        update inbound_emails set owner_id = v_o, match_how = 'owner_email' where id = e.id and owner_id is null and renter_id is null and match_how is distinct from 'staff';
        if found then n_emails := n_emails + 1; end if;
      end if;
    end if;
  end loop;

  -- g. an insurer's email names the claim of an insurer rental (its claim number, 6 letters or digits or more, as a whole word in
  --    the subject or the text; spaces and dashes inside it may differ): the email goes on that booking
  update inbound_emails ie set booking_id = x.b, match_how = 'claim_number'
    from (select ie2.id, (select b.id from bookings b
                           where length(regexp_replace(coalesce(b.insurer_claim_number, ''), '[^A-Za-z0-9]', '', 'g')) >= 6
                             and coalesce(ie2.subject, '') || ' ' || left(coalesce(ie2.body, ''), 20000)
                                 ~* ('(^|[^A-Za-z0-9])' || regexp_replace(regexp_replace(b.insurer_claim_number, '[^A-Za-z0-9]', '', 'g'), '(.)(?!$)', '\1[ -]?', 'g') || '($|[^A-Za-z0-9])')
                           order by abs(extract(epoch from (ie2.received_at - b.pickup_at))) limit 1) b
            from inbound_emails ie2
           where ie2.booking_id is null and ie2.renter_id is null and ie2.owner_id is null and not ie2.automated and ie2.received_at >= v_since
             and ie2.match_how is distinct from 'staff'
             and not exists (select 1 from comms_reviewed c where c.kind = 'email' and c.item_id = ie2.id)) x
   where ie.id = x.id and x.b is not null and ie.booking_id is null and ie.match_how is distinct from 'staff';
  get diagnostics n_claim = row_count;

  return jsonb_build_object('rematched', n_rematch, 'by_name', n_name, 'calls_texts', n_calls, 'adjuster', n_adjuster, 'emails', n_emails, 'claim_emails', n_claim);
end $$;
revoke all on function app.job_comms_relink(timestamptz, integer) from public, anon, authenticated;
grant execute on function app.job_comms_relink(timestamptz, integer) to service_role;

-- ================================================================ 4. the Unmatched list, and one conversation of it
create or replace function app.comms_unmatched(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_days integer := least(greatest(coalesce(nullif(p ->> 'days', '')::integer, 30), 1), 90);
  v_since timestamptz := now() - make_interval(days => v_days);
  v_id uuid := case when p ->> 'id' ~* '^[0-9a-f-]{36}$' then (p ->> 'id')::uuid end;
  t phone_threads;
begin
  perform app.assert_phone_staff(p_by);
  if nullif(p ->> 'id', '') is not null then
    select * into t from phone_threads where id = v_id;
    if t.id is null then raise exception 'That conversation is no longer kept' using errcode = 'P0002'; end if;
    return jsonb_build_object('id', t.id, 'number', t.number, 'name', t.name, 'match_kind', t.match_kind,
      'booking_number', (select b.booking_number from bookings b where b.id = t.booking_id),
      'items', coalesce((select jsonb_agg(x.j order by x.at desc) from (
        select a.started_at at, jsonb_build_object('id', a.id, 'kind', a.kind, 'direction', a.direction, 'at', a.started_at,
                 'duration_seconds', a.duration_seconds, 'missed', a.missed,
                 'body', app.comms_redact(left(a.body, 1000)), 'voicemail', app.comms_redact(left(a.voicemail_text, 1000)),
                 'summary', app.comms_redact(left(coalesce(a.ai_summary, a.quo_summary::text), 1000)),
                 'booking_number', (select b.booking_number from bookings b where b.id = a.booking_id)) j
          from phone_activity a where a.thread_id = t.id order by a.started_at desc limit 200) x), '[]'::jsonb));
  end if;
  return jsonb_build_object('days', v_days,
    'threads', coalesce((select jsonb_agg(x.j order by x.at desc) from (
      select t2.last_at at, jsonb_build_object('id', t2.id, 'number', t2.number, 'name', t2.name, 'last_at', t2.last_at,
               'last_direction', t2.last_direction, 'preview', app.comms_redact(left(t2.last_preview, 200)),
               'calls', (select count(*) from phone_activity a where a.thread_id = t2.id and a.kind = 'call' and a.started_at >= v_since),
               'texts', (select count(*) from phone_activity a where a.thread_id = t2.id and a.kind = 'text' and a.started_at >= v_since)) j
        from phone_threads t2
       where t2.match_kind = 'unknown' and t2.renter_id is null and t2.owner_id is null and t2.lead_id is null and t2.staff_user_id is null
         and t2.booking_id is null and not coalesce(t2.automated, false) and t2.last_at >= v_since
         and not exists (select 1 from comms_reviewed c where c.kind = 'thread' and c.item_id = t2.id)
         -- 6595: not a customer to tie
         and t2.number !~ '^\+18(00|33|44|55|66|77|88)'
         and not exists (select 1 from phone_activity a where a.thread_id = t2.id and a.booking_id is not null)
         and t2.number not in (select app.phone_e164(j.phone) from job_applications j where j.phone is not null and app.phone_e164(j.phone) is not null)
         and exists (select 1 from phone_activity a where a.thread_id = t2.id
                      and (a.direction = 'in' or a.kind = 'call' or not app.sender_is_automated(null, a.body)))
       order by t2.last_at desc limit 200) x), '[]'::jsonb),
    'emails', coalesce((select jsonb_agg(x.j order by x.at desc) from (
      select e.received_at at, jsonb_build_object('id', e.id, 'from', e.from_address, 'name', e.from_name, 'to', e.to_address,
               'subject', e.subject, 'preview', left(e.body, 300), 'received_at', e.received_at) j
        from inbound_emails e
       where e.renter_id is null and e.owner_id is null and e.booking_id is null and not e.automated and e.received_at >= v_since
         and not exists (select 1 from comms_reviewed c where c.kind = 'email' and c.item_id = e.id)
         -- hiring mail (job boards' reply relays, applicants) and staff are not customers (Dec 12 backfill: 81 of 147 were Indeed)
         and split_part(lower(e.from_address), '@', 2) not in ('indeedemail.com', 'indeed.com')
         and lower(e.from_address) not in (select lower(j.email) from job_applications j where j.email is not null)
         and lower(e.from_address) not in (select lower(u.email) from users u join user_roles r on r.user_id = u.id
                                          where r.role in ('admin', 'va', 'field') and u.email is not null)
       order by e.received_at desc limit 200) x), '[]'::jsonb));
end $$;

-- ================================================================ 5. every 15 minutes, and the past now
do $$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then return; end if;
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise warning 'pg_cron could not be created in this database (%): the comms relink job is not scheduled', sqlerrm;
    return;
  end;
  perform cron.schedule('carmacars-req1051-comms-relink', '7,22,37,52 * * * *', $q$select app.job_comms_relink()$q$);
end $$;

select app.job_comms_relink(now(), 400);
