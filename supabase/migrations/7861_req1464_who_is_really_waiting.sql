-- 7861 (REQ-1464, owner Dec 26 2026: "There are still customers not getting responses." and "Make sure all of these misses and problems are being
-- fixed permanently across all agents"): who waits for us is worked out from the newest message of the customer, on every channel.
--   1. An automatic text or email, "we will get back to you" and "a person will reply" are no answer: the person still waits.
--   2. A message that came in while an agent was working, or just after its answer, is a new wait. A run covers only what was there when it began.
--   3. A done mark covers only the messages that were on the screen when it was pressed.
--   4. Everyone who waits longer than the limit of Program settings raises an alert, on every channel (it was texts and calls only).
--   5. The runner says when 80% of the agents' money of the day is used.
--   6. An agent reads that a deposit was waived, so that it never denies one that is asked for.
--   7. The same refund asked by an agent again after the first one was paid is refused, and the refusal names the first one.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7861: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1. words that only say that somebody will answer. Every sentence must be one of these; one sentence that says more is an answer.
create function app.msg_stall(p_body text) returns boolean
language sql immutable set search_path to 'public', 'app', 'pg_temp' as $$
  with s as (
    select btrim(regexp_replace(x, '^\s*(hi|hey|hello|thanks|thank you|carmacars( automatic reply)?)\M[^.!?,:]{0,30}[,:!]\s*', '', 'i')) as t
      from regexp_split_to_table(regexp_replace(regexp_replace(translate(coalesce(p_body, ''), chr(8217) || chr(8216), ''''''), '''ll\M', ' will', 'gi'), '''re\M', ' are', 'gi'),
             '(?<=[.!?])\s+|\n+') x)
  -- every pattern is the whole sentence: "Got your message, yes you can" and "I will call them and extend it" say more
  select coalesce(bool_and(t !~ '\$ ?[0-9]|[0-9]{1,2}(:[0-9]{2})? ?[ap]\.?m\M' and t ~* any (array[
      '^((it''s|this is) )?carmacars[.!]?$', '^(hi|hey|hello)( (?!yes|no|your)[a-z''-]+){0,2}[,.!]*$', '^((noted|got it)(,? (thanks|thank you))?|(thanks|thank you)( (so much|again|a lot|(?!yes|no|you)[a-z''-]+))?( for (your|the|reaching|writing|contacting|texting|calling)( [a-z]+){0,2})?)[.!]?$',
      '^(we are |i am )?(so |very )?sorry (for|about) (the|any|that|this|your)( [a-z]+){0,2}[.!]?$',
      '\m(get|gets|getting) (right )?back to you\M', '\m(we|i|they|someone|somebody|person|human|team|staff|agents?|manager|colleague|salesperson|representative)\M[^.!?]{0,30}\mwill (be with you|be in touch|reply|respond|follow up|contact you|reach out)\M',
      '^(we|i|they|someone|somebody|((a|an|our|the|one of our) )?((real|human|live) )?(person|human|team|staff|agents?|manager|colleague|salesperson|representative))\M[^.!?,]{0,30}\m(will ((quickly|just|also) )?(confirm|call|text|message|answer|check|look|help|ask|review|update|let)|is on|are on|(is|are|am) (checking|looking|reviewing|working))' || k.tail,
      '^(ok(ay)?|sure|noted|got it)?,? ?(just |please )?(let me|will|going to) (confirm|check|look|ask|review|update|let you know|find out)' || k.tail,
      '^(ok(ay)?|sure|noted|got it)?,? ?(still |just |please )?(checking|looking into|working|hold on|hang on|bear with|give (me|us))' || k.tail,
      '^((we|i) )?(have )?(got|received|have) your (message|voicemail|text|email|call)(,? (thanks|thank you|and (we )?will (reply|respond|call)[^,]*))?[.!]?$', 'missed your call(,? (and )?(we|i) will (call|text)' || k.tail || '|[.!]?$)', '^(just )?one (moment|sec|second|minute)( please)?[.!]?$',
      'are (all )?here: ?(https?://)?(www\.)?carmacars\.ca/account', 'save us as a contact', '^(just )?reply here( any ?time| with any questions?| if you (have|need)[^.!?,]{0,30})*[.!]?$', '^reply stop\M', '^((is|was) there |do you need |can (we|i) help( you)? with )?anything else[^.!?,]{0,20}\?$', 'this is the carmacars assistant'])), false)
    -- words that only fill up such a sentence
    from s cross join (select '( (you|me|us|it|this|that|them|on|into|at|with|for|and|let|know|back|here|the|my|our|your|a|an|few|rest|details|team|manager|minutes?|moment|request|message|respond|reply|get|update|check|see|please|shortly|soon|now|today|tomorrow|right|away|asap|by|text|phone|email))*[.!]?$' as tail) k where t ~ '[A-Za-z0-9]'
$$;
-- "Ok thanks" and STOP: nothing is asked. "Ok" alone is not one: it can be the yes to an offer.
create function app.msg_closer(p_body text) returns boolean
language sql immutable set search_path to 'public', 'app', 'pg_temp' as $$
  select (x.t ~ '^((ok|okay|k|kk|thanks|thank you|thank u|thx|ty|great|perfect|awesome|cool|got it|sounds good|no problem|np|much|so|very|a lot|for|your|the|help|ya|yeah|alright|see|then|appreciate it|have a good|have a great|day|night|one|you too|bye|sir|man|bro)( +|$))+$'
           and x.t ~ '\m(thanks|thank|thx|ty|appreciate|have a|bye)\M')
      or x.t ~ '^(stop|stopall|unsubscribe)$' or coalesce(p_body, '') ~* '^(liked|loved|emphasized|laughed at) (“|"|an image)'
    from (select btrim(regexp_replace(regexp_replace(lower(coalesce(p_body, '')), '[^a-z ]', ' ', 'g'), ' +', ' ', 'g')) as t) x
$$;
-- the notices that are somebody's decision on what the customer asked: an offer with its price, a yes or a no. A reminder or a receipt is not one.
create function app.msg_code_answers(p_code text) returns boolean language sql immutable as $$
  select coalesce(p_code, '') in ('offer_sent', 'renter_offer_ready', 'renter_request_declined', 'renter_request_needs_info', 'renter_extension_approved',
    'renter_extension_declined', 'renter_change_proposed', 'renter_change_request_approved', 'renter_change_request_declined')
$$;
-- an item of a conversation that answers: typed by a person or an agent, an answer of the site, or a real call. The rule holds from here on.
create function app.msg_talks(p_id text, p_dir text, p_channel text, p_body text) returns boolean
language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare a phone_activity; v_kind text;
begin
  if left(p_id, 1) = 't' then
    select * into a from phone_activity where id = substr(p_id, 2)::uuid;
    -- a call that was picked up and in which somebody of ours spoke, however short
    if a.kind = 'call' then
      return not coalesce(a.missed, false) and coalesce(a.duration_seconds, 30) >= case when a.answered_at is null then 30 else 10 end
         and case when jsonb_typeof(a.transcript) = 'array' and jsonb_array_length(a.transcript) > 0
                  then exists (select 1 from jsonb_array_elements(a.transcript) e where e ->> 'who' is distinct from 'them') else true end;
    end if;
    if p_dir <> 'out' then return false; end if;
    -- the kind is on the text once it is sent through the site ('staff', 'auto_reply' or the code of the notice); a text from the Quo app has none
    v_kind := coalesce(a.sms_kind, (select o.kind from phone_outbox o where o.id = a.outbox_id), 'staff');
    if app.msg_code_answers(v_kind) then return true; end if;
    -- a pay link that a person sent; the one of the collection round has no sender
    if v_kind = 'pay_link' then return a.sent_by is not null; end if;
    return v_kind in ('staff', 'auto_reply', 'recruit') and not app.quo_fixed_text(p_body) and not app.msg_stall(p_body)
       -- the text after a missed call answers only when the FAQ or the assistant had the answer
       and not exists (select 1 from missed_call_replies m where m.outbox_id = a.outbox_id and coalesce(m.how, '') not in ('faq', 'assistant'));
  end if;
  if p_dir <> 'out' then return false; end if;
  if left(p_id, 1) = 'm' then
    select m.template_code into v_kind from messages m where m.id = substr(p_id, 2)::uuid;
    if exists (select 1 from messages m where m.id = substr(p_id, 2)::uuid and m.sent_by is null and m.subject like 'Payment for booking %') then return false; end if;   -- the collection round
    return case when v_kind is null then not app.msg_stall(p_body) else app.msg_code_answers(v_kind) end;
  end if;
  return not app.msg_stall(p_body);
end $$;

create function app.waits_from() returns timestamptz language sql immutable as $$ select timestamptz '2026-12-26 00:00 America/Toronto' $$;

create or replace function app.msg_summary(p_convo text, p_read timestamptz)
returns table(body text, at timestamptz, dir text, last_by text, last_out timestamptz, first_in_after timestamptz, unread integer)
language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
#variable_conflict use_column
begin
  return query
  with raw as materialized (select i.id, i.body, i.at, i.dir, i.by, i.name_of, i.channel from app.msg_items_raw(p_convo, 60) i),
       -- 7861: the newest words of theirs that ask for something: "ok thanks" does not, except as the answer to a question of ours. Read from
       -- the newest item back and stopped at the first that counts: this runs for every conversation of the Messages list.
       newest as (select z.at from (select r.* from raw r where r.dir = 'in' order by r.at desc offset 0) z
                   where z.channel = 'call' or not app.msg_closer(z.body)
                      or (select p.body ~ '[?]' from raw p where p.dir = 'out' and p.at < z.at order by p.at desc limit 1) limit 1),
       -- from there on only a real answer counts. A team chat has no answers.
       strict as (select coalesce((select n.at > app.waits_from() and left(p_convo, 2) <> 'g:' from newest n), false) as on),
       o as (select case when s.on then (select z.at from (select r.* from raw r where r.dir = 'out' or (r.dir = 'in' and r.channel = 'call') order by r.at desc offset 0) z
                                          where case when z.at > app.waits_from() then app.msg_talks(z.id, z.dir, z.channel, z.body) else z.dir = 'out' end limit 1)
                         else (select max(r.at) from raw r where r.dir = 'out') end as last_out from strict s),
       q as materialized (select r.*, case when not s.on or r.at < o.last_out then r.dir
                                           when r.at = o.last_out and r.channel = 'call' then 'out' when r.at = o.last_out then r.dir
                                           when r.dir = 'out' then 'auto'
                                           when r.dir = 'in' and r.at > (select n.at from newest n) then 'closer'
                                           else r.dir end as says from raw r, strict s, o),
       w as (select min(q.at) as since from q, o where q.says = 'in' and q.at > coalesce(o.last_out, '-infinity'::timestamptz)),
       -- somebody waits and our automatic line came after: the list shows their words
       l as (select q.body, q.at, q.says as dir, q.by, q.name_of from q, w where not (q.says in ('auto', 'closer') and w.since is not null) order by q.at desc limit 1)
  select l.body, l.at, case l.dir when 'auto' then 'out' when 'closer' then 'in' else l.dir end, case when l.name_of is null then l.by else app.sent_by_line(l.name_of) end, o.last_out, w.since,
         (select count(*)::int from q where q.says in ('in', 'closer')
             and q.at > greatest(coalesce(p_read, '-infinity'::timestamptz), coalesce(o.last_out, '-infinity'::timestamptz), app.msg_staff_epoch()))
    from o cross join w left join l on true;
end $$;

-- 2. a run covers only the words that were there when it began
select pg_temp.patch_fn('app.agent_waits(uuid,timestamptz)'::regprocedure,
  $q$and not (r.status not in ('queued', 'running') and r.finished_at < w.last_in and r.created_at < w.last_in)$q$,
  $q$and not (r.status not in ('queued', 'running') and r.created_at < w.last_in and (r.finished_at < w.last_in or w.last_in > app.waits_from()) /* 7861 */)$q$);
-- the site answers what it can in seconds: who still waits after 3 minutes is the agents'
select pg_temp.patch_fn('app.agent_waits(uuid,timestamptz)'::regprocedure,
  $q$then interval '2 minutes' else interval '10 minutes' end$q$, $q$then interval '2 minutes' else interval '3 minutes' end$q$);
-- a number that said STOP gets no text, and Mark answered on the phone line covers what was there: what they last sent by phone waits for nobody
create function app.phone_wait_over(p_convo text, p_last timestamptz) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select exists (select 1 from phone_threads t
                  where p_convo in ('r:' || t.renter_id, 'o:' || t.owner_id, 'l:' || t.lead_id, 'p:' || t.id) 
                    and exists (select 1 from phone_activity a where a.thread_id = t.id and a.direction = 'in' and a.started_at = p_last
                                  and (t.answered_mark_at >= p_last or (t.opted_out_at is not null and a.kind = 'text'))))
$$;
select pg_temp.patch_fn('app.agent_waits(uuid,timestamptz)'::regprocedure, $q$and coalesce(w.last_in, w.waiting) < p_now - interval '2 minutes'$q$,
  $q$and coalesce(w.last_in, w.waiting) < p_now - interval '2 minutes' and not app.phone_wait_over(w.convo, coalesce(w.last_in, w.waiting)) /* 7861 */$q$);
select pg_temp.patch_fn('app.agent_waits(uuid,timestamptz)'::regprocedure, $q$where v.last_in is null and q.dir = 'in' order by$q$, $q$where v.last_in is null and q.dir = 'in' and not app.msg_closer(q.body) order by$q$);

-- 3 and the same rule for the phone line's own list
create or replace function app.unanswered_rows(p_now timestamptz default now()) returns table(thread_id uuid, waiting_since timestamptz, kind text, preview text)
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select t.id, x.at, x.kind, x.preview
    from phone_threads t
    join lateral (select a.started_at at, case when a.kind = 'call' then 'missed_call' else 'text' end kind, a.body,
                         case when a.kind = 'call' then coalesce('Voicemail: ' || left(a.voicemail_text, 140), 'Missed call') else left(a.body, 160) end preview
                    from phone_activity a
                   where a.thread_id = t.id and a.direction = 'in' and (a.kind = 'text' or (a.missed and not a.missed_handled))
                     and not (a.kind = 'text' and a.started_at > app.waits_from() and app.msg_closer(a.body))   -- 7861
                   order by a.started_at desc limit 1) x on true
   where t.last_at > p_now - interval '14 days' and t.match_kind <> 'staff' and t.opted_out_at is null and not t.automated
     and x.at > coalesce(t.answered_mark_at, '-infinity'::timestamptz)
     and not exists (select 1 from phone_activity o where o.thread_id = t.id and o.started_at >= x.at
                       and (o.direction = 'out' or (o.kind = 'call' and not coalesce(o.missed, false)))
                       and (x.at <= app.waits_from() or app.msg_talks('t' || o.id, o.direction, o.kind, o.body)))   -- 7861
$$;
select pg_temp.patch_fn('app.unanswered_done(uuid,jsonb)'::regprocedure, $q$set answered_mark_at = now(), answered_mark_by$q$,
  $q$set answered_mark_at = least(now(), coalesce(nullif(p ->> 'seen', '')::timestamptz, now())) /* 7861: only what was on the screen */, answered_mark_by$q$);
select pg_temp.patch_fn('app.unanswered_done(uuid,jsonb)'::regprocedure, $q$where thread_id = v_id and missed and not missed_handled;$q$,
  $q$where thread_id = v_id and missed and not missed_handled and started_at <= coalesce(nullif(p ->> 'seen', '')::timestamptz, now());$q$);

-- 4. the other channels: one list, and the same alert
create function app.waiting_elsewhere(p_now timestamptz default now()) returns table(convo text, waiting_since timestamptz, kind text, name text, ref text, preview text)
language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' set jit to 'off' as $$
#variable_conflict use_column
declare v_viewer uuid;
begin
  select u.id into v_viewer from users u where app.user_is_admin(u.id) order by (exists (select 1 from agent_roles r where r.user_id = u.id)) desc, u.created_at limit 1;
  if v_viewer is null then return; end if;
  return query
  select x.convo, s.since, case x.kind when 'c' then 'chat' when 'l' then 'lead' else 'message' end, x.title, x.ref, case when x.last_dir = 'in' then left(x.last_body, 160) end
    from app.msg_list_rows(v_viewer) x
    -- a note of ours or a line of the site after their words: they still wait (as app.agent_waits)
    cross join lateral (select case when x.last_dir = 'in' then x.waiting_since else (select m.first_in_after from app.msg_summary(x.convo, null) m) end as since) s
   where x.kind in ('r', 'o', 'l', 'c') and x.last_dir <> 'out' and s.since > greatest(p_now - interval '14 days', app.waits_from())
     and not app.convo_person_only(x.convo)
     and (x.kind <> 'c' or exists (select 1 from chat_conversations c where c.id = split_part(x.convo, ':', 2)::uuid and (c.status <> 'closed' or c.phone is not null or c.email is not null)))
     -- the phone line's list has their texts and calls
     and not exists (select 1 from app.unanswered_rows(p_now) u join phone_threads t on t.id = u.thread_id
                      where x.convo = case when t.renter_id is not null then 'r:' || t.renter_id when t.owner_id is not null then 'o:' || t.owner_id when t.lead_id is not null then 'l:' || t.lead_id end)
     and not app.phone_wait_over(x.convo, case when x.last_dir = 'in' then x.last_at else (select max(i.at) from app.msg_items_raw(x.convo, 60) i where i.dir = 'in' and not app.msg_closer(i.body)) end)
     -- an agent read it after they wrote and found nothing to answer
     and not exists (select 1 from agent_escalations e where e.source = 'inbox' and e.status = 'done' and e.source_ref like x.convo || '@%' and e.created_at >= x.last_at)
  union all
  select 'e:' || m.id, m.waiting, 'email', m.name, null::text, null::text from app.email_waits(p_now) m where m.waiting > app.waits_from()
     and not exists (select 1 from agent_escalations e where e.source = 'inbox' and e.status = 'done' and e.source_ref like 'e:' || m.id || '@%' and e.created_at >= m.waiting);
end $$;

-- a portal message, an email, a chat or a lead waits like a text does. A job of its own: slow or failed, it never holds up the alerts of texts and calls
create function app.job_unanswered_elsewhere(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare r record; n integer := 0; v_sla integer := (app.settings()).unanswered_sla_minutes;
begin
  for r in select w.* from app.waiting_elsewhere(p_now) w where w.waiting_since < p_now - make_interval(mins => v_sla) loop
    perform app.staff_alert('staff_unanswered', 'conversation', null, 'wait:' || r.convo || ':' || to_char(r.waiting_since, 'YYYYMMDDHH24MI'),
      left(format('%s is waiting for an answer', r.name), 140),
      left(format('%s, %s minutes ago: %s', initcap(r.kind), floor(extract(epoch from p_now - r.waiting_since) / 60), coalesce(r.preview, '')), 240),
      jsonb_build_object('path_admin', '/admin/unanswered', 'path_staff', '/staff/unanswered'));
    n := n + 1;
  end loop;
  return n;
end $$;
do $$ begin
  if to_regclass('cron.job') is not null then perform cron.schedule('carmacars-unanswered-elsewhere', '2-59/5 * * * *', 'select app.job_unanswered_elsewhere()'); end if;
end $$;
select pg_temp.patch_fn('app.unanswered_view(uuid,jsonb)'::regprocedure, $q$return jsonb_build_object('sla_minutes', v_sla, 'rows',$q$,
  $q$return jsonb_build_object('sla_minutes', v_sla,
    'others', coalesce((select jsonb_agg(jsonb_build_object('convo', w.convo, 'waiting_since', w.waiting_since, 'kind', w.kind, 'name', w.name, 'booking_number', w.ref, 'preview', w.preview,
                 'minutes', floor(extract(epoch from now() - w.waiting_since) / 60)::int, 'late', w.waiting_since < now() - make_interval(mins => v_sla)) order by w.waiting_since)
               from app.waiting_elsewhere(now()) w
              where w.kind <> 'email' or app.user_is_admin(p_by)), '[]'::jsonb), 'rows',$q$);

-- 5
select pg_temp.patch_fn('app.agent_op_pre7293(text,text,jsonb,text)'::regprocedure, $q$    if a ->> 'level' not in ('warn', 'pause') then$q$, $q$    if a ->> 'level' = 'day' then
      v_task := app.raise_task('agent_handback', 'The agents have used most of today''s money',
        format('$%s of today''s $%s is used. What is left is for customers who wait. When it is gone they get only the site''s own answers until midnight, so somebody must watch People, Unanswered.',
          case when a ->> 'spent' ~ '^[0-9]{1,6}(\.[0-9]{1,4})?$' then a ->> 'spent' else '?' end, case when a ->> 'credit' ~ '^[0-9]{1,6}(\.[0-9]{1,2})?$' then a ->> 'credit' else '?' end),
        null, null, null, null, null, null, null, 'high', 'agent_day:' || to_char(app.today(), 'YYYYMMDD'), 'admin', null, null);
      return jsonb_build_object('ok', true, 'todo', v_task);
    end if;
    if a ->> 'level' not in ('warn', 'pause') then$q$);

-- 6. what an agent reads of a booking: a waived deposit keeps its amount, so the amount alone does not say that it is asked for
select pg_temp.patch_fn('app.api_booking_row(uuid)'::regprocedure, $q$'deposit_recorded', ($q$, $q$'deposit_waived', (select b.deposit_waived_at is not null from bookings b where b.id = p_id), 'deposit_recorded', ($q$);
-- 7
select pg_temp.patch_fn('app.refund_ask_check(uuid,bigint,uuid)'::regprocedure, $q$  -- what was given back: the site's refunds$q$, $q$  -- 7861: an agent that asks again for what was just paid from the same purse (a person may)
  if exists (select 1 from agent_roles g where g.user_id = coalesce((select r.requested_by from refunds r where r.id = p_new), app.uid())) or (p_new is null and app.uid() is null) then
    select max(q.asked) into v_asked from (select max(r.created_at) as asked from refunds r left join payments o on o.id = r.payment_id
       where r.booking_id = p_booking and p_new is distinct from coalesce(r.gift_split_of, r.id) and r.status = 'paid' and r.created_at > now() - interval '60 days'
         and coalesce(o.purpose = 'deposit', false) = v_deposit
       group by coalesce(r.gift_split_of, r.id) having sum(r.amount_cents) = v_new) q;
    if v_asked is not null then
      raise exception 'A refund of % on this booking was already paid (asked on %): it is not asked twice. Look at the refunds on its Money tab', app.fmt_money(v_new),
        to_char(v_asked at time zone 'America/Toronto', 'Mon FMDD') using errcode = '23514';
    end if;
  end if;
  -- what was given back: the site's refunds$q$);
select pg_temp.patch_fn('app.refund_ask_check(uuid,bigint,uuid)'::regprocedure, $q$  v_paid bigint;$q$, $q$  v_paid bigint;
  v_asked timestamptz;$q$);
-- 8. "We are on it" leaves people waiting as much as "a person will reply": the chat asks how to reach them
select pg_temp.patch_fn('app.server_chat_handoff(text,text,text,boolean)'::regprocedure, $q$'We are on it. Leave your name and email or phone so we can reach you if you close the chat.'$q$, $q$'Leave your phone number or email so we can reach you if you close the chat.'$q$);
select pg_temp.patch_fn('app.server_chat_handoff(text,text,text,boolean)'::regprocedure, $q$'We are on it.'$q$, $q$'Leave your phone number or email so we can reach you if you close the chat.'$q$);
select pg_temp.patch_fn('app.server_chat_handoff_pre0370(text,text,text)'::regprocedure, $q$'We are on it. Leave your name and email or phone so we can reach you if you close the chat.'$q$, $q$'Leave your phone number or email so we can reach you if you close the chat.'$q$);
select pg_temp.patch_fn('app.server_chat_handoff_pre0370(text,text,text)'::regprocedure, $q$'We are on it.'$q$, $q$'Leave your phone number or email so we can reach you if you close the chat.'$q$);

do $$
declare f text;
begin
  foreach f in array array['app.msg_stall(text)', 'app.msg_closer(text)', 'app.msg_talks(text,text,text,text)', 'app.waits_from()', 'app.waiting_elsewhere(timestamptz)', 'app.msg_code_answers(text)', 'app.phone_wait_over(text,timestamptz)', 'app.job_unanswered_elsewhere(timestamptz)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
