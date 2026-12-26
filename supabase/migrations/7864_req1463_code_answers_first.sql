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
  $q$o.kind = 'staff' and not app.is_agent_user(o.sent_by) /* 7864 */ and o.created_at > now() - interval '2 hours')$q$);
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
        v_ids uuid[]; b bookings;
begin
  if v_to is null and v_email is null then return null; end if;
  select array_agg(x.id) into v_ids from bookings x join renters r on r.id = x.renter_id
   where (app.phone_e164(r.mobile) = v_to or lower(r.email) = v_email)
     and x.status::text in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed', 'on_rent');
  if coalesce(cardinality(v_ids), 0) = 0 then return null; end if;
  if cardinality(v_ids) > 1 then return '{"live": true}'; end if;
  select * into b from bookings where id = v_ids[1];
  if b.status::text not in ('offered', 'confirmed', 'on_rent') or b.insurer_id is not null or b.bill_to <> 'renter' or b.booking_type = 'owner' or b.do_not_email or b.dates_provisional or b.is_placeholder
     or b.return_at < now() or (b.status::text <> 'on_rent' and b.pickup_at < now()) then return '{"live": true}'; end if;
  return jsonb_build_object('live', true, 'number', b.booking_number, 'status', b.status,
    'car', (select coalesce(nullif(concat_ws(' ', v.make, v.model), ''), 'car') from vehicles v where v.id = b.vehicle_id),
    'pickup', app.phone_when(b.pickup_at), 'return', app.phone_when(b.return_at),
    -- a car we bring or collect has no place for them to come to
    'pickup_place', case when b.pickup_method = 'collected' then nullif(btrim(b.pickup_place), '') end,
    'return_place', case when b.return_method = 'returned' then nullif(btrim(b.return_place), '') end,
    'owed_cents', greatest(0, coalesce(app.booking_owed_cents(b.id), 0)),
    'deposit_card_cents', case when app.deposit_owed_now(b) and coalesce(b.deposit_pay_method, 'card') = 'card' then app.deposit_for_method(b, 'card') end,
    'deposit_debit_cents', case when app.deposit_owed_now(b) and app.booking_card_ok(b.id, '{"funding": "debit"}') then app.deposit_for_method(b, 'debit') end);
end $$;
create function public.server_own_booking(p jsonb) returns jsonb language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as
$$ select app.own_booking_facts(p ->> 'channel', p ->> 'sender') $$;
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
