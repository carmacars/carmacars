-- 7403: REQ-1053, the date search under 1.5 s and the Messages list under 1 s (live Dec 22: 2.7 s for 168 cars; 1.16 s Admin, 1.10 to 1.23 s Sales).
-- 1. app.settings() returns all of program_settings (over 1,000 columns, 0.3 to 0.4 ms a read), and the price of one car read it about 8 times.
--    app.settings_now() is the same row, written so that Postgres reads only the columns asked for (0.01 ms). The AI and email limits that
--    app.settings() works out from usage_services are not in it: code that needs those keeps app.settings().
-- 2. A function in language sql is planned again on every call from another function. The small ones asked once or more per car keep their plan now.
-- 3. The Messages list asked who may read a conversation once per message, and planned its one-line summary again for every conversation.
-- No price, fee, availability or row changes: compared on every seeded car, 3,688 results and 3,672 message items, before and after.

create function app.settings_now() returns setof program_settings
language sql stable as $$
  select p.* from public.program_settings p where p.effective_from <= (now() at time zone 'America/Toronto')::date order by p.effective_from desc limit 1
$$;
revoke all on function app.settings_now() from public, anon, authenticated;
grant execute on function app.settings_now() to service_role;
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7403: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.delivery_fee(uuid, text, jsonb)', '  s program_settings := app.settings();', '  s record;');
select pg_temp.patch_fn('app.delivery_fee(uuid, text, jsonb)', '    return jsonb_build_object(''kind'', v_kind, ''fee_cents'', 0);
  end if;', '    return jsonb_build_object(''kind'', v_kind, ''fee_cents'', 0);
  end if;
  select x.company_latitude, x.company_longitude, x.delivery_base_cents, x.delivery_included_km, x.delivery_max_cents, x.delivery_min_cents,
         x.delivery_per_km_cents, x.delivery_road_factor, x.delivery_round_cents into s from app.settings_now() x;   -- 7403: only what is used');
select pg_temp.patch_fn('app.price_quote_pre1202(uuid, timestamptz, timestamptz, jsonb)', '  v_set program_settings := app.settings();', '  v_set record;');
select pg_temp.patch_fn('app.max_rental_days_now()', 'from app.settings() s', 'from app.settings_now() s');
select pg_temp.patch_fn('app.rentalcover_check_pre5820(uuid)', 'from app.settings() s,', 'from app.settings_now() s,');
select pg_temp.patch_fn('app.price_quote(uuid, timestamptz, timestamptz, jsonb)', '(app.settings()).hst_bps', '(select x.hst_bps from app.settings_now() x)');
select pg_temp.patch_fn('app.price_quote_pre1202(uuid, timestamptz, timestamptz, jsonb)', 'begin
  select * into v from vehicles where id = p_vehicle;', 'begin
  select x.deposit_hold_max_days, x.hst_bps, x.max_additional_drivers, x.max_baby_seats, x.min_renter_age, x.non_refundable_discount_bps, x.standard_min_age
    into v_set from app.settings_now() x;   -- 7403: only what is used
  select * into v from vehicles where id = p_vehicle;');
select pg_temp.patch_fn('app.turnaround_minutes(uuid)', '(app.settings()).turnaround_buffer_minutes', '(select x.turnaround_buffer_minutes from app.settings_now() x)');
select pg_temp.patch_fn('app.unpaid_hold_until(bookings)', '(app.settings()).offer_unpaid_hold_minutes', '(select x.offer_unpaid_hold_minutes from app.settings_now() x)');
-- a function in language sql is planned again on every call from another function; in plpgsql its plan is kept. The query is not changed.
create function pg_temp.keep_plan(p_sig regprocedure) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig); v_src text; v_lang text; v_set boolean;
begin
  select p.prosrc, l.lanname, p.proretset into v_src, v_lang, v_set from pg_proc p join pg_language l on l.oid = p.prolang where p.oid = p_sig;
  if v_lang <> 'sql' or v_set then raise exception '7403: % is not a one value sql function', p_sig; end if;
  d := replace(d, E'\n LANGUAGE sql\n', E'\n LANGUAGE plpgsql\n');
  d := replace(d, '$function$' || v_src || '$function$', E'$function$\nbegin\n  return (' || rtrim(btrim(v_src, E' \n'), ';') || E'\n  );\nend $function$');
  execute d;
end $$;
select pg_temp.keep_plan(f) from unnest(array['app.rentalcover_check_pre5820(uuid)', 'app.max_rental_days_now()', 'app.car_out_blocker(uuid, uuid)',
  'app.turnaround_minutes(uuid)', 'app.vehicle_cover_value(uuid)', 'app.vehicle_in_classes(uuid, text[])', 'app.unpaid_hold_until(bookings)']::regprocedure[]) f;

-- the Messages list: who may read a conversation is asked once per conversation, not once per message (the check was pushed below the union)
select pg_temp.patch_fn('app.msg_list_rows(uuid, text)', '  with keys as (', '  with keys as materialized (');
-- a conversation's items: the sender's name, file and booking number are looked up only for the items returned, not for every message before
-- the limit, and the list asks only for the last sender's name. Same columns, same rows, same order.
create function app.msg_items_raw(p_convo text, p_n integer)
returns table (id text, dir text, channel text, body text, subject text, at timestamptz, by text, by_id uuid, status text, file_id uuid, booking_id uuid, name_of uuid, message_id uuid)
language plpgsql stable security definer set search_path = public, app, pg_temp set plan_cache_mode = force_generic_plan as $$
#variable_conflict use_column
declare
  k text := split_part(p_convo, ':', 1);
  v_id uuid := nullif(split_part(p_convo, ':', 2), '')::uuid;
begin
  return query
  -- emails, portal messages and WhatsApp of a renter or an owner
  select 'm' || m.id::text, case when m.direction = 'inbound' then 'in' else 'out' end, m.channel, m.body, m.subject, m.occurred_at,
         null::text, m.sent_by, m.status,
         null::uuid, m.booking_id, case when m.direction = 'inbound' then null else m.sent_by end, m.id
    from messages m
   where ((k = 'r' and m.renter_id = v_id) or (k = 'o' and m.owner_id = v_id and m.renter_id is null))
     and m.channel in ('email', 'portal', 'whatsapp') and m.related_table is distinct from 'tasks' and coalesce(m.template_code, '') <> 'T7'
  union all
  -- REQ-982 (7052): an email the person sent to our inboxes, tied to them (6394), never an automatic one
  select 'e' || e.id::text, 'in', 'email', e.body, e.subject, e.received_at, null::text, null::uuid, null::text, null::uuid,
         e.booking_id, null::uuid, null
    from inbound_emails e
   where not e.automated and ((k = 'r' and e.renter_id = v_id) or (k = 'o' and e.owner_id = v_id and e.renter_id is null))
  union all
  -- texts and calls
  select 't' || a.id::text, case when a.direction = 'in' then 'in' else 'out' end, case when a.kind = 'call' then 'call' else 'sms' end,
         case when a.kind = 'call' then case when a.missed then coalesce('Missed call. Voicemail: ' || a.voicemail_text, 'Missed call')
                                             else 'Call' || coalesce(', ' || (a.duration_seconds / 60) || ' min', '') || coalesce('. ' || app.call_summary_text(a), '') end
              else a.body end,
         null::text, a.started_at, null, a.sent_by, a.status, null::uuid,
         a.booking_id, case when a.direction = 'in' then null else a.sent_by end, null
    from phone_activity a
   where (k = 'r' and a.renter_id = v_id) or (k = 'o' and a.owner_id = v_id and a.renter_id is null)
      or (k = 'l' and a.lead_id = v_id and a.renter_id is null and a.owner_id is null) or (k = 'p' and a.thread_id = v_id)
  union all
  -- the form a lead sent
  select 'f' || l.id::text, 'in', 'form', nullif(btrim(coalesce(l.message, '')), ''), 'Form: ' || l.kind, l.created_at, null, null::uuid, null, null::uuid, null::uuid, null::uuid, null
    from leads l where k = 'l' and l.id = v_id and nullif(btrim(coalesce(l.message, '')), '') is not null
  union all
  -- a live chat
  select 'c' || cm.id::text, case when cm.sender = 'visitor' then 'in' when cm.sender = 'system' then 'sys' else 'out' end, 'chat', cm.body, null, cm.at,
         case when cm.sender = 'ai' then 'Assistant' end, cm.staff_id,
         case when cm.sender <> 'visitor' and cm.id <= c.visitor_read_id then 'read' else null end, null::uuid, null, case when cm.sender = 'staff' then cm.staff_id end, null
    from chat_messages cm join chat_conversations c on c.id = cm.conversation_id
   where k = 'c' and cm.conversation_id = v_id and not coalesce((cm.meta ->> 'staff_only')::boolean, false)
  union all
  -- a staff chat (dir is set per reader by the caller: here 'in')
  select 'g' || p.id::text, 'in', 'staff', p.body, null, p.created_at, null, p.author_id, null, p.file_id, null, p.author_id, null
    from msg_posts p where k = 'g' and p.group_id = v_id
  union all
  -- staff-only notes (never in a customer's view)
  select 'n' || n.id::text, 'note', 'note', n.body, null, n.created_at, null, n.author_id, null, null::uuid, null, n.author_id, null
    from msg_notes n where n.convo = p_convo
  order by 6 desc
  limit greatest(1, least(coalesce(p_n, 200), 500));
end $$;
revoke all on function app.msg_items_raw(text, integer) from public, anon, authenticated;
grant execute on function app.msg_items_raw(text, integer) to service_role;
create or replace function app.msg_items(p_convo text, p_n integer default 200)
returns table (id text, dir text, channel text, body text, subject text, at timestamptz, by text, by_id uuid, status text, file_id uuid, booking text)
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
#variable_conflict use_column
begin
  return query
  select z.id, z.dir, z.channel, z.body, z.subject, z.at, case when z.name_of is null then z.by else app.sent_by_line(z.name_of) end, z.by_id, z.status,
         case when z.message_id is null then z.file_id else (select f.id from msg_files f where f.message_id = z.message_id limit 1) end,
         (select b.booking_number from bookings b where b.id = z.booking_id)
    from app.msg_items_raw(p_convo, p_n) z
   order by z.at;
end $$;
select pg_temp.keep_plan('app.sent_by_line(uuid)');
create or replace function app.msg_summary(p_convo text, p_read timestamptz)
returns table (body text, at timestamptz, dir text, last_by text, last_out timestamptz, first_in_after timestamptz, unread integer)
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
#variable_conflict use_column
begin
  return query
  with q as materialized (select i.body, i.at, i.dir, i.by, i.name_of from app.msg_items_raw(p_convo, 60) i),
       o as (select max(q.at) as last_out from q where q.dir = 'out'),
       l as (select q.body, q.at, q.dir, q.by, q.name_of from q order by q.at desc limit 1)
  select l.body, l.at, l.dir, case when l.name_of is null then l.by else app.sent_by_line(l.name_of) end, o.last_out,
         (select min(q.at) from q where q.dir = 'in' and q.at > coalesce(o.last_out, '-infinity'::timestamptz)),
         (select count(*)::int from q where q.dir = 'in'
             and q.at > greatest(coalesce(p_read, '-infinity'::timestamptz), coalesce(o.last_out, '-infinity'::timestamptz), app.msg_epoch()))
    from o left join l on true;
end $$;
