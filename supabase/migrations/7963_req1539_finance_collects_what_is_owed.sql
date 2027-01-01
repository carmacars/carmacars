-- 7963 (REQ-1539, the owner, Jan 1 2027: "the finance agent is doing a horrible job with collecting the funds that are outstanding.")
-- Nobody asked for money that was owed: the Finance agent had no list of who owes, no way to write and no pay link, and its instructions said
-- that it writes to no renter. This file gives it all three.
--   app.collect_owed    who owes, per booking, from the one sum of REQ-1517 (payreq_part_max, booking_later_payable). An insurer's share is
--                       never in it. Why somebody is not asked stands beside the amount.
--   app.collect_rows    one line per person: what they owe, how often they were asked, when they are due for the next message.
--   app.agent_collect   every 20 minutes, 9 am to 8 pm: one item per person for the Finance agent (source_ref chase:..., so the limits on texts,
--                       the one line per person and the night stop of REQ-1500 count it too).
--   the pay link        the Finance and customer service agents make the website's own pay link for that person, for what is owed or less.
--                       It charges nothing: the renter pays on the page. No card charge, discount, refund or write-off comes of this.
--   app.collect_watch   who was asked often with no answer: one To do for a call, which closes by itself.
-- A booking note with "do not chase" keeps a booking out of it. "Only a person writes to this renter" does so as before (7787).

create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text, p_times integer default 1) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> p_times then raise exception '7963: % does not hold the text % times: %', p_fn, p_times, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;
-- the layer of a function that holds a text: the _preNNNN names differ on the live database
create or replace function pg_temp.layer(p_like text, p_text text) returns regprocedure language plpgsql as $$
declare v regprocedure[];
begin
  select array_agg(p.oid::regprocedure) into v from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.proname like p_like and position(p_text in p.prosrc) > 0;
  if coalesce(cardinality(v), 0) <> 1 then raise exception '7963: % functions like % hold: %', coalesce(cardinality(v), 0), p_like, left(p_text, 80); end if;
  return v[1];
end $$;

-- 1. who owes, per booking ---------------------------------------------------------------------------------------------------------------------
-- rental_cents: due by now (a payment plan: only the payments that are due). later_cents: charges after the rental, once no deposit is left to
-- take them from. pay_max: the most that one pay link may ask: the rental first, then the later charges (a link covers one of them, never both).
create function app.collect_owed(p_now timestamptz default now(), p_renter uuid default null)
returns table (booking_id uuid, booking_number text, renter_id uuid, rental_cents bigint, later_cents bigint, pay_max bigint, since timestamptz, hold text)
language sql stable security definer set search_path = public, app, pg_temp as $$
  with marked as materialized (   -- app.person_only, read once for everybody (it reads every note of every booking at each call)
    select coalesce(array_agg(distinct k.key) filter (where k.key is not null), '{}') as keys
      from bookings b join renters r on r.id = b.renter_id left join users u on u.id = r.user_id
      cross join lateral (values ('e:' || lower(btrim(r.email))), ('e:' || lower(btrim(u.email))), ('t:' || app.phone_e164(r.mobile)), ('t:' || app.phone_e164(u.phone))) k(key)
     where b.notes ~* '(only a person writes|do not reply) to this renter'
  )
  select b.id, b.booking_number, b.renter_id, m.rental, m.later, m.pay_max, greatest(m.since, b.pickup_at, (select max(coalesce(x.approved_at, x.requested_at)) from booking_extensions x where x.booking_id = b.id and x.declined_at is null and x.total_cents > 0)),
         case when b.notes ~* '\mdo not chase\M' then 'a note says: do not chase'
              when app.convo_person('r:' || b.renter_id) && (select k.keys from marked k) or app.convo_insurer('r:' || b.renter_id) then 'only a person writes to this renter'
              when b.do_not_email then 'nothing is sent for this booking'
              when app.insurer_request_open(b.id) then 'the insurer has not answered yet'
              when exists (select 1 from bookings y join etransfer_reports e on e.booking_id = y.id where y.renter_id = b.renter_id and e.status = 'open') then 'they say they paid: being checked'
              when exists (select 1 from bookings y join refunds f on f.booking_id = y.id where y.renter_id = b.renter_id and f.status in ('pending_approval', 'approved', 'processing')) then 'a refund is open'
              when exists (select 1 from bookings y join disputes d on d.booking_id = y.id where y.renter_id = b.renter_id and d.status in ('open', 'evidence_submitted')) then 'a card dispute is open'
              -- rental money that we gave back counts as owed again, and is often no debt (a cancelled extension, a price put right): a person lowers the total or takes the refund's word away
              when m.rental > 0 and exists (select 1 from payments q join payments g on g.parent_payment_id = q.id and g.kind = 'refund' and g.status = 'succeeded' where q.booking_id = b.id and q.purpose = 'booking_total')
                then 'we gave money back: the total may be too high'
              -- the car is back and we still hold a deposit: what is owed comes off it first
              when b.status::text = 'returned' and exists (select 1 from deposits d where d.booking_id = b.id and d.status in ('held', 'captured')) then 'the deposit is not settled yet'
         end
    from bookings b
    cross join lateral (select case when b.status::text = 'closed' then 0 else app.payreq_part_max(b.id, 'balance') end as open, app.booking_later_payable(b.id) as later offset 0) o
    -- asked once, and only when there is a rental part: it is the slow one
    cross join lateral (select case when o.open > 0 then app.booking_pay_schedule(b.id, p_now) end as s offset 0) p
    cross join lateral (
      select case when coalesce(p.s ->> 'plan', '') in ('weekly', 'biweekly', 'monthly') and b.status::text in ('confirmed', 'on_rent')
                  then case when p.s ->> 'state' = 'overdue' then least(o.open, greatest(coalesce((p.s #>> '{next,cents}')::bigint, 0), 0)) else 0 end
                  else o.open end as rental,
             o.later, case when o.open >= 500 then o.open else o.later end as pay_max,
             least(case when o.open > 0 then (p.s #>> '{next,due_at}')::timestamptz end,
                   case when o.later > 0 then (select max(st.issued_at) from booking_line_items l join booking_statements st on st.id = l.statement_id
                                                where l.booking_id = b.id and l.voided_at is null and l.charged_to_renter and l.stage <> 'booking') end) as since offset 0) m
   where b.status::text in ('confirmed', 'on_rent', 'returned', 'closed') and b.booking_type::text <> 'owner' and b.bill_to = 'renter' and b.insurer_claim_number is null and b.insurer_id is null and b.renter_id is not null and not coalesce(b.is_placeholder, false)
     and (p_renter is null or b.renter_id = p_renter) and b.pickup_at <= p_now and b.return_at > p_now - interval '18 months' and not app.booking_is_test(b.id)
     and (o.open > 0 or o.later > 0) and m.rental + m.later >= 500   -- a few cents are left alone
$$;

-- 2. one line per person -----------------------------------------------------------------------------------------------------------------------
-- The days between two requests: 6 in about three weeks, then a person calls.
create function app.collect_gaps() returns interval[] language sql immutable as $$ select '{20 hours,44 hours,68 hours,92 hours,116 hours,164 hours}'::interval[] $$;

-- a message of ours that asks for money, by text, chat or portal (an answer about a price is no request)
create function app.asks_for_money(p_body text) returns boolean language sql immutable as $$
  select coalesce(p_body, '') ~ '(\$ ?\d|\d ?\$)' and p_body ~* '\m(pay|unpaid|owed?|owes|owing|still due|is due|still open|outstanding|balance|payer|impay\w*)\M'
         and p_body !~* '(paid in full|payment received|(we|have) (got|received) your)'
$$;

create function app.collect_rows(p_now timestamptz default now())
returns table (convo text, cents bigint, refs text, asks integer, last_ask timestamptz, state text, due_at timestamptz, via text, promised date)
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
#variable_conflict use_column
declare v_day timestamptz := date_trunc('day', p_now at time zone 'America/Toronto') at time zone 'America/Toronto';
begin
  return query
  with owed as materialized (
    select 'r:' || o.renter_id as convo, o.renter_id, sum(o.rental_cents + o.later_cents)::bigint as cents, string_agg(o.booking_number, ', ' order by o.since) as refs, max(o.since) as since
      from app.collect_owed(p_now) o where o.hold is null group by o.renter_id
  ), staff as materialized (   -- 7945: a number of our staff, typed in for a customer, joins nobody
    select distinct 't:' || app.phone_e164(x.phone) as key from users u left join renters r on r.user_id = u.id cross join lateral (values (u.phone), (r.mobile)) x(phone)
     where app.phone_e164(x.phone) is not null and exists (select 1 from user_roles g where g.user_id = u.id and g.role::text in ('admin', 'va', 'field'))
  ), keyed as materialized (select o.*, array(select unnest(app.convo_person(o.convo)) except select f.key from staff f) as keys from owed o
  ), one as materialized (   -- two accounts of one person: the larger debt first
    select k.* from keyed k where not exists (select 1 from keyed x where x.convo <> k.convo and x.keys && k.keys and (x.cents, x.convo) > (k.cents, k.convo))
  ), person as materialized (   -- every account with the same email or phone: what one was asked counts for the other
    select o.*, array(select 'r:' || r.id from renters r where r.id = o.renter_id or app.phone_e164(r.mobile) = any (select substr(k.key, 3) from unnest(o.keys) k(key) where k.key like 't:%')
                                or lower(btrim(coalesce(r.email, ''))) = any (select substr(k.key, 3) from unnest(o.keys) k(key) where k.key like 'e:%')) as accounts from one o
  ), said as materialized (
    select o.*, h.* from person o cross join lateral (
      select max(i.at) filter (where i.dir = 'in' and not app.msg_closer(i.body)) as last_in, max(i.at) filter (where i.talks) as last_out,
             array_agg(i.at order by i.at) filter (where i.talks and i.channel <> 'call' and app.asks_for_money(i.body)) as asked,
             (array_agg(i.channel order by i.at desc) filter (where i.talks and i.channel <> 'call' and app.asks_for_money(i.body)))[1] as ask_by
        from (select q.at, q.dir, q.channel, q.body, app.msg_talks(q.id, q.dir, q.channel, q.body) as talks from unnest(o.accounts) a(convo) cross join lateral app.msg_items_raw(a.convo, 60) q where q.at <= p_now) i) h
  ), facts as materialized (
    select s.*, greatest(s.last_in, s.since) as round_at, pr.promised,
           exists (select 1 from agent_escalations e where e.source in ('inbox', 'staff', 'todo') and e.status in ('queued', 'running') and (split_part(e.source_ref, '@', 1) = any (s.accounts) or concat_ws(' ', e.title, e.detail) ~ ('\m(' || replace(s.refs, ', ', '|') || ')\M'))) as busy,
           exists (select 1 from tasks k join agent_escalations e on e.id = k.related_id where k.related_table = 'agent_escalations' and k.task_type = 'agent_handback' and k.status in ('open', 'in_progress', 'waiting')
                     and split_part(regexp_replace(e.source_ref, '^chase:', ''), '@', 1) = any (s.accounts)) as with_person,
           exists (select 1 from agent_escalations e where e.source = 'routine' and e.source_ref like 'chase:%' and split_part(substr(e.source_ref, 7), '@', 1) = any (s.accounts) and e.status <> 'cancelled' and e.created_at >= v_day) as ran_today,
           exists (select 1 from agent_escalations e where e.source = 'inbox' and e.status = 'done' and split_part(e.source_ref, '@', 1) = any (s.accounts) and e.created_at >= s.last_in) as read_it,
           (select r.sms_opt_out_at is null and app.phone_e164(r.mobile) is not null and not exists (select 1 from phone_threads t where t.number = app.phone_e164(r.mobile) and t.opted_out_at is not null) from renters r where r.id = s.renter_id) as can_text,
           exists (select 1 from unnest(s.keys) k(key) where k.key like 'e:%' and not app.email_suppressed(substr(k.key, 3), false)) as can_mail
      from said s
      -- the day they said they would pay, as the agent that read it wrote it in its summary: 14 days at most
      left join lateral (select least((substring(e.outcome from 'PROMISED (20\d\d-\d\d)') || '-01')::date + substring(e.outcome from 'PROMISED 20\d\d-\d\d-(\d\d)')::integer - 1, (e.finished_at at time zone 'America/Toronto')::date + 14) as promised
                           from agent_escalations e where e.outcome ~ 'PROMISED 20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\M' and e.finished_at >= s.since
                            and split_part(regexp_replace(e.source_ref, '^chase:', ''), '@', 1) = any (s.accounts) order by e.finished_at desc limit 1) pr on true
  ), counted as (
    select f.*, (select count(distinct (a.at at time zone 'America/Toronto')::date) from unnest(f.asked) a(at) where a.at > f.round_at)::integer as n, (select max(a.at) from unnest(f.asked) a(at)) as last_ask,
           -- runs that ended with nothing sent since we last asked: after three a person looks
           (select count(*) from agent_escalations e where e.source = 'routine' and e.role = 'finance' and e.source_ref like 'chase:%' and split_part(substr(e.source_ref, 7), '@', 1) = any (f.accounts)
               and e.status in ('done', 'handed_back', 'failed') and not app.agent_run_wrote(e.actions) and coalesce(e.outcome, '') not like 'Agents are paused%'
               and e.created_at > greatest(f.round_at, (select max(a.at) from unnest(f.asked) a(at)))) as blank
      from facts f
  ), timed as (
    select c.*, greatest(c.since + interval '3 hours', c.last_in + interval '1 hour', c.last_out + interval '3 hours',
                         c.last_ask + (app.collect_gaps())[greatest(1, least(c.n, 6))],
                         case when c.promised is not null then ((c.promised + 1) + time '10:00') at time zone 'America/Toronto' end) as due from counted c
  )
  select t.convo, t.cents, t.refs, t.n, t.last_ask,
         case when not t.can_text and not t.can_mail then 'no way to write'
              when t.last_in > coalesce(t.last_out, '-infinity') and not t.read_it and t.last_in > p_now - interval '3 days' then 'waits for our answer'
              when t.ran_today then 'done today'
              when t.busy then 'with an agent'
              when t.with_person then 'a person looks at it'
              when t.n >= 6 then 'no answer'
              when t.blank >= 3 then 'not sent'
              when t.due > p_now then case when t.promised >= (p_now at time zone 'America/Toronto')::date then 'promised' else 'resting' end
              else 'due' end,
         t.due, case when t.can_text and (t.ask_by is distinct from 'sms' or t.n < 2 or not t.can_mail) then 'sms' else 'portal' end, t.promised
    from timed t;
end $$;

-- what one person owes, in words the agents use (message_thread: owes). Held ones are named without an amount, so that nobody asks for them.
create function app.convo_owes(p_convo text, p_now timestamptz default now()) returns jsonb language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(case when o.hold is not null then jsonb_build_object('booking', o.booking_number, 'do_not_ask', o.hold) else
           jsonb_strip_nulls(jsonb_build_object('booking', o.booking_number, 'car', app.vehicle_name(b.vehicle_id), 'pickup_at', b.pickup_at, 'return_at', b.return_at, 'status', b.status,
             'rental_cents', nullif(o.rental_cents, 0), 'later_cents', nullif(o.later_cents, 0), 'one_link_at_most_cents', o.pay_max,
             'later_for', (select string_agg(distinct left(coalesce(l.description, f.label), 90), '; ') from booking_line_items l join fee_types f on f.code = l.charge_type
                            where l.booking_id = b.id and l.stage <> 'booking' and l.voided_at is null and l.charged_to_renter and l.statement_id is not null and app.line_open_cents(l.id) > 0),
             'open_link_cents', (select jsonb_agg(q.amount_cents) from payment_requests q where q.booking_id = b.id and q.kind = 'charge' and q.status = 'open' and q.expires_at > p_now))) end order by o.since), '[]'::jsonb)
    from app.collect_owed(p_now, coalesce(case when p_convo ~ '^r:[0-9a-f-]{36}$' then substr(p_convo, 3)::uuid when p_convo ~ '^c:[0-9a-f-]{36}$' then (select c.renter_id from chat_conversations c where c.id = substr(p_convo, 3)::uuid) end, '00000000-0000-0000-0000-000000000000')) o join bookings b on b.id = o.booking_id
$$;

-- 3. the items ---------------------------------------------------------------------------------------------------------------------------------
create function app.agent_collect(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  x record; n integer := 0; v_room integer;
  v_hour integer := extract(hour from p_now at time zone 'America/Toronto');
  v_date text := to_char(p_now at time zone 'America/Toronto', 'YYYY-MM-DD');
begin
  if v_hour >= 20 then   -- what nobody took by 8 pm is not sent tonight: tomorrow makes its own
    update agent_escalations set status = 'cancelled', outcome = 'Too late today', finished_at = now() where status = 'queued' and role = 'finance' and source = 'routine' and source_ref like 'chase:%';
  end if;
  if v_hour < 9 or v_hour >= 20 or app.quo_paused(p_now) then return 0; end if;
  perform pg_advisory_xact_lock(7876);   -- the same lock as agent_chase: one person is never in both rounds
  select 4 - count(*) into v_room from agent_escalations e where e.role = 'finance' and e.source = 'routine' and e.source_ref like 'chase:%' and e.status in ('queued', 'running');
  if v_room <= 0 then return 0; end if;
  for x in select r.* from app.collect_rows(p_now) r where r.state = 'due' order by r.cents desc limit v_room loop
    if app.agent_enqueue('finance', 'routine', 'chase:' || x.convo || '@' || v_date, 'Ask for what is owed: ' || x.refs,
         format(E'Do this as your brief says under COLLECT. Conversation: %s (message_thread, then reply_message with by: %s). This is request %s of 6.%s%s\nWhat they owe (owes in message_thread shows it again, as it is then):\n%s',
                x.convo, x.via, x.asks + 1, coalesce(' We last asked on ' || to_char(x.last_ask at time zone 'America/Toronto', 'FMMonth FMDD') || '.', ''),
                case when x.promised is not null then ' They said they would pay by ' || to_char(x.promised, 'FMMonth FMDD') || ', and it is not in.' else '' end,
                (select string_agg(format('- %s, %s, %s to %s:%s%s', o ->> 'booking', o ->> 'car', to_char((o ->> 'pickup_at')::timestamptz at time zone 'America/Toronto', 'Mon FMDD'),
                          to_char((o ->> 'return_at')::timestamptz at time zone 'America/Toronto', 'Mon FMDD'), coalesce(' rental ' || app.fmt_money((o ->> 'rental_cents')::bigint) || '.', ''),
                          coalesce(' After the rental ' || app.fmt_money((o ->> 'later_cents')::bigint) || coalesce(' (' || (o ->> 'later_for') || ')', '') || '.', '')), E'\n')
                   from jsonb_array_elements(app.convo_owes(x.convo, p_now)) o where o ? 'car')), null, 2) is not null then n := n + 1; end if;
  end loop;
  return n;
end $$;

-- 4. the pay link of an agent ------------------------------------------------------------------------------------------------------------------
-- Finance and customer service only; for the person of the item they work on; no more than is owed on that booking, so that a link can never
-- make a new charge; nobody who is on hold.
create function app.agent_pay_link_ok(p_by uuid, p_booking text, p_amount bigint) returns void
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v_role text; b bookings; o record; k text[];
begin
  select r.role into v_role from agent_roles r where r.user_id = p_by;
  if v_role is null then return; end if;
  if v_role not in ('finance', 'cs') then raise exception 'Only the Finance and customer service agents make a pay link' using errcode = '42501'; end if;
  select * into b from bookings where id::text = lower(btrim(p_booking)) or booking_number = upper(btrim(p_booking));
  select * into o from app.collect_owed(now(), b.renter_id) c where c.booking_id = b.id;
  if o.booking_id is null then raise exception 'Nothing is due on booking % now: make no pay link and ask for nothing', coalesce(b.booking_number, p_booking) using errcode = '23514'; end if;
  if o.hold is not null then raise exception 'No pay link for booking %: %. Ask for nothing', b.booking_number, o.hold using errcode = '23514'; end if;
  if p_amount < 500 or p_amount > o.pay_max then raise exception 'One pay link for booking % is from $5.00 to % now', b.booking_number, app.fmt_money(o.pay_max) using errcode = '23514'; end if;
  k := app.convo_person('r:' || b.renter_id);
  if not exists (select 1 from agent_escalations e where e.status = 'running' and e.claimed_by = p_by
                    and (e.source in ('routine', 'inbox', 'chat', 'auto_reply') and app.convo_person(coalesce('c:' || case when e.source = 'chat' then substring(e.detail from '\(id ([0-9a-f-]{36})\)') end, split_part(regexp_replace(e.source_ref, '^chase:', ''), '@', 1))) && k
                         or e.source in ('staff', 'todo', 'whatsapp') and concat_ws(' ', e.title, e.detail) ~* ('\m' || b.booking_number || '\M'))) then
    raise exception 'The item you work on is not about the renter of booking %: no pay link', b.booking_number using errcode = '42501';
  end if;
end $$;

select pg_temp.patch_fn(pg_temp.layer('api_call%', $o$elsif p_tool = 'airwallex_payment_link' then
        v_rec := app.stripe_booking_recorded(v_args ->> 'booking');$o$),
  $o$        if v_amount is null or v_amount <= 0 or v_amount > 5000000 then raise exception 'amount_cents: a positive amount in cents (up to 50,000 dollars)' using errcode = '22023'; end if;
        if coalesce(v_rec ->> 'status', '')$o$,
  $n$        if v_amount is null or v_amount <= 0 or v_amount > 5000000 then raise exception 'amount_cents: a positive amount in cents (up to 50,000 dollars)' using errcode = '22023'; end if;
        perform app.agent_pay_link_ok(k.user_id, v_target, v_amount);   -- 7963
        if coalesce(v_rec ->> 'status', '')$n$);
select pg_temp.patch_fn('app.agent_guard(text,text,boolean)'::regprocedure, $o$  if p_tool in ('add_rental', 'record_past_trip') then$o$,
  $n$  if p_tool = 'airwallex_payment_link' and exists (select 1 from api_keys k join agent_roles ar on ar.user_id = k.user_id where k.key_hash = p_hash and k.revoked_at is null and ar.role in ('finance', 'cs')) then
    return null;   -- 7963: app.agent_pay_link_ok holds it to what this person owes
  end if;
  if p_tool in ('add_rental', 'record_past_trip') then$n$);

-- 5. every agent sees what the person owes; Sales starts no follow-up with somebody Finance asks for money; the old To do is not worked twice --------
select pg_temp.patch_fn('app.api_msg_thread(uuid,jsonb)'::regprocedure, $o$jsonb_build_object('person_asked', app.agent_person_asked(app.convo_person(t ->> 'convo'), p_by))$o$,
  $n$jsonb_build_object('person_asked', app.agent_person_asked(app.convo_person(t ->> 'convo'), p_by)) || case when app.user_is_admin(p_by) or exists (select 1 from agent_roles r where r.user_id = p_by) then jsonb_build_object('owes', app.convo_owes(t ->> 'convo')) else '{}'::jsonb end$n$);
select pg_temp.patch_fn('app.chase_rows(timestamptz)'::regprocedure, $o$    -- unsubscribed from our offers by email
$o$, $n$    -- 7963: they owe us money: Finance asks for it, one line a person
    union select unnest(app.convo_person('r:' || o.renter_id)) from (select distinct w.renter_id from app.collect_owed(p_now) w where w.hold is null) o
    -- unsubscribed from our offers by email
$n$);
select pg_temp.patch_fn(pg_temp.layer('agent_sweep%', $o$and t.task_type not in ('verify_renter', 'capture_follow_up' /* 7876 */)$o$), $o$and t.task_type not in ('verify_renter', 'capture_follow_up' /* 7876 */)$o$,
  $n$and t.task_type not in ('verify_renter', 'capture_follow_up' /* 7876 */, 'collect_balance', 'collect_no_answer', 'collect_check' /* 7963 */)$n$);

-- 6. who does not answer, and whether the round runs at all ----------------------------------------------------------------------------------
insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description, auto_close, auto_close_note) values
  ('collect_no_answer', 'cs', 'Call about money owed', 'high', 'business_days', 1, 'REQ-1539: renters who were asked 3 times or more for what they owe and did not answer. The agents go on writing; a call comes next.', 'person', 'Closes by itself when they answer or pay')
on conflict (task_type) do nothing;
insert into task_rules (task_type, queue, title, priority, due_kind, description, auto_close, auto_close_note) values
  ('collect_check', 'finance', 'Is this money really owed?', 'normal', 'none', 'REQ-1539: rental money was given back and the total was not lowered.', 'person', 'Closes by itself when the totals are right')
on conflict (task_type) do nothing;
insert into task_rules (task_type, queue, title, priority, due_kind, description, auto_close, auto_close_note, admin_only) values
  ('collect_late', 'admin', 'Nobody asks for money owed', 'high', 'none', 'REQ-1539: renters who are due for a request for more than a day.', 'person', 'Closes by itself when nobody is late', 'The agents'' limits and switches are handled by an Admin.')
on conflict (task_type) do nothing;

create function app.collect_watch(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_silent text; n_silent integer; v_late integer; v_late_cents bigint; v_check text; n_check integer;
begin
  select count(*), string_agg(format('%s: %s', o.booking_number, app.fmt_money(o.rental_cents)), E'\n' order by o.booking_number) into n_check, v_check from app.collect_owed(p_now) o where o.hold like 'we gave money back%';
  if n_check = 0 then
    update tasks set status = 'done', completed_at = now(), completion_note = 'Every total is right' where task_type = 'collect_check' and status in ('open', 'in_progress', 'waiting');
  else
    perform app.raise_task('collect_check', 'Is this money really owed?', left(E'We gave money back on these bookings and the total stayed, so the site says that it is owed again. Lower the total when it is no debt. Nobody asks the renter until then.\n' || v_check, 3000), p_dedupe => 'collect_check');
    update tasks set detail = left(E'We gave money back on these bookings and the total stayed, so the site says that it is owed again. Lower the total when it is no debt. Nobody asks the renter until then.\n' || v_check, 3000)
     where task_type = 'collect_check' and status in ('open', 'in_progress', 'waiting');
  end if;
  select count(*), string_agg(format('%s: %s, asked %s times%s%s', r.refs, app.fmt_money(r.cents), r.asks, coalesce(', last on ' || to_char(r.last_ask at time zone 'America/Toronto', 'Mon FMDD'), ''), case r.state when 'no way to write' then ' (no phone or email that works)' when 'not sent' then ' (the agent could not send it: see its items on the Agent desk)' else '' end), E'\n' order by r.cents desc)
    into n_silent, v_silent from app.collect_rows(p_now) r where r.asks >= 3 and r.state not in ('promised', 'waits for our answer') or r.state in ('no way to write', 'not sent');
  if n_silent = 0 then
    update tasks set status = 'done', completed_at = now(), completion_note = 'Everybody answered or paid' where task_type = 'collect_no_answer' and status in ('open', 'in_progress', 'waiting');
  else
    perform app.raise_task('collect_no_answer', format('Call about money owed: %s %s', n_silent, case when n_silent = 1 then 'renter' else 'renters' end), left(v_silent, 3000), p_dedupe => 'collect_no_answer');
    update tasks set title = format('Call about money owed: %s %s', n_silent, case when n_silent = 1 then 'renter' else 'renters' end), detail = left(v_silent, 3000)
     where task_type = 'collect_no_answer' and status in ('open', 'in_progress', 'waiting') and detail is distinct from left(v_silent, 3000);
  end if;
  select count(*), coalesce(sum(r.cents), 0) into v_late, v_late_cents from app.collect_rows(p_now) r where r.state = 'due' and r.due_at < p_now - interval '24 hours';
  if v_late = 0 then
    update tasks set status = 'done', completed_at = now(), completion_note = 'Nobody is late any more' where task_type = 'collect_late' and status in ('open', 'in_progress', 'waiting');
  else
    perform app.raise_task('collect_late', 'Nobody asks for money owed', format('%s renters owe %s and were due for a request more than a day ago. Look at Settings, Site health, Agent desk: is the Finance agent on?', v_late, app.fmt_money(v_late_cents)), p_dedupe => 'collect_late');
  end if;
  return jsonb_build_object('no_answer', n_silent, 'late', v_late);
end $$;

revoke all on function app.collect_owed(timestamptz, uuid), app.collect_gaps(), app.asks_for_money(text), app.collect_rows(timestamptz), app.convo_owes(text, timestamptz), app.agent_collect(timestamptz),
  app.agent_pay_link_ok(uuid, text, bigint), app.collect_watch(timestamptz) from public, anon, authenticated;
grant execute on function app.collect_owed(timestamptz, uuid), app.collect_gaps(), app.asks_for_money(text), app.collect_rows(timestamptz), app.convo_owes(text, timestamptz), app.agent_collect(timestamptz),
  app.agent_pay_link_ok(uuid, text, bigint), app.collect_watch(timestamptz) to service_role;

do $$ begin
  if to_regclass('cron.job') is not null then
    perform cron.schedule('carmacars-agent-collect', '5,25,45 * * * *', $q$select app.agent_collect()$q$);
    perform cron.schedule('carmacars-collect-watch', '35 15,20 * * *', $q$select app.collect_watch()$q$);
  end if;
end $$;
