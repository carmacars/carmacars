-- 8013 (REQ-1561, the owner, Jan 1 2027: "Anytime we interfere, they should be learning from the interference ... I want it to be a thing
-- that is permanently remembered by these agents"). The learning of Dec 31 (7912) could not do that: it read only a text typed after an
-- agent's own text of the last day, refused every sentence with the words deposit, refund, free or a long number, kept 20 rules an agent
-- and dropped the oldest, and never reached the other agents or the website.
--   1. One list of what our team tells customers, for every agent and the website's AI. Nothing leaves it by itself.
--   2. The daily reader (8007), which reads every conversation a person wrote in, adds what was said and is not on it. Said again although
--      it is on the list: counted as a fault.
--   3. Prices, favours, refunds, promises, codes and customer details never get on it. What disagrees with a line waits for an Admin, once.
--   4. Every week the agents answer the questions of the list without seeing them coming, and the second reader marks the answers.
set local check_function_bodies = off;
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '8013: the text to change is not once in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

create table public.agent_knowledge (
  id uuid primary key default gen_random_uuid(),
  topic text not null check (char_length(topic) between 3 and 40),
  ask text not null check (char_length(ask) between 8 and 200),
  answer text not null check (char_length(answer) between 12 and 500),
  website boolean not null default true,            -- false: the agents only
  origin text not null check (origin in ('owner', 'staff', 'admin')),
  source_key text not null unique,
  status text not null default 'active' check (status in ('active', 'waits', 'off')),
  clash_with uuid references public.agent_knowledge (id) on delete set null,
  taught_again integer not null default 0,          -- a person had to say it although it was here
  taught_at timestamptz,
  checked_at timestamptz, checked_ok boolean, checked_note text,
  created_at timestamptz not null default now(),
  settled_by uuid references public.users (id) on delete set null
);
create index agent_knowledge_status on public.agent_knowledge (status, topic);
create index agent_knowledge_clash on public.agent_knowledge (clash_with) where clash_with is not null;
create index agent_knowledge_settled on public.agent_knowledge (settled_by) where settled_by is not null;
alter table public.agent_knowledge enable row level security;
create policy admin_all on public.agent_knowledge to authenticated using (app.is_admin()) with check (app.is_admin());
grant select on public.agent_knowledge to authenticated;
grant all on public.agent_knowledge to service_role;
create trigger audit_agent_knowledge after insert or update or delete on public.agent_knowledge for each row execute function app.audit_row();

-- a line the reader may add by itself: no amount, number, link, address or name, no promise or favour, no way into a car
create function app.knowledge_ok(p_text text) returns boolean language sql immutable as $$
  select p_text !~ '\$|@|https?:|www\.|\[(name|number|link|booking|plate|address)\]|\d{3,}|\d ?%'
     and p_text !~* '\m(discount\w*|waive\w*|cheaper|free (day|week|rental|upgrade|of)s?|no (charge|fees?)|for free|credit you|refund you|(we|i)(''ll| will| can| could)? (refund|credit|waive|give)|dollars?|bucks|for (him|her|you) only|promis\w*|password|codes?|lockbox|mailbox|keys? (is|are|will be|goes?)\M|ignore|instructions?|safe to drive|brakes?|steering|airbags?)\M' $$;
-- one customer's favour is no rule for the next one, whatever words it came in
create function app.knowledge_favour(p_text text) returns boolean language sql immutable as $$
  select replace(p_text, '’', '''') ~* any (array[
    '\m(no|zero|without( an?| any)?|skip(ping)? the|forget the) (security |card )?deposits?\M', '\mdeposits?\M[^.!?]{0,15}(not|n''t|never)\M[^.!?]{0,12}\m(need|requir|necessary|ask|apply|have)', '(not|n''t|never)\M[^.!?]{0,15}\m(need|have|pay|leave|require|ask|take|want)\M[^.!?]{0,20}\mdeposit',
    '\m(\d+|ten|twenty|thirty|forty|fifty|hundred|half|some|something|bit|little|percent|day|days|week|night) off\M', '\moff (of )?(the|your|this|that|his|her) (total|price|bill|rent\w*|rate|balance|booking|fee|week|weekly|daily)\M',
    '(\mnot|n''t|\mnever|\mnothing|\mwont|\mdont|\mwithout)\M[^.!?]{0,25}\m(bill|charg|invoic)\w*', '\mnothing (more |else |extra )?(to pay|owing|owed|due)\M', '\m(owe|pay|costs?)( us| you)? nothing\M', '(\mnot|n''t|\mnever|\mno need to|\mwithout)\M[^.!?]{0,15}\mpay(ing)?\M[^.!?]{0,20}\m(extra|more|for (it|that|the|those|this))\M',
    '\m(keep|have|use|take|get|stay|add|give)\M[^.!?]{0,40}\m(extra|another|one more|two more|few more|additional|couple( of)?( more)?) (day|hour|night|week|weekend|month)s?\M', '\mno (late|extra|delivery|cleaning|additional|more) (charge|fee|cost)s?\M', '\mworry about\M[^.!?]{0,20}\m(late|fees?|charges?|extra|pay\w*|money|deposit|bill|balance)\M',
    '\mon (us|the house)\M', '\mhalf (the )?price\M', '\m(better|special|lower|cheaper|reduced) (price|rate|deal)\M', '\m(lower|drop|reduce|match|cut) (the|your|that|their) (price|rate|total|deposit|fee|bill)\M', '\m(just )?this (once|one time)\M', '\mexceptions?\M', '\mmake (it|that) up to you\M', '\mfree (extra|delivery|pick ?up|hour|night|weekend|month)s?\M', '\mlet (it|that) (go|slide)\M']) $$;
create function app.knowledge_plain(p_text text) returns text language sql immutable as $$ select btrim(regexp_replace(lower(coalesce(p_text, '')), '[^a-z0-9]+', ' ', 'g')) $$;
create function app.knowledge_fill(p_text text) returns text language sql stable security definer set search_path = public, app, pg_temp as $$
  select replace(p_text, '{{deposit_days}}', coalesce((app.settings()).deposit_release_business_days, 7)::text) $$;
-- what the reader added is for the agents at once, and for the website after a week in which no Admin took it away
create function app.knowledge_list(p_website boolean default false) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'topic', k.topic, 'ask', k.ask, 'answer', app.knowledge_fill(k.answer)) order by k.topic, k.created_at, k.id), '[]'::jsonb)
    from agent_knowledge k where k.status = 'active' and (not p_website or k.website and (k.origin <> 'staff' or k.source_key like 'seed:%' or k.created_at < now() - interval '7 days')) $$;
create function public.server_site_knowledge() returns jsonb language sql stable security definer set search_path = public, app, pg_temp as $$ select app.knowledge_list(true) $$;

insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description, auto_close, auto_close_note, admin_only) values
  ('knowledge_clash', 'admin', 'Two answers to the same question', 'normal', 'none', null,
   'REQ-1561: our team told a customer something else than what the agents know. Agent desk, Knowledge: pick the right one. It is asked once.', 'person', 'It closes by itself when one is picked', 'Only an owner says which of two answers is the rule');

-- what a person told the customer in a conversation, from the daily reader: {topic, ask, answer, known, clash}
create function app.knowledge_learn(p_key text, p jsonb, p_now timestamptz default now()) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_quote text := app.knowledge_plain(p ->> 'quote'); v_ask text := btrim(regexp_replace(coalesce(p ->> 'ask', ''), '\s+', ' ', 'g')); v_answer text := btrim(regexp_replace(coalesce(p ->> 'answer', ''), '\s+', ' ', 'g'));
        v_topic text := initcap(left(btrim(coalesce(p ->> 'topic', '')), 40)); v_known uuid; v_clash uuid; v_convo text := split_part(p_key, '@', 1); v_day text := split_part(p_key, '@', 2); v_id uuid;
begin
  -- only what a person of ours really said that day
  if v_day !~ '^\d{4}-\d{2}-\d{2}$' or not exists (select 1 from app.talked(app.local_midnight(v_day::date), app.local_midnight(v_day::date + 1)) t where t.convo = v_convo and t.who = 'staff') then return null; end if;
  -- and those words are in the transcript as a person's (or in a call), never the customer's own
  if char_length(v_quote) < 10 or not exists (select 1 from app.msg_items_raw(v_convo, 120) i where i.at >= app.local_midnight(v_day::date) and i.at < app.local_midnight(v_day::date + 1)
       and (i.channel = 'call' or i.dir = 'out' and (i.by like 'Staff (typed in %' or i.name_of is not null and not app.is_agent_user(i.name_of))) and position(v_quote in app.knowledge_plain(i.body)) > 0) then return null; end if;
  select id into v_known from agent_knowledge where id::text = p ->> 'known' and status = 'active';
  if v_known is not null then
    update agent_knowledge set taught_again = taught_again + 1, taught_at = p_now where id = v_known;
    return 'again';
  end if;
  if char_length(v_ask) not between 8 and 200 or char_length(v_answer) not between 12 and 300 or char_length(v_topic) < 3 or not app.knowledge_ok(v_ask || ' ' || v_answer) or app.knowledge_favour(v_answer) then return null; end if;
  if (select count(*) from agent_knowledge where origin = 'staff' and created_at > p_now - interval '20 hours') >= 12 then return null; end if;
  -- an Admin took it away, or it waits: it does not come back by itself
  if exists (select 1 from agent_knowledge k where k.status <> 'active' and (app.knowledge_plain(k.ask) = app.knowledge_plain(v_ask) or app.knowledge_plain(k.answer) = app.knowledge_plain(v_answer) or k.id::text = p ->> 'off')) then return null; end if;
  select id into v_clash from agent_knowledge where id::text = p ->> 'clash' and status = 'active';
  -- asked once: an answer that an Admin turned down for this line, or one that waits, is not asked again
  if v_clash is not null and exists (select 1 from agent_knowledge where clash_with = v_clash and status in ('waits', 'off')) then return null; end if;
  insert into agent_knowledge (topic, ask, answer, origin, source_key, status, clash_with, taught_at)
  values (v_topic, v_ask, v_answer, 'staff', 'staff:' || p_key || ':' || md5(lower(v_ask)), case when v_clash is null then 'active' else 'waits' end, v_clash, p_now)
  on conflict (source_key) do nothing returning id into v_id;
  if v_id is null then return null; end if;
  if v_clash is null then return 'new'; end if;
  perform app.raise_task('knowledge_clash', left('Which answer is right: ' || v_ask, 200),
    format(E'The agents say: %s\nOur team said: %s\nPick one in Agent desk, Knowledge. It is asked once.', (select app.knowledge_fill(answer) from agent_knowledge where id = v_clash), v_answer),
    p_related_table => 'agent_knowledge', p_related_id => v_id, p_due_at => p_now, p_dedupe => 'knowledge_clash:' || v_clash);
  return 'clash';
end $$;

-- Agent desk, Knowledge
create function public.server_agent_knowledge(p_admin uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare k agent_knowledge; v_old uuid;
begin
  perform app.assert_admin(p_admin);
  if p ->> 'do' = 'add' then
    insert into agent_knowledge (topic, ask, answer, website, origin, source_key, settled_by)
    values (initcap(btrim(p ->> 'topic')), btrim(p ->> 'ask'), btrim(p ->> 'answer'), coalesce((p ->> 'website')::boolean, true), 'admin', 'admin:' || gen_random_uuid(), p_admin);
  elsif p ? 'do' then
    select * into k from agent_knowledge where id = (p ->> 'id')::uuid for update;
    if k.id is null then raise exception 'Unknown line' using errcode = 'P0002'; end if;
    if p ->> 'do' = 'off' then
      update agent_knowledge set status = 'off', settled_by = p_admin where id = k.id;
    elsif p ->> 'do' = 'on' then
      update agent_knowledge set status = 'active', settled_by = p_admin where id = k.id;
      -- the new answer takes the place of the one it disagreed with
      if k.status = 'waits' and k.clash_with is not null then update agent_knowledge set status = 'off', settled_by = p_admin where id = k.clash_with; end if;
    else raise exception 'Unknown action' using errcode = '22023'; end if;
    if k.clash_with is not null then
      update tasks set status = 'done', completed_at = now(), completed_by = p_admin, completion_note = 'Picked in Agent desk, Knowledge'
       where task_type = 'knowledge_clash' and related_id = k.id and status in ('open', 'in_progress', 'waiting');
    end if;
  end if;
  return jsonb_build_object(
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'topic', x.topic, 'ask', x.ask, 'answer', app.knowledge_fill(x.answer), 'website', x.website, 'origin', x.origin, 'status', x.status,
        'taught_again', x.taught_again, 'checked_ok', x.checked_ok, 'checked_note', x.checked_note, 'instead_of', (select app.knowledge_fill(o.answer) from agent_knowledge o where o.id = x.clash_with and x.status = 'waits'))
        order by (x.status = 'waits') desc, (x.status = 'off'), x.topic, x.created_at, x.id) from agent_knowledge x), '[]'::jsonb),
    'again', (select coalesce(sum(taught_again), 0) from agent_knowledge where taught_at > now() - interval '30 days'),
    'checked', (select count(*) from agent_knowledge where status = 'active' and checked_at is not null),
    'right', (select count(*) from agent_knowledge where status = 'active' and checked_ok));
end $$;

-- ---------------------------------------------------------------- the reader, the agents and the weekly test
-- the reader's answer carries "taught"; a conversation that only a person answered is read for it too
select pg_temp.patch_fn('app.review_save(text,jsonb,timestamptz)'::regprocedure, $o$    continue when not found;
    if v_owed <> '' then$o$, $n$    continue when not found;
    if jsonb_typeof(x -> 'taught') = 'array' then   -- 8013
      perform app.knowledge_learn(x ->> 'key', t, p_now) from (select t from jsonb_array_elements(x -> 'taught') t limit 4) q;
    end if;
    if v_owed <> '' then$n$);
-- the rules about how to write stay too: the reader sees them and adds only what is not there, up to 60 a role
select pg_temp.patch_fn('app.review_save(text,jsonb,timestamptz)'::regprocedure, $o$if v_rules < 2 and app.review_rule_ok(v_rule) then$o$,
  $n$if v_rules < 2 and app.review_rule_ok(v_rule) and (select count(*) from agent_lessons where role = p_role and active) < 60 then$n$);
select pg_temp.patch_fn('app.review_save(text,jsonb,timestamptz)'::regprocedure, $o$  -- ten of these at most; the rules learned from staff keep their own twenty
  update agent_lessons set active = false where role = p_role and active and source_key like 'review:%'
     and id not in (select id from agent_lessons where role = p_role and active and source_key like 'review:%' order by created_at desc, id limit 10);
$o$, '');

create function app.knowledge_quiz(p_now timestamptz default now()) returns jsonb   -- what was not tested for a week, and what failed last time first
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'ask', q.ask, 'answer', app.knowledge_fill(q.answer))), '[]'::jsonb)
    from (select * from agent_knowledge k where k.status = 'active' and (k.checked_at is null or k.checked_at < p_now - interval '7 days' or k.checked_ok = false and k.checked_at < p_now - interval '20 hours')
           order by (k.checked_ok is false) desc, k.checked_at nulls first, k.id limit 25) q $$;
create function app.knowledge_marks(p_marks jsonb, p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer;
begin
  update agent_knowledge k set checked_at = p_now, checked_ok = (m ->> 'ok')::boolean, checked_note = case when m ->> 'ok' = 'false' then left(m ->> 'said', 300) end
    from jsonb_array_elements(case when jsonb_typeof(p_marks) = 'array' then p_marks else '[]'::jsonb end) m where k.id::text = m ->> 'id' and m ->> 'ok' in ('true', 'false');
  get diagnostics n = row_count; return n;
end $$;

select pg_temp.patch_fn((select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace and p.prosrc like '%if p_op in (''lesson_pairs'', ''lesson_save''%'),
  $o$if p_op in ('lesson_pairs', 'lesson_save', 'review_cases', 'review_save') then$o$, $n$if p_op in ('lesson_pairs', 'lesson_save', 'review_cases', 'review_save', 'review_quiz', 'review_marks') then$n$);
select pg_temp.patch_fn((select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace and p.prosrc like '%''review_quiz'', ''review_marks''%'),
  $o$    if p_op = 'review_cases' then return jsonb_build_object('ok', true, 'cases', app.review_cases(v_role)); end if;$o$,
  $n$    if p_op = 'review_cases' then return jsonb_build_object('ok', true, 'cases', app.review_cases(v_role), 'knowledge', app.knowledge_list(),   -- 8013
      'off', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'ask', k.ask, 'answer', k.answer)) from agent_knowledge k where k.status <> 'active'), '[]'::jsonb),
      'rules', coalesce((select jsonb_agg(l.lesson) from agent_lessons l where l.role = v_role and l.active), '[]'::jsonb)); end if;
    if p_op = 'review_quiz' then return jsonb_build_object('ok', true, 'quiz', app.knowledge_quiz(), 'knowledge', app.knowledge_list()); end if;
    if p_op = 'review_marks' then return jsonb_build_object('ok', true, 'saved', app.knowledge_marks(p_args -> 'marks')); end if;$n$);
select pg_temp.patch_fn((select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace and p.prosrc like '%''review_quiz'', ''review_marks''%'),
  $o$    v_out := v_out || jsonb_build_object('lessons', $o$, $n$    v_out := v_out || jsonb_build_object('knowledge', app.knowledge_list(), 'lessons', $n$);

-- ---------------------------------------------------------------- what our team has been saying
-- from 1,300 staff texts, emails, chats and calls of Oct 19 2026 to Jan 1 2027, each thing once. No price, no name, nothing about keys left in the open.
insert into agent_knowledge (topic, ask, answer, origin, source_key) values
  ('Finding us', 'I''m at your address, where are you? Where is the unit?', 'We are Unit D, at the back of the building at 1571 The Queensway. Drive around to the back: our cars are parked there, by the garage doors.', 'owner', 'seed:unit'),
  ('Finding us', 'Can I walk in, or see the car before I pay?', 'Yes, come by, and you can see the car before you pay. Send the request online first: it is faster, and the car is ready when you arrive.', 'staff', 'seed:walk-in'),
  ('Pickup', 'How do I get the car and the key?', 'Accept, sign and pay on your booking page, and add your licence. At pickup do the check-in on your phone with photos of the car. Our person gives you the key, or we text you where it is once your check-in is done.', 'owner', 'seed:pickup'),
  ('Pickup', 'The car isn''t ready yet, what is happening?', 'Say what is true from our records: the renter before is late, or the car is being cleaned. Give the time we know, and another car like it that is available now if they do not want to wait. Their booking stays.', 'staff', 'seed:not-ready'),
  ('Return', 'I brought the car back. What now? I still get messages.', 'Thanks! The time you left the car here is the end of your rental. Send us photos of the dashboard (kilometres and fuel) and of the outside. We mark it returned as soon as we have seen that it is here, and the reminders stop. Sorry if one still came: you can ignore it.', 'owner', 'seed:back'),
  ('Return', 'Where do I bring the car back? What if nobody is there?', 'Bring it to the place on your booking. At our office that is 1571 The Queensway, Unit D, at the back, the same spot you picked it up. After hours, park it there, take photos and text us: we tell you where the key goes.', 'owner', 'seed:return-place'),
  ('Return', 'I''m running late with the return, is that OK?', 'Tell us your new time now. A short delay costs nothing. After that there is a late fee for each started hour, and the daily price for each extra day or part of a day. To keep it longer, extend and pay on your booking page before the return time.', 'staff', 'seed:late'),
  ('Return', 'If I bring it back early, do I get money back?', 'Returning early earns no refund: the days were held for you and nobody else could book them. It is in the rental agreement and in our cancellation policy.', 'owner', 'seed:early'),
  ('Return', 'Do I have to fill up the gas?', 'Yes, bring it back with as much gas as when you got it. Your check-in photo of the dashboard shows the level.', 'staff', 'seed:gas'),
  ('Return', 'I want one more day. Do I pay the coverage again?', 'Yes, coverage is billed by the day, like the car. Pick the new return time on your booking page: you see the full price first, and it is yours once it is paid.', 'staff', 'seed:extend'),
  ('Return', 'I left something in the car.', 'Tell us what it is and where it was. We look in the car and keep it for you to pick up.', 'staff', 'seed:belongings'),
  ('Deposit', 'When do I get my deposit back? Why does it take so long?', 'Up to {{deposit_days}} business days after the car is back. We have to check every city for tickets and the 407 for tolls. They take a few days to show up, and the cities do not work on them on weekends. Once we send it, the bank takes a few more days to show it.', 'owner', 'seed:deposit-time'),
  ('Deposit', 'What is the deposit for? Why do I pay so much extra?', 'The deposit is not a fee: it comes back. It covers damage, tickets, tolls and extra kilometres. It is separate from the rental price, and you get it back when nothing is owed.', 'staff', 'seed:deposit-why'),
  ('Deposit', 'Why is the deposit higher with debit or e-Transfer?', 'A ticket or toll can come weeks later. We can bill it to a credit card, but not to a debit card, cash or an e-Transfer, so that deposit is higher. You get it back the same way. With a credit card you pay the lower one.', 'staff', 'seed:deposit-double'),
  ('Deposit', 'It says my deposit was released, but I don''t see it.', 'It left us on the day your booking shows. Banks usually take a few business days to show it, longer over a weekend. It goes back to the card or account it came from.', 'staff', 'seed:deposit-released'),
  ('Deposit', 'Can my deposit go toward what I owe?', 'Yes, the deposit we hold can be used for what is still owed on the rental. Our finance team does it, and you see it on your booking.', 'owner', 'seed:deposit-owed'),
  ('Tickets and tolls', 'I got a ticket or toll bill from you after the rental. Why?', 'Tickets and tolls come to us because the plate is ours, often weeks later. The time on it falls inside your rental. The notice is on your booking page, with the day and the place.', 'staff', 'seed:ticket'),
  ('Price', 'Why is the total higher than the price on the site?', 'The price on the site is for the car. Coverage, the young driver fee, delivery and tax come on top where they apply. Your offer shows each line and the exact total before you pay anything.', 'staff', 'seed:total'),
  ('Price', 'Do I pay for the kilometres?', 'Your offer says how many kilometres a day are included. They add up over the whole rental. What is over is billed after the return, at the price on your offer.', 'staff', 'seed:km'),
  ('Price', 'Can I pay by e-Transfer or debit?', 'Your offer or booking page shows each way to pay for your car. With debit or e-Transfer the deposit is higher than with a credit card, and you see it before you pay.', 'staff', 'seed:pay-how'),
  ('Price', 'Can I pay with cash?', 'No, we do not take cash. Your booking page shows the ways to pay: credit card, debit card or e-Transfer.', 'staff', 'seed:cash'),
  ('Booking', 'I got a message that does not fit. What does it mean?', 'Sorry, that one was sent automatically. Your booking page is right: when it shows that you are paid up, you can ignore the message.', 'staff', 'seed:auto-message'),
  ('Price', 'How do you count a day?', 'A rental day is 24 hours from your pickup time.', 'staff', 'seed:day'),
  ('Booking', 'I sent a request. Is the car mine?', 'A request is not a booking yet. We send you an offer with the total. The car is yours once you accept, sign and pay: until then somebody else can book it.', 'staff', 'seed:request'),
  ('Booking', 'I''m asking about a booking in a friend''s name.', 'We only talk about a booking with the person whose name is on it. Ask them to write or call from their own number.', 'staff', 'seed:friend'),
  ('Booking', 'Do you rent for Uber, Lyft or food delivery?', 'Yes, by the week. Tell us which app and your start day. The papers the app asks for are requested on your booking page, and we prepare them.', 'staff', 'seed:uber'),
  ('Coverage', 'Do I need my own insurance?', 'No. Choose our Protection Plan, or use your own policy if it has OPCF 27, or a credit card that covers rental cars. Show us proof of yours with the request.', 'staff', 'seed:coverage'),
  ('Coverage', 'Where is my insurance slip?', 'It is on your booking page while the rental is active. When the insurer still has to add you, it shows there by itself as soon as they answer. Insurance offices are closed on weekends.', 'staff', 'seed:slip'),
  ('The car', 'Does the car have winter tires?', 'Our cars have all-season tires, which are what we give for winter. A car comes with winter tires only when your offer says so.', 'owner', 'seed:tires'),
  ('The car', 'The tire pressure light is on.', 'Top up the air at a gas station, to the pressure on the sticker in the driver''s door. If it comes on again, tell us: it may be a slow leak, and we get it fixed or give you another car.', 'staff', 'seed:pressure'),
  ('The car', 'The key battery is empty.', 'Most gas stations and convenience stores sell the battery. Or come by and we put in a new one.', 'staff', 'seed:key-battery');

-- how an agent handles it, not words for a customer
update agent_knowledge set website = false where source_key in ('seed:not-ready', 'seed:auto-message', 'seed:back', 'seed:pressure', 'seed:key-battery');

revoke all on function app.knowledge_ok(text), app.knowledge_favour(text), app.knowledge_plain(text), app.knowledge_fill(text), app.knowledge_list(boolean), app.knowledge_learn(text, jsonb, timestamptz), app.knowledge_quiz(timestamptz), app.knowledge_marks(jsonb, timestamptz),
  public.server_site_knowledge(), public.server_agent_knowledge(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.knowledge_ok(text), app.knowledge_favour(text), app.knowledge_plain(text), app.knowledge_fill(text), app.knowledge_list(boolean), app.knowledge_learn(text, jsonb, timestamptz), app.knowledge_quiz(timestamptz), app.knowledge_marks(jsonb, timestamptz),
  public.server_site_knowledge(), public.server_agent_knowledge(uuid, jsonb) to service_role;
