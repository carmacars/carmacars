-- 7864 (REQ-1463, owner Dec 26 2026: "all automatic responses are happening through a code based first, and then through the website's AI, and then
-- through the agents, and then through humans"). In seven days the first two steps answered no text at all: 167 of 167 were left alone because "a
-- person is talking with them". The person was the phone line's own fixed line ("Hey! Thanks for messaging CarmaCars") or an agent's answer.
--   1. Neither counts as a person any more. Somebody of the team who types still does.
--   2. A plain question about the sender's own booking is answered by code, from the booking (web: features/auto-reply/own-booking.ts).
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '7864: the text to change is not in % exactly once: %', p_fn, left(p_old, 160); end if;
  execute replace(v, p_old, p_new);
end $$;

create function app.is_agent_user(p_user uuid) returns boolean language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select exists (select 1 from agent_roles r where r.user_id = p_user)
$$;

select pg_temp.patch_fn('public.server_auto_reply_gate(jsonb)'::regprocedure,
  $q$o.kind = 'staff' and o.created_at > now() - interval '2 hours')$q$,
  $q$o.kind = 'staff' and o.sent_by is not null and not app.is_agent_user(o.sent_by) /* 7864 */ and o.created_at > now() - interval '2 hours')$q$);
select pg_temp.patch_fn('app.auto_reply_staff_replied_pre2814(text,text,timestamptz)'::regprocedure,
  $q$o.kind = 'staff' and o.sent_by is not null and o.created_at > v_since)$q$,
  $q$o.kind = 'staff' and o.sent_by is not null and not app.is_agent_user(o.sent_by) /* 7864 */ and o.created_at > v_since)$q$);
select pg_temp.patch_fn('app.auto_reply_staff_replied_pre2814(text,text,timestamptz)'::regprocedure,
  $q$and a.outbox_id is null and a.sent_by is null$q$,
  $q$and a.outbox_id is null and a.sent_by is null and not app.quo_fixed_text(a.body) /* 7864 */$q$);
select pg_temp.patch_fn('app.auto_reply_staff_replied_pre2814(text,text,timestamptz)'::regprocedure,
  $q$m.direction = 'outbound' and m.sent_by is not null and$q$, $q$m.direction = 'outbound' and m.sent_by is not null and not app.is_agent_user(m.sent_by) /* 7864 */ and$q$);
select pg_temp.patch_fn('app.auto_reply_staff_replied(text,text,timestamptz)'::regprocedure,
  $q$m.sent_by is not null and m.occurred_at > v_since
                and app.contact_key$q$, $q$m.sent_by is not null and not app.is_agent_user(m.sent_by) /* 7864 */ and m.occurred_at > v_since
                and app.contact_key$q$);
select pg_temp.patch_fn('app.auto_reply_staff_replied(text,text,timestamptz)'::regprocedure,
  $q$m.sent_by is not null and m.occurred_at > v_since
                    and (m.renter_id$q$, $q$m.sent_by is not null and not app.is_agent_user(m.sent_by) /* 7864 */ and m.occurred_at > v_since
                    and (m.renter_id$q$);
select pg_temp.patch_fn('app.auto_reply_staff_replied(text,text,timestamptz)'::regprocedure,
  $q$o.sent_by is not null and o.created_at > v_since$q$, $q$o.sent_by is not null and not app.is_agent_user(o.sent_by) /* 7864 */ and o.created_at > v_since$q$);

-- The sender's one open booking, as a plain question about it needs it. Only "live" when there are two, when a time is past or not firm, or when
-- somebody else (an insurer, a quiet file) pays or decides: the next step has those. Null: no open booking.
create function app.own_booking_facts(p_channel text, p_sender text) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare v_to text := case when p_channel in ('sms', 'whatsapp') then app.phone_e164(p_sender) end;
        v_email text := case when p_channel = 'email' then app.capture_clean_email(p_sender) end;
        v_who uuid[]; v_ids uuid[]; b bookings; t phone_threads;
        v_office text := (select nullif(btrim(s.street_address), '') from site_settings s limit 1);
begin
  if v_to is null and v_email is null then return null; end if;
  select array_agg(r.id) into v_who from renters r where app.phone_e164(r.mobile) = v_to or lower(r.email) = v_email;
  select array_agg(x.id) into v_ids from bookings x
   where x.renter_id = any (v_who) and x.status::text in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed', 'on_rent');
  if coalesce(cardinality(v_ids), 0) = 0 then return null; end if;
  -- a number that two renters share, or that now belongs to somebody else, tells nobody about a booking
  if v_to is not null then select * into t from phone_threads where number = v_to; end if;
  if cardinality(v_who) > 1 or (t.id is not null and t.renter_id is distinct from v_who[1]) then return '{"live": true}'; end if;
  if cardinality(v_ids) > 1 then return '{"live": true}'; end if;
  select * into b from bookings where id = v_ids[1];
  if b.status::text not in ('offered', 'confirmed', 'on_rent') or b.insurer_id is not null or b.bill_to <> 'renter' or b.booking_type = 'owner' or b.do_not_email or b.dates_provisional or b.is_placeholder
     or (b.status::text = 'offered' and b.offer_expires_at <= now()) or b.return_at < now() or (b.status::text <> 'on_rent' and b.pickup_at < now()) then return '{"live": true}'; end if;
  return jsonb_build_object('live', true, 'number', b.booking_number, 'status', b.status,
    'car', (select coalesce(nullif(concat_ws(' ', v.make, v.model), ''), 'car') from vehicles v where v.id = b.vehicle_id),
    'pickup', app.phone_when(b.pickup_at), 'return', app.phone_when(b.return_at),
    -- a car we bring or collect has no place for them to come to; no place on the booking is our office
    'pickup_place', case when b.pickup_method = 'collected' then coalesce(nullif(btrim(b.pickup_place), ''), v_office) end,
    'return_place', case when b.return_method = 'returned' then coalesce(nullif(btrim(b.return_place), ''), v_office) end,
    'owed_cents', greatest(0, coalesce(app.booking_owed_cents(b.id), 0)),
    'deposit_card_cents', case when app.deposit_owed_now(b) and coalesce(b.deposit_pay_method, 'card') = 'card' then app.deposit_for_method(b, 'card') end,
    'deposit_debit_cents', case when app.deposit_owed_now(b) and app.booking_card_ok(b.id, '{"funding": "debit"}') then app.deposit_for_method(b, 'debit') end);
end $$;
create function public.server_own_booking(p jsonb) returns jsonb language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as
$$ select app.own_booking_facts(p ->> 'channel', p ->> 'sender') $$;

-- An automatic answer reads one message. It goes out only when that is the one message that waits: with an earlier question still open, a second one
-- a minute later, or an answer of somebody else in between, all of it stays with the agents (the release check of Dec 26: "The brakes grind", then
-- "What time is it due back?", and the date answer took the renter off every list).
create function app.one_message_waits(p_channel text, p_sender text) returns boolean
language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare v_convo text; v_last timestamptz; v_all integer; v_open integer; v_mail text := case when p_channel = 'email' then app.person_email(p_sender) end;
begin
  if p_channel = 'sms' then
    select case when t.renter_id is not null then 'r:' || t.renter_id when t.owner_id is not null then 'o:' || t.owner_id when t.lead_id is not null then 'l:' || t.lead_id else 'p:' || t.id end
      into v_convo from phone_threads t where t.number = p_sender;
  elsif v_mail is not null then
    v_convo := coalesce((select 'r:' || r.id from renters r where app.person_email(r.email) = v_mail order by r.created_at desc limit 1),
                        (select 'o:' || o.id from owners o where app.person_email(o.email) = v_mail order by o.created_at desc limit 1),
                        (select 'l:' || l.id from leads l where lower(l.email) = v_mail and l.merged_into is null order by l.created_at desc limit 1),
                        (select 'e:' || e.id from inbound_emails e where lower(e.from_address) = v_mail order by e.received_at desc limit 1));
  end if;
  if v_convo is null then return true; end if;
  with i as materialized (select x.* from app.msg_items_raw(v_convo, 60) x where x.at > now() - interval '14 days'),
       s as (select max(i.at) as at from i where i.dir in ('in', 'out') and case when i.at > app.waits_from() then app.msg_talks(i.id, i.dir, i.channel, i.body) else i.dir = 'out' end),
       n as (select i.at from i where i.dir = 'in' and not app.msg_closer(i.body) 
              -- a missed call before their text is what the text is about; one after it is a new ask
              and (i.channel <> 'call' or i.body like '%Voicemail:%' or i.at > (select max(j.at) from i j where j.dir = 'in' and j.channel <> 'call')))
  select (select max(n.at) from n), (select count(*) from n), (select count(*) from n, s where n.at > coalesce(s.at, '-infinity'::timestamptz)) into v_last, v_all, v_open;
  -- a text is on file before it is answered: nothing open and something on file means that somebody answered it. An email to help@ is not
  -- always on file (/api/inbound/ask): with nothing of theirs from the last 15 minutes on file, this is a new email that waits.
  return v_open = 1 or (v_open = 0 and (v_all = 0 or (p_channel = 'email' and v_last < now() - interval '15 minutes')));
end $$;
-- the site's own answer by email is an answer, as its text is: the notice that carries the words of an answer that was sent. The one that only
-- says that a person will answer (a hand-off) has no such row, and they keep waiting.
select pg_temp.patch_fn('app.msg_talks(text,text,text,text)'::regprocedure, $q$    return case when v_kind is null then not app.msg_stall(p_body)$q$, $q$    if v_kind = 'renter_auto_reply_email' then   -- 7864
      return exists (select 1 from messages mm join auto_replies ar on ar.channel = 'email' and ar.status = 'sent' and ar.created_at between mm.occurred_at - interval '1 hour' and mm.occurred_at + interval '5 minutes'
                      where mm.id = substr(p_id, 2)::uuid and btrim(coalesce(ar.answer, '')) <> ''
                        and position(left(regexp_replace(btrim(ar.answer), '\s+', ' ', 'g'), 60) in regexp_replace(mm.body, '\s+', ' ', 'g')) > 0);
    end if;
    return case when v_kind is null then not app.msg_stall(p_body)$q$);
select pg_temp.patch_fn('public.server_auto_reply_record(jsonb)'::regprocedure, $q$  elsif v_a <> '' and v_sure then$q$, $q$  elsif v_a <> '' and v_sure and v_channel in ('sms', 'email') and not app.one_message_waits(v_channel, v_sender) then   -- 7864
    v_status := 'skipped'; v_reason := 'more than this one message waits, or somebody answered: an agent has all of it';
  elsif v_a <> '' and v_sure then$q$);
-- the same when an answer held for the night is due
select pg_temp.patch_fn('app.server_phone_due_pre0096(integer)'::regprocedure, $q$  with due as ($q$, $q$  with late as (update phone_outbox x set status = 'skipped', status_reason = 'More than this one message waits, somebody answered, or the booking changed'   -- 7864
                 where x.status = 'queued' and x.kind = 'auto_reply' and x.send_after <= now()
                   and exists (select 1 from auto_replies a where a.outbox_id = x.id   -- an answer, not the missed-call text; and still true: the offer may have ended in the night
                                and (not app.one_message_waits('sms', x.to_number) or (a.model = 'own-booking' and app.own_booking_facts('sms', x.to_number) ->> 'number' is null)))
                returning x.id)
  update auto_replies a set status = 'skipped', reason = 'somebody answered first, more messages came, or the booking changed' from late where a.outbox_id = late.id;
  with due as ($q$);
revoke all on function app.one_message_waits(text, text) from public, anon, authenticated;
grant execute on function app.one_message_waits(text, text) to service_role;
revoke all on function app.is_agent_user(uuid), app.own_booking_facts(text, text), public.server_own_booking(jsonb) from public, anon, authenticated;
grant execute on function app.is_agent_user(uuid), app.own_booking_facts(text, text), public.server_own_booking(jsonb) to service_role;

-- a renter with a live booking still goes past the FAQ and the website's AI (they do not know the booking), but not past the code that does
select pg_temp.patch_fn('app.inbound_ack(jsonb)'::regprocedure,
  $q$return jsonb_build_object('sent', false, 'answer', not v_live, 'why', 'texted in the last 10 minutes');$q$,
  $q$return jsonb_build_object('sent', false, 'answer', not v_live, 'own', v_live /* 7864 */, 'why', 'texted in the last 10 minutes');$q$);
select pg_temp.patch_fn('app.inbound_ack(jsonb)'::regprocedure,
  $q$jsonb_build_object('sent', r ? 'text', 'answer', not v_live, $q$, $q$jsonb_build_object('sent', r ? 'text', 'answer', not v_live, 'own', v_live /* 7864 */, $q$);
select pg_temp.patch_fn('app.inbound_ack(jsonb)'::regprocedure,
  $q$'answer', not v_live and not app.contact_confirm_internal(v_email, null),$q$, $q$'answer', not v_live and not app.contact_confirm_internal(v_email, null), 'own', v_live /* 7864 */,$q$);
