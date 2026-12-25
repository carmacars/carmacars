-- 7521 (REQ-1324, REQ-1325, REQ-1327, REQ-1328): insurance calls, where the owner takes them.
-- Dec 24: "The shit I told you to implement for the insurance-related calls hasn't been implemented yet, and it's urgent."
-- Found: the claims card (7362) opened only by itself, on an open website page, when the phone system reported a call from a saved
-- number. The phone's contacts never listed an insurer, the app had no claims card, an unknown adjuster could not be saved from the
-- call, and nothing reached a person who was on the call in the Quo app. Now:
--   1. app.insurer_desk: every insurer with its adjusters, the companies with open claims first (the phone's Insurance tab);
--      app.insurer_call_card is a read of its own (insurer_card), so the card opens with no call behind it.
--   2. app.voice_contacts finds insurers and adjusters.
--   3. app.insurer_caller_save: an unknown caller becomes a company's adjuster; an adjuster may have a second number (phone2).
--   4. app.caller_live: a Quo call with an insurer that no linked staff member took shows to everyone who works insurance
--      replacements, not to Admins only.
--   6. No automatic text (the "we got your message" text, the automatic answers, the missed-call text) goes to an insurer's number,
--      and no automatic email to its people, saved or known by the company's domain. Only a person's own message does.
--   5. app.insurer_call_alert: the person on the call (else the Admins) gets one alert that opens the claims card.
-- Nothing here is ever sent to an insurer.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7521: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. an adjuster's second number
alter table insurer_adjusters add column phone2 text check (phone2 is null or length(phone2) <= 40);
comment on column insurer_adjusters.phone2 is '7521 (REQ-1327): a second number the adjuster called from, saved from a call.';

create or replace view app.insurer_lines_v as
  select app.insurer_phone_e164(p.phone) as n, i.id as insurer_id, i.name as insurer, a.id as adjuster_id, coalesce(a.name, a.email::text) as person, a.updated_at as at,
         (select max(b.pickup_at) from bookings b where b.insurer_adjuster_id = a.id) as last_rental
    from insurer_adjusters a join insurers i on i.id = a.insurer_id cross join lateral (values (a.phone), (a.phone2)) p(phone)
   where a.is_active and i.is_active and p.phone is not null
  union all
  select app.insurer_phone_e164(p.phone), i.id, i.name, null, null, i.updated_at, (select max(b.pickup_at) from bookings b where b.insurer_id = i.id)
    from insurers i cross join lateral (values (i.claims_phone), (i.billing_phone)) p(phone) where i.is_active and p.phone is not null;

create or replace view app.quo_people_v as
  select q.n, q.rank, q.kind, q.ref_id, case when q.kind in ('insurer', 'insurer_adjuster') then coalesce(app.insurer_for_number(q.n) ->> 'label', q.name) else q.name end as name,
         q.email, q.company, q.role, q.at
    from (select * from app.quo_people_pre7406_v
          union all
          select app.insurer_phone_e164(a.phone2), 3, 'insurer_adjuster', a.id, a.name || ' (' || i.name || ')', a.email::text, i.name, 'Insurance adjuster', a.updated_at
            from insurer_adjusters a join insurers i on i.id = a.insurer_id where a.phone2 is not null and a.is_active and i.is_active) q;

select pg_temp.patch_fn('app.insurer_quo_touch()'::regprocedure,
  $o$if tg_op <> 'DELETE' then perform app.quo_contact_mark(app.insurer_phone_e164(new.phone)); end if;$o$,
  $n$if tg_op <> 'DELETE' then perform app.quo_contact_mark(app.insurer_phone_e164(new.phone)); perform app.quo_contact_mark(app.insurer_phone_e164(new.phone2)); end if;$n$);
select pg_temp.patch_fn('app.insurer_quo_touch()'::regprocedure,
  $o$if tg_op <> 'INSERT' then perform app.quo_contact_mark(app.insurer_phone_e164(old.phone)); end if;$o$,
  $n$if tg_op <> 'INSERT' then perform app.quo_contact_mark(app.insurer_phone_e164(old.phone)); perform app.quo_contact_mark(app.insurer_phone_e164(old.phone2)); end if;$n$);
select pg_temp.patch_fn('app.insurer_quo_touch()'::regprocedure,
  $o$perform app.quo_contact_mark(app.insurer_phone_e164(a.phone)) from insurer_adjusters a where a.insurer_id = new.id and a.phone is not null;$o$,
  $n$perform app.quo_contact_mark(app.insurer_phone_e164(x.phone)) from insurer_adjusters a cross join lateral (values (a.phone), (a.phone2)) x(phone) where a.insurer_id = new.id and x.phone is not null;$n$);
-- only the conversations an insurer has, had or gains are looked at: reading every one took 10 seconds with 2,000 of them, inside
-- the save of one adjuster
select pg_temp.patch_fn('app.insurer_threads_resync()'::regprocedure, 'from phone_threads pt) x',
  'from phone_threads pt where pt.insurer_id is not null or pt.number in (select v.n from app.insurer_lines_v v)) x');
drop trigger insurer_adjuster_quo_touch on insurer_adjusters;
create trigger insurer_adjuster_quo_touch after insert or delete or update of name, phone, phone2, email, is_active, insurer_id on insurer_adjusters
  for each row execute function app.insurer_quo_touch();
drop trigger insurer_adjuster_threads_resync on insurer_adjusters;
create trigger insurer_adjuster_threads_resync after insert or update of name, email, phone, phone2, is_active, insurer_id on insurer_adjusters
  for each statement execute function app.insurer_threads_resync();

-- ================================================================ 2. the desk: every company to call
-- may_save: who may save an unknown caller (Admin, Finance, customer service, as insurer_adjuster_save; Sales see numbers masked)
create function app.insurer_desk(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  perform app.insurer_assert(p_by);
  return (
    with claims as materialized (
      select b.insurer_id, b.insurer_adjuster_id
        from jsonb_array_elements(app.insurer_rentals_json(p_by, '{"limit": 500}') -> 'rows') e join bookings b on b.id = (e ->> 'booking_id')::uuid
       where e ->> 'stage' not in ('paid', 'written_off'))
    select jsonb_build_object('may_save', app.insurer_invoices_may(p_by), 'insurers', coalesce(
             jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'phone', app.insurer_phone_e164(x.claims_phone), 'shown', nullif(btrim(x.claims_phone), ''),
               'email', x.claims_email, 'open_claims', x.n, 'last_contact_at', x.last_contact_at,
               'adjusters', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', coalesce(a.name, a.email), 'phone', app.insurer_phone_e164(a.phone), 'shown', nullif(btrim(a.phone), ''),
                                        'phone2', app.insurer_phone_e164(a.phone2), 'email', a.email, 'open_claims', (select count(*) from claims c where c.insurer_adjuster_id = a.id))
                                        order by lower(coalesce(a.name, a.email)))
                                       from insurer_adjusters a where a.insurer_id = x.id and a.is_active), '[]'::jsonb))
             order by x.n > 0 desc, lower(regexp_replace(x.name, '^the\s+', '', 'i'))), '[]'::jsonb))
      from (select i.*, (select count(*) from claims c where c.insurer_id = i.id) as n from insurers i where i.is_active) x);
end $$;

-- ================================================================ 3. an unknown caller is an insurance company
-- p: thread_id (the call's conversation), insurer_id, and adjuster_id (somebody saved) or name (somebody new; none: the claims desk)
create function app.insurer_caller_save(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  t phone_threads;
  i insurers;
  a insurer_adjusters;
  v_name text := left(nullif(btrim(coalesce(p ->> 'name', '')), ''), 200);
begin
  perform app.insurer_assert(p_by);
  -- the same people who keep the adjusters: Sales see an unknown caller's number masked, and saving it here would show it
  if not app.insurer_invoices_may(p_by) then raise exception 'An Admin, customer service or Finance saves an insurance company''s number' using errcode = '42501'; end if;
  select * into t from phone_threads where id = nullif(p ->> 'thread_id', '')::uuid for update;
  if t.id is null then raise exception 'The call was not found' using errcode = 'P0002'; end if;
  if t.insurer_id is not null then raise exception 'This number is saved already: %', t.name using errcode = '23514'; end if;
  if t.match_kind <> 'unknown' then raise exception 'This number belongs to %, not an insurance company', coalesce(t.name, 'a person on file') using errcode = '23514'; end if;
  select * into i from insurers where id = nullif(p ->> 'insurer_id', '')::uuid and is_active;
  if i.id is null then raise exception 'Choose the insurance company' using errcode = '22023'; end if;
  if nullif(p ->> 'adjuster_id', '') is not null then
    select * into a from insurer_adjusters where id = (p ->> 'adjuster_id')::uuid and insurer_id = i.id and is_active for update;
    if a.id is null then raise exception 'That adjuster is not with %', i.name using errcode = '22023'; end if;
  else
    -- somebody already saved under that name; no name: the company's claims desk with room for a number
    select * into a from insurer_adjusters x where x.insurer_id = i.id and x.is_active
       and case when v_name is null then x.name ~ '^Claims desk( [0-9]+)?$' and (nullif(btrim(coalesce(x.phone, '')), '') is null or x.phone2 is null) else lower(btrim(x.name)) = lower(v_name) end
     order by x.created_at limit 1 for update;
    if a.id is null and v_name is null then
      select 'Claims desk' || case when count(*) > 0 then ' ' || count(*) + 1 else '' end into v_name from insurer_adjusters x where x.insurer_id = i.id and x.name ~ '^Claims desk( [0-9]+)?$';
    end if;
  end if;
  if a.id is null then
    insert into insurer_adjusters (insurer_id, name, phone, created_by) values (i.id, v_name, t.number, p_by) returning * into a;
  elsif nullif(btrim(coalesce(a.phone, '')), '') is null then
    update insurer_adjusters set phone = t.number where id = a.id;
  elsif nullif(btrim(coalesce(a.phone2, '')), '') is not null then
    raise exception '% has two numbers saved already. Change one on the company''s page first', a.name using errcode = '23514';
  else
    update insurer_adjusters set phone2 = t.number where id = a.id;
  end if;
  -- the calls and texts already in this conversation join the company's profile
  perform app.insurer_log_contact(i.id, a.id, x.booking_id, x.kind, app.insurer_phone_line(x), x.id, true, null, x.started_at)
     from phone_activity x where x.thread_id = t.id and x.kind in ('call', 'text') and x.started_at > now() - interval '180 days';
  return jsonb_build_object('ok', true, 'insurer_id', i.id, 'adjuster_id', a.id, 'message', 'Saved. Calls from this number open the claims.');
end $$;

-- the second number is changed or removed with the rest
select pg_temp.patch_fn('app.insurer_adjuster_save(uuid, jsonb)'::regprocedure, 'phone = nullif(btrim(coalesce(p ->> ''phone'', '''')), ''''),
',
  'phone = nullif(btrim(coalesce(p ->> ''phone'', '''')), ''''), phone2 = case when p ? ''phone2'' then nullif(btrim(p ->> ''phone2''), '''') else phone2 end,
');

select pg_temp.patch_fn('app.insurer_adjusters_read(uuid, jsonb)'::regprocedure, '''phone'', a.phone,', '''phone'', a.phone, ''phone2'', a.phone2,');

-- ================================================================ 4. the pop-up: an insurer's Quo call nobody linked took
select pg_temp.patch_fn('app.caller_live_pre7362(uuid, jsonb)'::regprocedure,
  'and (v_admin or a.sent_by = p_by',
  'and (v_admin or a.sent_by = p_by
                -- 7521 (REQ-1324): a call with an insurance company that no linked staff member took: everyone who works insurance replacements
                or (t.insurer_id is not null and a.sent_by is null and v_insurance
                    and not exists (select 1 from staff_profiles oq where oq.quo_user_id = a.quo_user_id and oq.user_id <> p_by))');
select pg_temp.patch_fn('app.caller_live_pre7362(uuid, jsonb)'::regprocedure,
  'v_sales boolean := app.user_sales_only(p_by);',
  'v_sales boolean := app.user_sales_only(p_by);
  v_insurance boolean := app.insurer_rentals_may(p_by);');

-- ================================================================ 5. the phone's contacts
select pg_temp.patch_fn('app.voice_contacts(uuid, jsonb)'::regprocedure,
  '    -- a search: leads (Sales: their own only)',
  '    -- 7521 (REQ-1324): a search: insurance companies and their adjusters (never masked: a company''s line is public)
    select i.label, i.n, null::uuid, null::uuid, now(), 0 from (
      select v.n, app.insurer_for_number(v.n) ->> ''label'' as label from (
        select distinct lv.n from app.insurer_lines_v lv
         where q is not null and lv.n is not null
           -- the start of a word ("ran" is Randy, not every "insurance"), four at most: people keep the rest of the list
           and ('' '' || lv.insurer ilike ''% '' || substr(v_like, 2) or '' '' || lv.person ilike ''% '' || substr(v_like, 2) or (length(d) >= 3 and regexp_replace(lv.n, ''[^0-9]'', '''', ''g'') like ''%'' || d || ''%''))) v order by 2 limit 4) i
     where app.insurer_rentals_may(p_user)
    union all
    -- a search: leads (Sales: their own only)');
select pg_temp.patch_fn('app.voice_contacts(uuid, jsonb)'::regprocedure,
  '(v_sales and not app.phone_unlocked_for(p_user, f.number)) as masked', '(f.k > 0 and v_sales and not app.phone_unlocked_for(p_user, f.number)) as masked');

-- ================================================================ 6. the alert that opens the claims card
insert into staff_alert_rules (rule, label, grp, who, tier, topic, wired, hint, sort, pref_type) values
  ('insurer_on_call', 'You are on the phone with an insurance company', 'Bookings', '{assigned}', 'urgent', 'alerts', true,
   'Opens the company''s active claims, to take notes during the call. One a call, to the person on it.', 60, 'staff_bookings'),
  ('insurer_on_call_admin', 'A call with an insurance company', 'Bookings', '{admin}', 'urgent', 'alerts', true,
   'The same, to the Admins, when the call is not on a linked staff member''s Quo account.', 61, 'staff_bookings')
on conflict (rule) do nothing;

create function app.insurer_call_alert() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a phone_activity;
  t phone_threads;
  v_who uuid;
  v_label text;
  v_q text;
begin
  select * into a from phone_activity where id = new.id;
  if a.id is null or new.kind <> 'call' or new.quo_id is null or a.ended_at is not null or a.missed or new.started_at < now() - interval '10 minutes' then return null; end if;
  select * into t from phone_threads where id = new.thread_id;
  if t.insurer_id is null then return null; end if;
  begin
    select sp.user_id into v_who from staff_profiles sp join users u on u.id = sp.user_id and u.status = 'active'
     where sp.is_active and app.insurer_rentals_may(sp.user_id) and (sp.user_id = a.sent_by or (a.quo_user_id is not null and sp.quo_user_id = a.quo_user_id))
     order by (sp.user_id = a.sent_by) desc nulls last limit 1;
    -- an answer that names nobody new, or an Admin the first alert reached already: no second alert
    if tg_op = 'UPDATE' and (v_who is null or app.user_is_admin(v_who)) then return null; end if;
    v_label := coalesce(app.insurer_for_number(t.number) ->> 'label', t.name, 'an insurance company');
    v_q := '?insurer_call=' || t.insurer_id || coalesce('.' || t.adjuster_id, '');
    perform app.staff_alert(case when v_who is null then 'insurer_on_call_admin' else 'insurer_on_call' end, 'phone_activity', new.id, coalesce(v_who::text, 'admins'),
      left('On the phone with ' || v_label, 140), 'Tap to open their active claims and take notes.',
      jsonb_build_object('path_admin', '/admin/insurance-replacements' || v_q, 'path_staff', '/staff/insurance-replacements' || v_q, 'assigned_to', v_who));
  exception when others then raise warning 'insurer call alert not sent for %: %', new.id, sqlerrm;
  end;
  return null;
end $$;
-- at commit: the row of a call reported only when it was over gets its end in the same transaction, and must not alert
create constraint trigger insurer_call_alert after insert or update of quo_user_id, sent_by on phone_activity
  deferrable initially deferred for each row execute function app.insurer_call_alert();

-- ================================================================ 7. nothing automatic to an insurer
select pg_temp.patch_fn('app.phone_outbox_put(text, text, text, uuid, uuid, text, uuid, text, timestamptz, text, uuid)'::regprocedure,
  '  return app.phone_outbox_put_pre6397(',
  '  -- 7521: a text to an insurance company is a person''s own (p_by); nothing automatic goes there
  if p_by is null and app.insurer_for_number(p_number) is not null then return null; end if;
  return app.phone_outbox_put_pre6397(');
-- the people of an insurer by email: a saved address, or the company's own domain
create function app.insurer_sender(p_channel text, p_sender text) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case p_channel when 'sms' then app.insurer_for_number(p_sender) is not null
                        when 'email' then app.insurer_for_address(p_sender) is not null or (select x.insurer_id from app.insurer_for_email(p_sender, null, null, false) x) is not null
                        else false end
$$;
select pg_temp.patch_fn('app.inbound_ack(jsonb)'::regprocedure, '  if v_channel = ''sms'' then',
  '  if app.insurer_sender(v_channel, case v_channel when ''email'' then app.capture_clean_email(v_sender) else v_sender end) then return jsonb_build_object(''sent'', false, ''answer'', false, ''why'', ''an insurance company''); end if;
  if v_channel = ''sms'' then');
select pg_temp.patch_fn('public.server_auto_reply_gate(jsonb)'::regprocedure, '  if (select count(*) from auto_replies a',
  '  if app.insurer_sender(v_channel, case v_channel when ''email'' then app.capture_clean_email(v_sender) else v_sender end) then return no || jsonb_build_object(''reason'', ''an insurance company''); end if;
  if (select count(*) from auto_replies a');
-- a company's name alone is taken for its email domain (square.com for Square One) only when we have dealt with it; the name with
-- "insurance" after it always is
select pg_temp.patch_fn('app.insurer_for_email(text, text, uuid, boolean)'::regprocedure,
  'and split_part(v_domain, ''.'', 1) in (lower(split_part(i.name, '' '', 1)), lower(split_part(i.name, '' '', 1)) || ''insurance'')',
  'and (split_part(v_domain, ''.'', 1) = lower(split_part(i.name, '' '', 1)) || ''insurance''
                   or (split_part(v_domain, ''.'', 1) = lower(split_part(i.name, '' '', 1)) and exists (select 1 from bookings b where b.insurer_id = i.id)))');

-- ================================================================ 8. the door
create function pg_temp.door_add(p_branch text) returns void
language plpgsql as $f$
declare d text := pg_get_functiondef('app.door(uuid, text, text, text, jsonb)'::regprocedure);
begin
  if position(E'AS $function$\nbegin\n' in d) = 0 then raise exception 'app.door does not start with begin: add the branch by hand'; end if;
  execute replace(d, E'AS $function$\nbegin\n', E'AS $function$\nbegin\n' || p_branch);
end $f$;
select pg_temp.door_add($b$  if (p_call in ('admin_read', 'va_read', 'ops_read') and p_name in ('insurer_desk', 'insurer_card'))
     or (p_call in ('admin_do', 'va_do', 'ops_do') and p_name = 'insurer_caller_save') then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return case p_name
      when 'insurer_desk' then app.insurer_desk(p_user, coalesce(p, '{}'::jsonb) - '_va')
      when 'insurer_card' then app.insurer_call_card(p_user, nullif(p ->> 'insurer_id', '')::uuid, nullif(p ->> 'adjuster_id', '')::uuid)
      else app.insurer_caller_save(p_user, coalesce(p, '{}'::jsonb) - '_va') end;
  end if;
$b$);

revoke all on function app.insurer_sender(text, text), app.insurer_desk(uuid, jsonb), app.insurer_caller_save(uuid, jsonb), app.insurer_call_alert() from public, anon, authenticated;
grant execute on function app.insurer_sender(text, text), app.insurer_desk(uuid, jsonb), app.insurer_caller_save(uuid, jsonb), app.insurer_call_alert() to service_role;
