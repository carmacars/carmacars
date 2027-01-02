-- REQ-1053 (Jan 2 2027): the date search and the Messages list grew slow again. Measured on the live server (169 listed cars, 1,085 conversations):
-- the search 1.5 to 2.5 s, the list 3.5 s for an Admin and 1.2 s for Sales. Same rows and the same prices as before; only the work per row goes.
-- 1. app.settings_now() made a row of all 1,094 settings each time one was asked (about seven times a car). By id, only the columns asked for are read.
-- 2. The small price and availability functions were written in SQL with a search_path: PostgreSQL plans such a function again on every call.
-- 3. The list worked out "who typed this text" for every text of every conversation ever (11,600 a list). Now for the one line it shows.
-- 4. app.msg_stall held 25 patterns; PostgreSQL keeps 32 a session, so each call built them all again (5 ms). Now 13, and it stops at the first answer.
-- 5. Who counts as a reader was asked for each conversation again. Now once a person.

create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '8052: % does not hold the text once: %', p_fn, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;

create or replace function pg_temp.swap(p_text text, p_old text, p_new text) returns text language plpgsql as $$
begin
  if (length(p_text) - length(replace(p_text, p_old, ''))) / length(p_old) <> 1 then raise exception '8052: app.msg_items_raw does not hold the text once: %', left(p_old, 80); end if;
  return replace(p_text, p_old, p_new);
end $$;
-- a function in SQL with a search_path, as plpgsql: the same words, the plan kept for the session (as 7937)
create or replace function pg_temp.keep_plan(p_fn regprocedure) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn); b text; l text;
begin
  select p.prosrc, g.lanname into b, l from pg_proc p join pg_language g on g.oid = p.prolang where p.oid = p_fn;
  if l = 'plpgsql' then return; end if;
  v := replace(v, E'\n LANGUAGE sql\n', E'\n LANGUAGE plpgsql\n');
  if position(b in v) = 0 then raise exception '8052: %', p_fn; end if;
  execute replace(v, b, E'\nbegin\n  return (' || rtrim(b, E' \n;') || E'\n  );\nend ');
end $$;

-- 1. the same row (the newest that has started); written so that PostgreSQL can leave out the columns nobody asked for
create or replace function app.settings_now() returns setof program_settings language sql stable as $$
  select p.* from public.program_settings p
   where p.id = (select n.id from public.program_settings n where n.effective_from <= (now() at time zone 'America/Toronto')::date order by n.effective_from desc limit 1)
$$;
select pg_temp.patch_fn('app.vehicle_coverage_types(uuid)', 'from unnest((app.settings()).card_exotic_makes) m', 'from app.settings_now() s, unnest(s.card_exotic_makes) m');
select pg_temp.patch_fn('app.lead_time_for_pre5721(uuid,timestamptz,timestamptz)', '  s program_settings := app.settings(app.local_date(p_at));', '  s record;');
select pg_temp.patch_fn('app.lead_time_for_pre5721(uuid,timestamptz,timestamptz)', '  select * into v from vehicles where id = p_vehicle;', '  select x.lead_time_enabled, x.lead_time_tiers into s from program_settings x where x.effective_from <= app.local_date(p_at) order by x.effective_from desc limit 1;
  select * into v from vehicles where id = p_vehicle;');

-- 2. what the search asks for each car
select pg_temp.keep_plan(f) from unnest(array['app.has_role(app_role)','app.my_renter_id()','app.rentalcover_check(uuid)','app.vehicle_coverage_types(uuid)','app.card_part_paid(uuid,text)','app.booking_all_in(uuid)','app.booking_all_in_pre2370(uuid)',
 'app.keeping_until(uuid,timestamptz)','app.car_kept_by(uuid,timestamptz,timestamptz,uuid)','app.extension_asked_until(uuid,timestamptz)','app.agreed_return(uuid)','app.extension_holds(uuid,uuid,timestamptz,boolean,text,uuid,uuid)',
 'app.price_limits_for(uuid)','app.price_line(text,numeric,bigint,bigint,integer,text,uuid,jsonb)','app.coverage_term(uuid,text,date,jsonb)','app.offer_held(uuid)','app.back_by_word(uuid,timestamptz,uuid)']::regprocedure[]) f;

-- 3. the items of a conversation without the name on a text typed in Quo or WhatsApp; app.msg_items_raw adds it to the items it returns
create or replace function app.call_summary_words(p_quo jsonb, p_ai text) returns text
language plpgsql immutable set search_path = public, app, pg_temp as $$
begin
  return coalesce(nullif(btrim(array_to_string(array(select jsonb_array_elements_text(case when jsonb_typeof(p_quo) = 'array' then p_quo else '[]'::jsonb end)), ' ')), ''),
                  nullif(btrim(p_ai), ''));
end $$;
create or replace function app.call_summary_text(a phone_activity) returns text
language plpgsql immutable set search_path = public, app, pg_temp as $$ begin return app.call_summary_words(a.quo_summary, a.ai_summary); end $$;
do $mig$
declare
  v text := pg_get_functiondef('app.msg_items_raw(text, integer)'::regprocedure);
  c_old constant text := $o$case when app.text_by_person(a) then case a.via when 'whatsapp' then 'Staff (typed in WhatsApp)' else 'Staff (typed in Quo)' end when a.via = 'whatsapp' then 'WhatsApp' end$o$;
begin
  if (length(v) - length(replace(v, c_old, ''))) / length(c_old) <> 2 then raise exception '8052: app.msg_items_raw is not the one expected'; end if;
  v := replace(replace(v, c_old, $n$case when a.via = 'whatsapp' then 'WhatsApp' end$n$), 'FUNCTION app.msg_items_raw(', 'FUNCTION app.msg_items_base(');
  -- the summary of a call from its two columns: handing over the whole row unpacked the transcript of every call
  v := replace(v, 'app.call_summary_text(a)', 'app.call_summary_words(a.quo_summary, a.ai_summary)');
  -- the newest p_n of each source, by its index: not the whole history of the person
  v := pg_temp.swap(v, $o$    from messages m
   where ((k = 'r' and m.renter_id = v_id) or (k = 'o' and m.owner_id = v_id and m.renter_id is null))
     and m.channel in ('email', 'portal', 'whatsapp') and m.related_table is distinct from 'tasks' and coalesce(m.template_code, '') <> 'T7'
$o$, $n$    from ((select x.id, x.direction, x.channel, x.body, x.subject, x.occurred_at, x.sent_by, x.status, x.booking_id from messages x
            where k = 'r' and x.renter_id = v_id and x.channel in ('email', 'portal', 'whatsapp') and x.related_table is distinct from 'tasks' and coalesce(x.template_code, '') <> 'T7'
            order by x.occurred_at desc limit v_n)
          union all
          (select x.id, x.direction, x.channel, x.body, x.subject, x.occurred_at, x.sent_by, x.status, x.booking_id from messages x
            where k = 'o' and x.owner_id = v_id and x.renter_id is null and x.channel in ('email', 'portal', 'whatsapp') and x.related_table is distinct from 'tasks' and coalesce(x.template_code, '') <> 'T7'
            order by x.occurred_at desc limit v_n)) m
$n$);
  v := pg_temp.swap(v, $o$    from phone_activity a
   where (k = 'r' and a.renter_id = v_id) or (k = 'o' and a.owner_id = v_id and a.renter_id is null)
      or (k = 'l' and a.lead_id = v_id and a.renter_id is null and a.owner_id is null) or (k = 'p' and a.thread_id = v_id)
$o$, $n$    from ((select x.id, x.kind, x.direction, x.missed, x.voicemail_text, x.duration_seconds, x.quo_summary, x.ai_summary, x.body, x.started_at, x.via, x.sent_by, x.status, x.booking_id
             from phone_activity x where k = 'r' and x.renter_id = v_id order by x.started_at desc limit v_n)
          union all
          (select x.id, x.kind, x.direction, x.missed, x.voicemail_text, x.duration_seconds, x.quo_summary, x.ai_summary, x.body, x.started_at, x.via, x.sent_by, x.status, x.booking_id
             from phone_activity x where k = 'o' and x.owner_id = v_id and x.renter_id is null order by x.started_at desc limit v_n)
          union all
          (select x.id, x.kind, x.direction, x.missed, x.voicemail_text, x.duration_seconds, x.quo_summary, x.ai_summary, x.body, x.started_at, x.via, x.sent_by, x.status, x.booking_id
             from phone_activity x where k = 'p' and x.thread_id = v_id order by x.started_at desc limit v_n)) a
$n$);
  v := pg_temp.swap(v, E'  v_thread uuid;\nbegin\n', E'  v_thread uuid;\n  v_n integer := greatest(1, least(coalesce(p_n, 200), 500));\nbegin\n');
  execute v;
end $mig$;
select pg_temp.keep_plan('app.text_by_person(phone_activity)'::regprocedure);

-- "by" of one item: a text that a person typed in Quo or WhatsApp says so
create or replace function app.msg_item_by(p_id text, p_dir text, p_channel text, p_by text) returns text
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if p_dir <> 'out' or p_channel <> 'sms' or left(p_id, 1) <> 't' then return p_by; end if;
  return (select case when app.text_by_person(a) then case a.via when 'whatsapp' then 'Staff (typed in WhatsApp)' else 'Staff (typed in Quo)' end else p_by end
            from phone_activity a where a.id = substr(p_id, 2)::uuid);
end $$;

create or replace function app.msg_items_raw(p_convo text, p_n integer)
returns table (id text, dir text, channel text, body text, subject text, at timestamptz, by text, by_id uuid, status text, file_id uuid, booking_id uuid, name_of uuid, message_id uuid)
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
#variable_conflict use_column
begin
  return query select b.id, b.dir, b.channel, b.body, b.subject, b.at, app.msg_item_by(b.id, b.dir, b.channel, b.by), b.by_id, b.status, b.file_id, b.booking_id, b.name_of, b.message_id
                 from app.msg_items_base(p_convo, p_n) b;
end $$;

select pg_temp.patch_fn('app.msg_summary(text, timestamptz)', 'from app.msg_items_raw(p_convo, 60) i)', 'from app.msg_items_base(p_convo, 60) i)');
select pg_temp.patch_fn('app.msg_summary(text, timestamptz)', 'select q.body, q.at, q.says as dir, q.by, q.name_of from q, w', 'select q.id, q.channel, q.body, q.at, q.says as dir, q.by, q.name_of from q, w');
select pg_temp.patch_fn('app.msg_summary(text, timestamptz)', 'case when l.name_of is null then l.by else',
  $n$case when l.name_of is null then app.msg_item_by(l.id, case l.dir when 'auto' then 'out' else l.dir end, l.channel, l.by) else$n$);

alter function app.msg_summary(text, timestamptz) set plan_cache_mode = force_generic_plan;

-- 4. the same patterns, three to a line, and no more sentences read than needed
do $mig$ begin
  if (select md5(prosrc) from pg_proc where oid = 'app.msg_stall(text)'::regprocedure) <> 'cfbcf0b0100f4831f801711c69cc9b0c' then raise exception '8052: app.msg_stall changed since: take its new patterns into this file'; end if;
end $mig$;
create or replace function app.msg_stall(p_body text) returns boolean
language plpgsql immutable set search_path = public, app, pg_temp as $fn$
declare
  -- words that only fill up such a sentence
  c_tail constant text := '( (you|me|us|it|this|that|them|on|into|at|with|for|and|let|know|back|here|the|my|our|your|a|an|few|rest|details|team|manager|minutes?|moment|request|message|respond|reply|get|update|check|see|please|shortly|soon|now|today|tomorrow|right|away|asap|by|text|phone|email))*[.!]?$';
  -- every pattern is the whole sentence: "Got your message, yes you can" and "I will call them and extend it" say more.
  -- Three patterns to one regular expression: PostgreSQL keeps 32 of them compiled a session, and builds the rest again on every call.
  c_all constant text[] := array[
      -- 1 to 3
      '^((it''s|this is) )?carmacars[.!]?$'
        || '|' || '^(hi|hey|hello)( (?!yes|no|your)[a-z''-]+){0,2}[,.!]*$'
        || '|' || '^((noted|got it)(,? (thanks|thank you))?|(thanks|thank you)( (so much|again|a lot|(?!yes|no|you)[a-z''-]+))?( for (your|the|reaching|writing|contacting|texting|calling)( [a-z]+){0,2})?)[.!]?$',
      -- 4 to 6
      '^(we are |i am )?(so |very )?sorry (for|about) (the|any|that|this|your)( [a-z]+){0,2}[.!]?$'
        || '|' || '\m(get|gets|getting) (right )?back to you\M'
        || '|' || '\m(we|i|they|someone|somebody|person|human|team|staff|agents?|manager|colleague|salesperson|representative)\M[^.!?]{0,30}\mwill (be with you|be in touch|reply|respond|follow up|contact you|reach out)\M',
      -- 7 to 9
      '^(we|i|they|someone|somebody|((a|an|our|the|one of our) )?((real|human|live) )?(person|human|team|staff|agents?|manager|colleague|salesperson|representative))\M[^.!?,]{0,30}\m(will ((quickly|just|also) )?(confirm|call|text|message|answer|check|look|help|ask|review|update|let)|is on|are on|(is|are|am) (checking|looking|reviewing|working))' || c_tail
        || '|' || '^(ok(ay)?|sure|noted|got it)?,? ?(just |please )?(let me|will|going to) (confirm|check|look|ask|review|update|let you know|find out)' || c_tail
        || '|' || '^(ok(ay)?|sure|noted|got it)?,? ?(still |just |please )?(checking|looking into|working|hold on|hang on|bear with|give (me|us))' || c_tail,
      -- 10 to 12
      '^((we|i) )?(have )?(got|received|have) your (message|voicemail|text|email|call)(,? (thanks|thank you|and (we )?will (reply|respond|call)[^,]*))?[.!]?$'
        || '|' || 'missed your call(,? (and )?(we|i) will (call|text)' || c_tail || '|[.!]?$)'
        || '|' || '^(just )?one (moment|sec|second|minute)( please)?[.!]?$',
      -- 13 to 15
      'are (all )?here: ?(https?://)?(www\.)?carmacars\.ca/account'
        || '|' || 'save us as a contact'
        || '|' || '^(just )?reply here( any ?time| with any questions?| if you (have|need)[^.!?,]{0,30})*[.!]?$',
      -- 16 to 18
      '^reply stop\M'
        || '|' || '^((is|was) there |do you need |can (we|i) help( you)? with )?anything else[^.!?,]{0,20}\?$'
        || '|' || 'this is the carmacars assistant'];
  t text;
  v_any boolean := false;
begin
  for t in
    select btrim(regexp_replace(x, '^\s*(hi|hey|hello|thanks|thank you|carmacars( automatic reply)?)\M[^.!?,:]{0,30}[,:!]\s*', '', 'i'))
      from regexp_split_to_table(regexp_replace(regexp_replace(translate(coalesce(p_body, ''), chr(8217) || chr(8216), ''''''), '''ll\M', ' will', 'gi'), '''re\M', ' are', 'gi'),
             '(?<=[.!?])\s+|\n+') x
  loop
    continue when t !~ '[A-Za-z0-9]';
    if t ~ '\$ ?[0-9]|[0-9]{1,2}(:[0-9]{2})? ?[ap]\.?m\M' or not t ~* any (c_all) then return false; end if;
    v_any := true;
  end loop;
  return v_any;
end $fn$;

-- 5. the staff among these people whose reading counts (an agent's does not)
create or replace function app.msg_readers(p_users uuid[]) returns uuid[]
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  return array(select u.id from users u where u.id = any (p_users) and coalesce(u.email, '') not like '%@agents.invalid' and app.msg_staff(u.id));
end $$;

-- when a customer conversation was last read by any of them (7643): one rule for one conversation and for the list
create or replace function app.msg_seen_by(p_convo text, p_readers uuid[]) returns timestamptz
language plpgsql stable security definer set search_path = public, app, pg_temp set plan_cache_mode = force_generic_plan as $$
declare
  k text := split_part(p_convo, ':', 1);
  v_id uuid := split_part(p_convo, ':', 2)::uuid;
begin
  return greatest(
    (select max(s.read_at) from (select x.user_id, x.read_at from msg_state x where x.convo = p_convo offset 0) s where s.user_id = any (p_readers)),
    case k
      when 'c' then (select max(m.at) from chat_messages m join chat_conversations c on c.id = m.conversation_id
                      where c.id = v_id and m.id <= c.staff_read_id)
      when 'p' then (select t.staff_read_at from phone_threads t where t.id = v_id)
    end);
end $$;
create or replace function app.msg_seen_at(p_convo text) returns timestamptz
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  return app.msg_seen_by(p_convo, app.msg_readers(array(select s.user_id from msg_state s where s.convo = p_convo and s.read_at is not null)));
end $$;
select pg_temp.patch_fn('app.msg_list_rows(uuid, text)', E'  v_field boolean := app.user_is_field(p_user);\n',
  E'  v_field boolean := app.user_is_field(p_user);\n  v_readers uuid[] := app.msg_readers(array(select distinct r.user_id from user_roles r where r.role in (\'admin\', \'va\', \'field\')));   -- 8052: once a person, not once a conversation\n');
select pg_temp.patch_fn('app.msg_list_rows(uuid, text)', 'else app.msg_seen_at(y.k) end)', 'else app.msg_seen_by(y.k, v_readers) end)');
-- 6. REQ-1567: the page shows 300 conversations, and took any 300 of them. Now the pinned ones and the newest.
select pg_temp.patch_fn('public.server_msg(uuid,text,jsonb)', E'         limit 300) x), \'[]\'::jsonb));', E'         order by r.pinned desc, r.last_at desc nulls last limit 300) x), \'[]\'::jsonb));');

revoke all on function app.call_summary_words(jsonb, text), app.msg_items_base(text, integer), app.msg_item_by(text, text, text, text), app.msg_readers(uuid[]), app.msg_seen_by(text, uuid[]) from public, anon, authenticated;
grant execute on function app.call_summary_words(jsonb, text), app.msg_items_base(text, integer), app.msg_item_by(text, text, text, text), app.msg_readers(uuid[]), app.msg_seen_by(text, uuid[]) to service_role;
