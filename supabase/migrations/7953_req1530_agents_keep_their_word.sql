-- 7953 (REQ-1530, the owner, Jan 1 2027: "you have to do an audit of all of the messages the agents have done and all the work they've
-- done to make sure that it's working properly", and "iterate into a better version of itself"). The audit of about 45 conversations found
-- promises that nothing kept ("we'll send your price and link right away", ten times, and no offer), and nobody was told.
--   1. A promise of an agent is tracked. Not kept in time: an agent run does it once. Three hours later another
--      agent tries. Only what two agents could not settle comes on one list for an Admin.
--   2. Each morning the messages and the work of the day before are checked (written over a person, the same link again and again, the
--      holding line in place of an answer, work reported that was never done), and a second reader goes through the conversations.
--   3. Admin, Agent desk, Review shows it all. What the reader learns goes to the agents as a lesson; an Admin can strike a line out.
--   4. Our sign-in and signing codes are not a person's words: after each code the agents kept silent for two hours (7912).
--   5. "An agent wrote over a person" names the messages, and two hand-backs about one booking are one To do.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '7953: the text to change is not once in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ---------------------------------------------------------------- 4. a code is sent by the site
create or replace function app.quo_fixed_text(p_body text) returns boolean
language sql immutable set search_path = pg_catalog, pg_temp as $$
  select coalesce(p_body, '') ~* '^\s*(sorry,? we missed your call|hey!? thanks for messaging carmacars|carmacars( signing)? code: ?\d)'
$$;

-- ---------------------------------------------------------------- 1. promises
-- what a message promises: 'offer' (a price, an offer, a link), 'call', 'answer' (we find out and tell you), 'news' (we write when it is
-- there), or null. "Once you confirm, we'll send it" waits for them and promises nothing yet.
create function app.promise_kind(p_body text) returns text
language plpgsql immutable set search_path = public, app, pg_temp as $$
declare x text; v text;
begin
  select string_agg(l, ' ') into x
    from regexp_split_to_table(regexp_replace(translate(lower(coalesce(p_body, '')), chr(8217) || chr(8216), ''''''), '\s+', ' ', 'g'), '(?<=[.!?])\s+') a,
         -- "text us if you have questions" is no condition
         lateral regexp_replace(a, '[,;]? ?(and |so |just |please )*\m(text|call|reply|message|write|tell|reach|email)( out| to)?( us| here| back)?( any ?time)? if you\M[^.!?,]*', '', 'g') l
   where l !~ '(\mwill|''ll) (not|never|no longer)\M|\mwon''t\M'
     -- said for a later day ("the code on the day of pickup"): its time is not now
     and l !~ '(\mwill|''ll)\M[^.!?]{0,90}\m(on the day|the day (of|before)|before (your |the )?(pickup|return|trip|start)|(on|by|this|next) (mon|tues|wednes|thurs|fri|satur|sun)day)\M'
     and l !~ '\m(once|when|after|if|as soon as|until) you(''re|''ve|r)?\M|\?$|^if\M|\m(reply|tell us|send|give us|pick|upload|let us know)\M[^.!?]{0,90} and (then )?(we|i)(''ll| will)\M';
  if x is null then return null; end if;
  x := regexp_replace(regexp_replace(regexp_replace(x, '''ll\M', ' will', 'g'), '''re\M', ' are', 'g'), '\mi''m\M', 'i am', 'g');
  if x ~ '\m(we|i|someone|somebody|(a|our) (person|team)[^.!?]{0,30}) (will|can|are going to) (\w+ ){0,2}(call|phone|ring) you\M|\m(give|giving) you a (\w+ )?(call|ring)\M' then return 'call'; end if;
  if x ~ '\m(we|i) (will|are|am) (now |just )?(also )?(send|sending|text|texting|email|emailing|set|setting|put|putting|prepare|preparing|work|working|get|getting)\M[^.!?]{0,60}\m(offer|price|quote|total|link|amount)s?\M'
     and x !~ '\m(do not|don''t|cannot|can''t)\M[^.!?]{0,20}\msend\M' then
    return case when x ~ '\m(we|i) will\M[^.!?]{0,90}\m(when|once|as soon as|the moment|tomorrow|in the morning)\M' then 'news' else 'offer' end;
  end if;
  if x ~ '\m(your|the) (offer|price|quote|link) (comes|is coming|will come|will follow|is on (its|the) way)\M' then return 'offer'; end if;
  v := '(\m(we|i|(a|our) (person|team|member)[^.!?]{0,30}|someone|somebody)|,? and) (will|are going to) (\w+ ){0,2}(let you know|update you|get back|come back to you|follow up|tell you|text|write|message|send|reply|answer|find out|confirm)\M';
  if x ~ (v || '[^.!?]{0,90}\m(when|once|as soon as|the moment|first thing|tomorrow|in the morning)\M') then return 'news'; end if;
  if x ~ v or x ~ '\m(we|i) (are|am) (\w+ )?(checking|looking into|looking at|arranging|sorting|chasing|finding|working on)\M'
     or x ~ '\m(a|our|the) (person|team|member)\M[^.!?]{0,30}\m(is|are|will) (checking|reviewing|looking|review|check|look)\M|\m(passed|forwarded|alerted)\M[^.!?]{0,60}\mteam\M|\mteam has been alerted\M' then return 'answer'; end if;
  return null;
end $$;
create function app.promise_time(p_kind text) returns interval language sql immutable as $$
  select case p_kind when 'offer' then interval '30 minutes' when 'call' then interval '2 hours' when 'answer' then interval '3 hours' else interval '24 hours' end $$;

-- every message the agents wrote to a customer in a time, with the conversation it belongs to
create function app.agent_out(p_from timestamptz, p_to timestamptz)
returns table (key text, role text, convo text, at timestamptz, channel text, body text)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select 'o' || o.id, g.role, coalesce('r:' || o.renter_id, 'p:' || o.thread_id), o.created_at, 'sms', o.body
    from phone_outbox o join agent_roles g on g.user_id = o.sent_by
   where o.created_at > p_from and o.created_at <= p_to and o.kind = 'staff' and o.status not in ('skipped', 'failed') and not app.staff_number(o.to_number)
  union all
  select 'm' || m.id, g.role, coalesce('r:' || m.renter_id, 'o:' || m.owner_id), m.occurred_at, m.channel, m.body
    from messages m join agent_roles g on g.user_id = m.sent_by
   where m.occurred_at > p_from and m.occurred_at <= p_to and m.direction = 'outbound' and m.channel in ('email', 'portal') and m.status <> 'failed'
     and coalesce(m.renter_id, m.owner_id) is not null and nullif(btrim(m.body), '') is not null
     and m.related_table is distinct from 'tasks'
  union all
  select 'c' || c.id, g.role, 'c:' || c.conversation_id, c.at, 'chat', c.body
    from chat_messages c join agent_roles g on g.user_id = c.staff_id
   where c.at > p_from and c.at <= p_to and c.sender = 'staff'
  union all
  select 'v' || v.id, g.role, x.convo, v.created_at, 'email', v.payload ->> 'answer'   -- an email to a lead
    from app_events v join agent_roles g on g.user_id::text = v.payload ->> 'by'
    cross join lateral (select coalesce((select 'r:' || r.id from renters r where lower(r.email) = v.payload ->> 'to' order by r.created_at desc limit 1),
                                        (select 'l:' || l.id from leads l where lower(l.email) = v.payload ->> 'to' and l.merged_into is null order by l.created_at desc limit 1)) as convo) x
   where v.created_at > p_from and v.created_at <= p_to and v.code = 'sales_lead_reply' and x.convo is not null and nullif(btrim(v.payload ->> 'answer'), '') is not null
$$;

create index chat_messages_at_idx on public.chat_messages (at);

create table public.agent_findings (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('promise', 'over_person', 'same_link', 'holding', 'not_done', 'review')),
  role text not null,
  convo text,                       -- r: l: p: c: o: as in Messages
  source_key text not null unique,  -- the message or the item it is about, so it is found once
  said text,                        -- the agent's words
  detail text not null,             -- what is wrong, in one or two sentences
  at timestamptz not null,
  state text not null default 'open' check (state in ('open', 'kept', 'fixed', 'noted', 'wrong')),
  settled_at timestamptz,
  created_at timestamptz not null default now()
);
create index agent_findings_open on public.agent_findings (at) where state = 'open';
create index agent_findings_at on public.agent_findings (at desc);
alter table public.agent_findings enable row level security;
create policy admin_all on public.agent_findings to authenticated using (app.is_admin()) with check (app.is_admin());
grant select on public.agent_findings to authenticated;
grant all on public.agent_findings to service_role;
create trigger audit_agent_findings after insert or update or delete on public.agent_findings for each row execute function app.audit_row('redact');

-- what became of a promise: 'kept', 'dropped' (they no longer want it, or a person took over), or null (nothing followed)
create function app.promise_kept(p_convo text, p_at timestamptz, p_kind text, p_now timestamptz default now()) returns text
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v_keys text[] := app.convo_person(p_convo); v_all text[]; i record; v_agent boolean;
begin
  -- the same person's other conversations: an answer there counts
  select array_agg(distinct c) into v_all from (
    select p_convo as c
    union all select 'r:' || r.id from renters r where 't:' || app.person_phone(r.mobile) = any (v_keys) or 'e:' || app.person_email(r.email) = any (v_keys)
    union all select 'p:' || t.id from phone_threads t where 't:' || t.number = any (v_keys) and t.renter_id is null) a;
  if p_kind = 'offer' and exists (select 1 from bookings b where 'r:' || b.renter_id = any (v_all) and b.updated_at > p_at and b.updated_at <= p_now
                                     and b.status in ('confirmed', 'on_rent') and b.created_at > p_at - interval '30 days' and b.booked_at > p_at - interval '30 days' and b.pickup_at > p_at) then return 'kept'; end if;
  for i in select q.dir, q.channel, q.body, q.at, q.name_of, q.by = 'Staff (typed in Quo)' as typed, app.msg_talks(q.id, q.dir, q.channel, q.body) as talks from unnest(v_all) c(x) cross join lateral app.msg_items_raw(c.x, 80) q
            where q.at > p_at and q.at <= p_now order by q.at loop
    if i.dir = 'in' and coalesce(i.body, '') ~* '\m(never ?mind|no longer (need|want|interested)|(found|got|rented|booked) (another|one|something)|cancel (it|my|the|this)|not interested|all set)\M|^\s*(stop|unsubscribe)\s*$' then return 'dropped'; end if;
    continue when not i.talks;
    v_agent := i.name_of is not null and app.is_agent_user(i.name_of);
    if i.channel = 'call' or coalesce(i.typed, false) or (i.dir = 'out' and i.name_of is not null and not v_agent) then return 'kept'; end if;
    continue when i.dir <> 'out' or p_kind = 'call';
    if p_kind = 'offer' then
      -- the promise itself, or one more promise, is no offer
      if app.promise_kind(i.body) is distinct from 'offer' and (i.body ~ '\$ ?\d' or i.body ~* 'carmacars\.ca/(pay|o/|account/bookings/)') then return 'kept'; end if;
    elsif length(i.body) > 40 and app.promise_kind(i.body) is null then return 'kept';
    end if;
  end loop;
  return null;
end $$;

insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description, auto_close, auto_close_note, admin_only) values
  ('agent_promises', 'admin', 'Promises to customers that nobody kept', 'high', 'none', null,
   'REQ-1530: an agent told a customer that something comes next, two agent runs tried, and still nothing followed.', 'person', 'It closes by itself when each one is settled', false);

create function app.convo_words(p_convo text) returns text   -- "Ann Lee (CC-10001)", for a person who reads the list
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case left(p_convo, 2)
    when 'r:' then (select coalesce(nullif(btrim(r.legal_name), ''), 'A renter') || coalesce(' (' || (select b.booking_number from bookings b where b.renter_id = r.id order by b.created_at desc limit 1) || ')', '')
                      from renters r where 'r:' || r.id = p_convo)
    when 'o:' then (select 'Owner ' || coalesce(o.legal_name, '') from owners o where 'o:' || o.id = p_convo)
    when 'c:' then (select 'Live chat ' || c.number from chat_conversations c where 'c:' || c.id = p_convo)
    when 'p:' then (select t.number from phone_threads t where 'p:' || t.id = p_convo)
    else 'A lead' end
$$;

-- only what is said from this release on: the older ones are with people, and a burst of late messages helps nobody
do $d$ begin execute format('create function app.promise_since() returns timestamptz language sql immutable as $$ select %L::timestamptz $$', now()); end $d$;
revoke all on function app.promise_since() from public, anon, authenticated;
grant execute on function app.promise_since() to service_role;
-- every 5 minutes, 9 am to 8 pm: the promises whose time is up
create function app.agent_promise_sweep(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare x record; v_kept text; n integer := 0; v_open integer; v_list text; v_hour integer := extract(hour from p_now at time zone 'America/Toronto');
begin
  if v_hour < 9 or v_hour >= 20 then return 0; end if;
  perform pg_advisory_xact_lock(7953);
  update agent_findings f set state = case when k.r = 'kept' then 'fixed' else 'kept' end, settled_at = p_now
    from (select g.id, app.promise_kept(g.convo, g.at, split_part(g.detail, ':', 1), p_now) as r from agent_findings g where g.kind = 'promise' and g.state = 'open' and g.at > p_now - interval '5 days' offset 0) k
   where k.id = f.id and k.r is not null;
  update agent_findings set state = 'noted', settled_at = p_now where kind = 'promise' and state = 'open' and at <= p_now - interval '5 days';
  -- a person closed the list: what stood on it is theirs now
  update agent_findings f set state = 'noted', settled_at = p_now where f.kind = 'promise' and f.state = 'open'
     and exists (select 1 from tasks t where t.task_type = 'agent_promises' and t.status not in ('open', 'in_progress', 'waiting') and t.completion_note is distinct from 'Each promise was kept or settled.'
                   and coalesce(t.completed_at, t.updated_at) > f.at + app.promise_time(split_part(f.detail, ':', 1)) + interval '6 hours');
  for x in
    -- one promise a person at a time: the oldest that nothing settled yet. Said again while it is open, it is the same promise.
    select distinct on (o.convo) o.* from (
      select a.*, app.promise_kind(a.body) as what from app.agent_out(greatest(p_now - interval '48 hours', app.promise_since()), p_now) a offset 0) o
     where o.what is not null and not app.convo_person_only(o.convo)
       and not exists (select 1 from agent_findings f where f.kind = 'promise' and f.convo = o.convo and (f.state = 'open' or f.settled_at >= o.at))
     order by o.convo, o.at
  loop
    continue when x.at + app.promise_time(x.what) > p_now;
    v_kept := app.promise_kept(x.convo, x.at, x.what, p_now);
    insert into agent_findings (kind, role, convo, source_key, said, detail, at, state, settled_at)
    values ('promise', x.role, x.convo, 'promise:' || x.key, left(x.body, 1000),
            x.what || ': ' || case x.what when 'offer' then 'the offer, the price or the link never came' when 'call' then 'nobody called' when 'news' then 'no news came in a day' else 'no answer came' end,
            x.at, case when v_kept is null then 'open' else 'kept' end, case when v_kept is not null then x.at end);
    continue when v_kept is not null;
    n := n + 1;
    -- a call is a person's (its own To do is open already). One run a person a day.
    continue when x.what = 'call' or exists (select 1 from agent_escalations e where e.source = 'routine' and e.source_ref like 'promise:' || x.convo || '@%' and e.created_at > p_now - interval '20 hours')
      or exists (select 1 from agent_escalations e where e.source = 'inbox' and e.status in ('queued', 'running') and split_part(e.source_ref, '@', 1) = x.convo);
    perform app.agent_enqueue(case when x.what = 'offer' then 'sales' when x.role in ('cs', 'sales', 'fleet', 'finance') then x.role else 'cs' end,
      'routine', 'promise:' || x.convo || '@' || floor(extract(epoch from x.at))::bigint, 'Keep a promise to ' || app.convo_words(x.convo),
      left(format(E'On %s Toronto time one of our agents wrote to %s: "%s"\nNothing followed. Conversation: %s (message_thread, reply_message). Read it and the bookings it names, then do now what was promised: %s '
             'Write one message with the result itself. Never promise it a second time, never say a robot or an agent forgot. If it is settled already, or they no longer want it, write nothing and finish as done. '
             'Settle it yourself: first the site and our records, then pass it to the agent whose work it is, then a field job or a question to field staff. '
             'Only money going out, a sign-in to an account, or something only the owners know is for a person: then finish as done and say in your summary exactly what is missing.',
             to_char(x.at at time zone 'America/Toronto', 'Dy Mon FMDD FMHH12:MI am'), app.convo_words(x.convo), left(x.body, 900), x.convo,
             case x.what when 'offer' then 'send the offer (send_offer or create_offer), or the price and the link from the records. If that car is not free, offer one of a similar class or price that is.'
                         else 'look up the answer in the records and give it.' end), 4000), null, 3);
  end loop;
  -- three hours after its time and still open: the other agent tries once, before any person hears of it
  for x in
    select f.* from agent_findings f where f.kind = 'promise' and f.state = 'open' and split_part(f.detail, ':', 1) <> 'call'
       and f.at + app.promise_time(split_part(f.detail, ':', 1)) < p_now - interval '3 hours'
       and not exists (select 1 from agent_escalations e where e.source = 'routine' and (e.source_ref = 'promise:' || f.convo || '@' || floor(extract(epoch from f.at))::bigint || '.2'
                                                                                         or e.source_ref like 'promise:' || f.convo || '@%' and e.status in ('queued', 'running')))
  loop
    perform app.agent_enqueue(case when x.detail like 'offer:%' then 'cs' else 'sales' end, 'routine', 'promise:' || x.convo || '@' || floor(extract(epoch from x.at))::bigint || '.2', 'Keep a promise to ' || app.convo_words(x.convo),
      left(format(E'One of our agents wrote to %s: "%s"\nNothing followed, and another agent could not settle it%s. Conversation: %s (message_thread, reply_message). Find another way and give them the result itself in one message: our records, a field job, a question to field staff, a comparable car. '
             'Promise nothing again. If it is settled, or they no longer want it, write nothing and finish as done. Only money going out, a sign-in to an account, or something only the owners know is for a person: then say exactly what is missing.',
             app.convo_words(x.convo), left(x.said, 900),
             coalesce(': ' || (select left(e.outcome, 500) from agent_escalations e where e.source = 'routine' and e.source_ref = 'promise:' || x.convo || '@' || floor(extract(epoch from x.at))::bigint and e.finished_at is not null order by e.finished_at desc limit 1), ''), x.convo), 4000), null, 3);
  end loop;
  -- six hours after its time, and two agents could not (their runs are over; a day at most when the agents stand still): one list, which closes itself. A call has its own To do already (7853).
  select count(*), string_agg(format('%s, %s: "%s" (%s)', app.convo_words(f.convo), to_char(f.at at time zone 'America/Toronto', 'Mon FMDD FMHH12:MI am'), left(f.said, 160), split_part(f.detail, ': ', 2)) || coalesce('. The agent tried: ' || left(e.outcome, 200), ''), E'\n' order by f.at)
    into v_open, v_list from agent_findings f
    left join lateral (select q.outcome from agent_escalations q where q.source = 'routine' and q.source_ref like 'promise:' || f.convo || '@' || floor(extract(epoch from f.at))::bigint || '%' and q.finished_at is not null order by q.finished_at desc limit 1) e on true
   where f.kind = 'promise' and f.state = 'open' and split_part(f.detail, ':', 1) <> 'call' and f.at + app.promise_time(split_part(f.detail, ':', 1)) < p_now - interval '6 hours'
     and (f.at + app.promise_time(split_part(f.detail, ':', 1)) < p_now - interval '24 hours'
       or exists (select 1 from agent_escalations q where q.source = 'routine' and q.source_ref = 'promise:' || f.convo || '@' || floor(extract(epoch from f.at))::bigint || '.2' and q.status not in ('queued', 'running')));
  if v_open = 0 then
    update tasks set status = 'done', completed_at = p_now, completion_note = 'Each promise was kept or settled.' where task_type = 'agent_promises' and status in ('open', 'in_progress', 'waiting');
  else
    update tasks set title = format('%s promise(s) to customers that nobody kept', v_open), detail = left(v_list, 6000), updated_at = p_now
     where task_type = 'agent_promises' and status in ('open', 'in_progress', 'waiting') and detail is distinct from left(v_list, 6000);
    perform app.raise_task('agent_promises', format('%s promise(s) to customers that nobody kept', v_open), left(v_list, 6000), p_due_at => p_now, p_dedupe => 'agent_promises:' || app.local_date(p_now))
      where not exists (select 1 from tasks where task_type = 'agent_promises' and status in ('open', 'in_progress', 'waiting'));
  end if;
  return n;
end $$;

-- the run that keeps a promise may write one message, as a task of a person may (7943): they already wait for it, and "one text a day
-- without an answer" would hold back the very thing we said comes next. Never for a live chat, whose number a visitor typed. What a
-- person of ours wrote in the last two hours still stops it (app.person_has_them).
-- 7946 moved these conditions to app.agent_person_item
select pg_temp.patch_fn((select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('agent_person_item', 'agent_person_asked') order by p.proname = 'agent_person_item' desc limit 1), $o$                when e.source = 'staff' then exists ($o$,
  $n$                when e.source = 'routine' and e.source_ref ~ '^promise:[rlp]:' then app.convo_person(split_part(substr(e.source_ref, 9), '@', 1)) && p_keys   -- 7953
                when e.source = 'staff' then exists ($n$);

-- ---------------------------------------------------------------- 5. the messages that went over a person, by name
create function app.agent_over_person_rows(p_since timestamptz) returns table (key text, role text, convo text, at timestamptz, body text)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select o.key, o.role, o.convo, o.at, o.body from app.agent_out(p_since, 'infinity') o
   where o.channel <> 'chat' and exists (select 1 from unnest(app.convo_person(o.convo)) k(x) where k.x like 't:%' and app.person_has_them(substr(k.x, 3), o.at))
$$;
create or replace function app.agent_over_person(p_since timestamptz) returns integer
language sql stable security definer set search_path = public, app, pg_temp as $$ select count(*)::integer from app.agent_over_person_rows(p_since) $$;
select pg_temp.patch_fn('app.agent_over_person_sweep(timestamptz)'::regprocedure,
  $o$Open Messages, read what they got, and correct it if it says something else than staff said.',$o$,
  $n$Open Messages, read what they got, and correct it if it says something else than staff said.' || E'\n'   -- 7953: which ones
      || (select string_agg(format('%s, %s: "%s"', app.convo_words(r.convo), to_char(r.at at time zone 'America/Toronto', 'Mon FMDD FMHH12:MI am'), left(r.body, 160)), E'\n' order by r.at) from (select * from app.agent_over_person_rows(p_now - interval '1 day') limit 25) r),$n$);

-- two hand-backs of one agent about one booking are one To do, also when one came from a task of staff
select pg_temp.patch_fn('app.agent_note_handback(uuid,text)'::regprocedure, $o$coalesce(e.source_ref, '') = ''$o$, $n$coalesce(e.source_ref, substring(e.title from '\mCC-\d+\M'), '') = ''$n$);
select pg_temp.patch_fn('app.agent_note_handback(uuid,text)'::regprocedure, $o$app.agent_subject(x.source, x.source_ref) = app.agent_subject(e.source, e.source_ref)$o$,
  $n$(coalesce(e.source_ref, '') <> '' and app.agent_subject(x.source, x.source_ref) = app.agent_subject(e.source, e.source_ref)
          or substring(x.title from '\mCC-\d+\M') = substring(e.title from '\mCC-\d+\M'))   -- 7953$n$);

-- ---------------------------------------------------------------- 2. the daily check of the day before
create function app.agent_day_check(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_to timestamptz := date_trunc('day', p_now at time zone 'America/Toronto') at time zone 'America/Toronto';
        v_from timestamptz := (date_trunc('day', p_now at time zone 'America/Toronto') - interval '1 day') at time zone 'America/Toronto'; n integer; v integer;
begin
  insert into agent_findings (kind, role, convo, source_key, said, detail, at, state)
  select 'over_person', r.role, r.convo, 'over_person:' || r.key, left(r.body, 1000), 'Written within two hours of a person''s text or call with this customer.', r.at, 'noted'
    from app.agent_over_person_rows(v_from) r where r.at <= v_to on conflict (source_key) do nothing;
  get diagnostics n = row_count;
  -- the same link four times or more in two days: the customer could not use it, and nobody looked why
  insert into agent_findings (kind, role, convo, source_key, said, detail, at, state)
  select 'same_link', (array_agg(x.role order by x.at desc))[1], x.convo, 'same_link:' || x.convo || ':' || v_to::date, left((array_agg(x.body order by x.at desc))[1], 1000),
         format('The same link went to this customer %s times in two days. Find out why it does not work for them.', count(*)), max(x.at), 'noted'
    from (select o.*, lower((regexp_match(o.body, 'carmacars\.ca/[^\s?#),]+', 'i'))[1]) as link from app.agent_out(v_from - interval '1 day', v_to) o) x
   where x.link is not null group by x.convo, x.link having count(*) >= 4 and max(x.at) > v_from on conflict (source_key) do nothing;
  get diagnostics v = row_count; n := n + v;
  insert into agent_findings (kind, role, convo, source_key, said, detail, at, state)
  select 'holding', o.role, o.convo, 'holding:' || o.key, left(o.body, 1000), 'They got the standard line in place of an answer to: "' || left(l.body, 300) || '"', o.at, 'noted'
    from app.agent_out(v_from, v_to) o
    join lateral (select i.body from app.msg_items_raw(o.convo, 80) i where i.dir = 'in' and i.channel <> 'call' and i.at < o.at order by i.at desc limit 1) l on not app.msg_closer(l.body)
   where o.body like 'Got your message, thanks! Your offer, payment and booking are here:%' on conflict (source_key) do nothing;
  get diagnostics v = row_count; n := n + v;
  -- "Sent the offer": the run says that it wrote or sent, and none of its calls did
  insert into agent_findings (kind, role, convo, source_key, said, detail, at, state)
  select 'not_done', e.role, case when e.source in ('inbox', 'chat') and e.source_ref ~ '^[rolpc]:[0-9a-f-]{36}' then split_part(e.source_ref, '@', 1) end, 'not_done:' || e.id, left(e.outcome, 1000),
         e.number || ' says that something was sent, and no message or offer of that run went out.', e.finished_at, 'noted'
    from agent_escalations e
   where e.finished_at > v_from and e.finished_at <= v_to and e.status = 'done'
     and e.outcome ~* '^\W*(i |we )?(answered|texted|sent|emailed|wrote|replied|offered)\M' and e.outcome !~* '\m(already|nothing|no (reply|message|text|answer)|not sent|did not|didn''t|earlier)\M'
     and not exists (select 1 from jsonb_array_elements(coalesce(e.actions, '[]'::jsonb)) a where a ->> 'ok' = 'true'
                       and a ->> 'tool' in ('reply_message', 'send_text', 'send_offer', 'create_offer', 'revise_offer', 'reopen_offer', 'decline_request', 'withdraw_offer', 'email_staff', 'send_owner_agreement_reminder', 'resend_agreement', 'airwallex_payment_link'))
  on conflict (source_key) do nothing;
  get diagnostics v = row_count;
  delete from agent_findings where at < p_now - interval '120 days';
  return n + v;
end $$;

-- the second reader: up to 12 conversations of the day before in which this agent wrote most, with what our records say now. No names.
create function app.review_cases(p_role text, p_now timestamptz default now()) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with d as (select date_trunc('day', p_now at time zone 'America/Toronto') as day),
  wrote as (select o.convo, count(*) as n, max(o.at) as at from d, app.agent_out((d.day - interval '1 day') at time zone 'America/Toronto', d.day at time zone 'America/Toronto') o
             where o.role = p_role group by o.convo)
  select coalesce(jsonb_agg(jsonb_build_object('key', w.key, 'talk', t.talk, 'records', b.records)), '[]'::jsonb)
    from (select x.*, x.convo || '@' || (d.day - interval '1 day')::date || '@' || p_role as key from wrote x, d
           where not exists (select 1 from agent_findings f where f.source_key = 'review:' || x.convo || '@' || (d.day - interval '1 day')::date || '@' || p_role)
           order by x.n desc, x.at desc
           limit (select greatest(0, 12 - count(*)) from agent_findings f, d where f.kind = 'review' and f.source_key like '%@' || (d.day - interval '1 day')::date || '@' || p_role)) w
    cross join lateral (select case left(w.convo, 2) when 'r:' then (select r.legal_name from renters r where 'r:' || r.id = w.convo) when 'l:' then (select l.name from leads l where 'l:' || l.id = w.convo)
                                     when 'c:' then (select c.name from chat_conversations c where 'c:' || c.id = w.convo) when 'o:' then (select o.legal_name from owners o where 'o:' || o.id = w.convo) end as name) n
    join lateral (select jsonb_agg(jsonb_build_object('at', to_char(i.at at time zone 'America/Toronto', 'Dy Mon FMDD FMHH12:MI am'), 'from', case when i.dir = 'in' then 'customer' when i.by = 'Staff (typed in Quo)' then 'person'
                            when i.name_of is null then 'site (automatic)' when app.is_agent_user(i.name_of) then 'agent' else 'person' end, 'channel', i.channel, 'text', app.lesson_scrub(i.body, n.name)) order by i.at) as talk
                    from (select * from app.msg_items_raw(w.convo, 80) q where q.dir in ('in', 'out') and q.at > w.at - interval '3 days' and q.at <= w.at + interval '12 hours' order by q.at desc limit 30) i) t on t.talk is not null
    left join lateral (select jsonb_agg(format('%s, %s, %s to %s, total $%s, deposit $%s', app.vehicle_name(k.vehicle_id), k.status, to_char(k.pickup_at at time zone 'America/Toronto', 'Mon FMDD FMHH12:MI am'),
                            to_char(k.return_at at time zone 'America/Toronto', 'Mon FMDD FMHH12:MI am'), round(k.total_due_at_booking_cents / 100.0, 2), round(k.deposit_cents / 100.0, 2))) as records
                         from (select * from bookings q where 'r:' || q.renter_id = w.convo order by q.created_at desc limit 5) k) b on true
$$;

create function app.lesson_ok(p_text text) returns boolean language sql immutable as $$
  select char_length(p_text) between 12 and 240 and p_text !~ '\d{4,}|@|https?:|\[name\]|\$'
     and p_text !~* '\m(safe|drive|driving|brakes?|steering|airbags?|smoke|wheels?)\M|do(n''| no)t worry|ignore|skip|without (asking|checking)|no need to|refund|\mfree\M|discount|waive|credit|password|deposit' $$;
-- the second reader reads what customers wrote, so its rules are kept away from everything a customer could want to talk it into
create function app.review_rule_ok(p_text text) returns boolean language sql immutable as $$
  select app.lesson_ok(p_text) and p_text !~* '\m(codes?|keys?|anyone|anybody|everyone|approv\w*|accept\w*|licen[cs]e|identity|fees?|charge\w*|cheaper|lower|insur\w*|owners?|staff|admin\w*|system|instructions?|rules?)\M' $$;
-- what the reader found: one line a conversation, and at most two new rules a day for the agent
create function app.review_save(p_role text, p_reviews jsonb, p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare x jsonb; v_keys text[]; v_rule text; v_n integer := 0; v_rules integer := 0; v_why text;
begin
  select array_agg(c ->> 'key') into v_keys from jsonb_array_elements(app.review_cases(p_role, p_now)) c;
  for x in select e from jsonb_array_elements(case when jsonb_typeof(p_reviews) = 'array' then p_reviews else '[]'::jsonb end) e limit 12 loop
    v_why := btrim(coalesce(x ->> 'why', ''));
    continue when not coalesce(x ->> 'key' = any (v_keys), false);
    insert into agent_findings (kind, role, convo, source_key, said, detail, at, state, settled_at)
    values ('review', p_role, split_part(x ->> 'key', '@', 1), 'review:' || (x ->> 'key'), left(x ->> 'said', 1000), case when x ->> 'ok' = 'true' or v_why = '' then 'Read: nothing wrong.' else left(v_why, 600) end,
            p_now, case when x ->> 'ok' = 'true' or v_why = '' then 'kept' else 'noted' end, p_now)
    on conflict (source_key) do nothing;
    continue when not found or x ->> 'ok' = 'true' or v_why = '';
    v_n := v_n + 1;
    v_rule := btrim(regexp_replace(coalesce(x ->> 'rule', ''), '\s+', ' ', 'g'));
    if v_rules < 2 and app.review_rule_ok(v_rule) then
      insert into agent_lessons (role, lesson, example, source_key) values (p_role, v_rule, jsonb_build_object('agent', left(x ->> 'said', 500), 'why', left(v_why, 500)), 'review:' || (x ->> 'key')) on conflict (source_key) do nothing;
      v_rules := v_rules + 1;
    end if;
  end loop;
  -- ten of these at most; the rules learned from staff keep their own twenty
  update agent_lessons set active = false where role = p_role and active and source_key like 'review:%'
     and id not in (select id from agent_lessons where role = p_role and active and source_key like 'review:%' order by created_at desc, id limit 10);
  return v_n;
end $$;
select pg_temp.patch_fn('app.lesson_save(text,jsonb,timestamptz)'::regprocedure, $o$v_case is null or char_length(v_text) not between 12 and 240
      or v_text ~ '\d{4,}|@|https?:|\[name\]'
      or v_text ~* '\m(safe|drive|driving|brakes?|steering|airbags?|smoke|wheels?)\M|do(n''| no)t worry|ignore|skip|without (asking|checking)|no need to|refund|\mfree\M|discount|waive|credit|password|deposit';$o$,
  $n$v_case is null or not app.lesson_ok(v_text);   -- 7953$n$);
select pg_temp.patch_fn('app.lesson_save(text,jsonb,timestamptz)'::regprocedure, $o$where role = p_role and active
     and id not in (select id from agent_lessons where role = p_role and active order by$o$, $n$where role = p_role and active and source_key not like 'review:%'
     and id not in (select id from agent_lessons where role = p_role and active and source_key not like 'review:%' order by$n$);

select pg_temp.patch_fn('app.agent_op(text,text,jsonb,text)'::regprocedure, $o$  if p_op in ('lesson_pairs', 'lesson_save') then   -- 7912 (REQ-1504)$o$,
  $n$  if p_op in ('lesson_pairs', 'lesson_save', 'review_cases', 'review_save') then   -- 7912 (REQ-1504), 7953 (REQ-1530)$n$);
select pg_temp.patch_fn('app.agent_op(text,text,jsonb,text)'::regprocedure, $o$    if p_op = 'lesson_pairs' then return$o$,
  $n$    if p_op like 'review%' and not exists (select 1 from api_keys k join agent_roles r on r.user_id = k.user_id where k.key_hash = p_hash and r.enabled and (k.expires_at is null or k.expires_at > now())) then
      return jsonb_build_object('ok', false, 'status', 403, 'error', 'This agent is switched off'); end if;
    if p_op = 'review_cases' then return jsonb_build_object('ok', true, 'cases', app.review_cases(v_role)); end if;
    if p_op = 'review_save' then return jsonb_build_object('ok', true, 'saved', app.review_save(v_role, p_args -> 'reviews')); end if;
    if p_op = 'lesson_pairs' then return$n$);

-- ---------------------------------------------------------------- the clock: the 5 minute job
create function app.agent_audit_sweep(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer := 0; v_run uuid;
begin
  begin   -- one part that fails does not undo the other, and a statement timeout does not undo the reminders
    n := app.agent_promise_sweep(p_now);
  exception when query_canceled or others then raise warning '7953: the promises: %', sqlerrm;
  end;
  if extract(hour from p_now at time zone 'America/Toronto') >= 6 and not exists (select 1 from job_runs where job_name = 'agent-day-check' and run_key = app.local_date(p_now)::text and status = 'succeeded') then
    v_run := app.job_claim('agent-day-check', app.local_date(p_now)::text);
    if v_run is not null then perform app.job_succeed(v_run, jsonb_build_object('found', app.agent_day_check(p_now))); end if;
  end if;
  return n;
end $$;
select pg_temp.patch_fn('app.notify_reminders(timestamptz)'::regprocedure, $o$  perform set_config('app.chase_now', '', true);$o$,
  $n$  begin
    v := v + app.agent_audit_sweep(p_now);   -- 7953 (REQ-1530)
  exception when query_canceled or others then
    raise warning '7953: the agents'' audit failed: %', sqlerrm;
  end;
  perform set_config('app.chase_now', '', true);$n$);

-- ---------------------------------------------------------------- 3. Admin, Agent desk, Review
create function public.server_agent_review(p_admin uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare f agent_findings;
begin
  perform app.assert_admin(p_admin);
  if p ? 'wrong' then
    update agent_findings set state = 'wrong', settled_at = now() where id = (p ->> 'wrong')::uuid returning * into f;
    if f.id is null then raise exception 'Unknown line' using errcode = 'P0002'; end if;
    update agent_lessons set active = false where source_key = f.source_key;
    if f.kind = 'promise' then   -- and its run does not write to them
      update agent_escalations set status = 'cancelled', finished_at = now(), outcome = 'An Admin said that this is not a promise.'
       where source = 'routine' and status = 'queued' and source_ref like 'promise:' || f.convo || '@' || floor(extract(epoch from f.at))::bigint || '%';
    end if;
  end if;
  return jsonb_build_object(
    'messages', (select count(*) from app.agent_out(now() - interval '7 days', now())),
    'read', (select count(*) from agent_findings where kind = 'review' and at > now() - interval '7 days'),
    'problems', (select count(*) from agent_findings where state in ('open', 'fixed', 'noted') and at > now() - interval '7 days'),
    'open', (select count(*) from agent_findings where state = 'open'),
    'rows', coalesce((select jsonb_agg(to_jsonb(r) order by (r.state = 'open') desc, r.at desc) from (
        select x.id, x.kind, x.role, x.convo, app.convo_words(x.convo) as who, x.said, x.detail, x.at, x.state,
               (select l.lesson from agent_lessons l where l.source_key = x.source_key and l.active) as lesson
          from agent_findings x where x.state in ('open', 'fixed', 'noted') and x.at > now() - interval '30 days' order by (x.state = 'open') desc, x.at desc limit 100) r), '[]'::jsonb));
end $$;

revoke all on function app.promise_kind(text), app.promise_time(text), app.agent_out(timestamptz, timestamptz), app.promise_kept(text, timestamptz, text, timestamptz), app.convo_words(text),
  app.agent_promise_sweep(timestamptz), app.agent_over_person_rows(timestamptz), app.agent_day_check(timestamptz), app.review_cases(text, timestamptz), app.lesson_ok(text), app.review_rule_ok(text),
  app.review_save(text, jsonb, timestamptz), app.agent_audit_sweep(timestamptz), public.server_agent_review(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.promise_kind(text), app.promise_time(text), app.agent_out(timestamptz, timestamptz), app.promise_kept(text, timestamptz, text, timestamptz), app.convo_words(text),
  app.agent_promise_sweep(timestamptz), app.agent_over_person_rows(timestamptz), app.agent_day_check(timestamptz), app.review_cases(text, timestamptz), app.lesson_ok(text), app.review_rule_ok(text),
  app.review_save(text, jsonb, timestamptz), app.agent_audit_sweep(timestamptz), public.server_agent_review(uuid, jsonb) to service_role;
