-- 7427 (REQ-1290, Dec 23): a card payment that could not start was only in the error log; the renter had to call.
--   1. server_card_payment_refused(booking, reason), called by the site when the card processor refuses to open a payment a
--      renter is making (checkout, pay link, add-ons, extension, balance, tip): one urgent Finance To do for the booking and
--      the urgent alert card_payment_refused to the Admins and Finance, with the booking number, and the Admin email.
--      A renter who tries again within 30 minutes makes no second alert.
--   2. The To do closes by itself when the booking is paid and confirmed, or ends.
-- A bank's own decline of a card is not this: the renter sees it and uses another card.

insert into staff_alert_rules (rule, label, grp, who, tier, topic, wired, hint, sort, pref_type)
values ('card_payment_refused', 'A renter cannot pay by card', 'Money', '{admin,fn:finance}', 'urgent', 'alerts', true,
        'The card processor refused to open the payment, on the pay page or when a pay link was made. At most once every 30 minutes a booking.', 20, 'staff_money')
on conflict (rule) do nothing;
insert into task_rules (task_type, queue, title, priority, auto_close, auto_close_note)
values ('card_payment_refused', 'finance', 'A renter cannot pay by card', 'urgent', 'person', 'Closes at once when the booking is confirmed or ends (7427); on a running rental a person closes it.')
on conflict (task_type) do nothing;

create function app.card_payment_refused(p_booking uuid, p_reason text, p_now timestamptz default now()) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  v_task uuid;
  v_bucket text := (floor(extract(epoch from p_now) / 1800))::bigint::text;
  v_reason text := left(coalesce(nullif(btrim(p_reason), ''), 'no reason given'), 300);
  v_title text;
begin
  select * into b from bookings where id = p_booking;
  if b.id is null then return null; end if;
  v_title := format('%s: the renter cannot pay by card', b.booking_number);
  v_task := app.raise_task(p_type => 'card_payment_refused', p_title => v_title,
    p_detail => left(format('The card processor refused to open the payment: %s. Pickup %s. Nothing was charged. Tell the renter we are on it, offer e-Transfer, and tell an Admin.',
                  v_reason, app.fmt_at(b.pickup_at)), 1000),
    p_booking => b.id, p_vehicle => b.vehicle_id, p_renter => b.renter_id, p_priority => 'urgent', p_queue => 'finance',
    p_dedupe => 'card_payment_refused:' || b.id);
  perform app.staff_alert('card_payment_refused', 'booking', b.id, v_bucket, v_title,
    format('The card processor refused to open the payment: %s', left(v_reason, 160)),
    jsonb_build_object('booking_id', b.id, 'booking_number', b.booking_number, 'task_id', v_task, 'path_admin', '/admin/bookings/' || b.booking_number));
  begin
    perform app.admin_now_email('card_payment_refused:' || b.id || ':' || v_bucket, v_title,
      rtrim((app.settings()).notify_base_url, '/') || '/admin/bookings/' || b.booking_number, app.notify_type_of('staff_alert_urgent', 'card_payment_refused'));
  exception when others then raise warning '7427: Admin email not queued for %: %', b.booking_number, sqlerrm;
  end;
  return v_task;
end $$;

create function public.server_card_payment_refused(p_booking uuid, p_reason text) returns uuid
language sql security definer set search_path = public, app, pg_temp as $$ select app.card_payment_refused(p_booking, p_reason) $$;

create function app.tg_card_refused_done() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  perform app.resolve_tasks(array['card_payment_refused'], new.id, null, null, new.status::text not in ('confirmed', 'on_rent'));
  return null;
exception when others then
  raise warning '7427: the To do of % was not closed: %', new.booking_number, sqlerrm;
  return null;
end $$;
create trigger bookings_card_refused_done after update of status on bookings
  for each row when (old.status = 'pending_payment' and new.status is distinct from old.status) execute function app.tg_card_refused_done();

revoke all on function app.card_payment_refused(uuid, text, timestamptz), public.server_card_payment_refused(uuid, text), app.tg_card_refused_done() from public, anon, authenticated;
grant execute on function public.server_card_payment_refused(uuid, text), app.card_payment_refused(uuid, text, timestamptz), app.tg_card_refused_done() to service_role;
