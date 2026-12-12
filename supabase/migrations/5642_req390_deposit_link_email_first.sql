-- 5642 (R50 hotfix 3). REQ-390 (owner, Nov 29 13:41, "email"): the deposit hold link before pickup goes by email first, once,
-- 24 hours before pickup (site_settings.deposit_link_hours, 0213; at once when the pickup is sooner). Only when the renter has
-- no email, or the email cannot be queued, does it go by text (0213's text, its task "Deposit link not sent" when that fails
-- too). A rental already on rent keeps 2970's text-first rule. No payment-processor name appears in the email.
alter function public.server_deposit_link_send(uuid, text) rename to server_deposit_link_send_pre5642;
create function public.server_deposit_link_send(p_id uuid, p_link text) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare
  q payment_requests;
  b bookings;
  rn renters;
  v_email text;
begin
  select * into q from payment_requests where id = p_id for update;
  select * into b from bookings where id = q.booking_id;
  if q.id is null or b.status = 'on_rent' then return public.server_deposit_link_send_pre5642(p_id, p_link); end if;
  if q.status <> 'open' or not q.auto then raise exception 'That deposit link is not open' using errcode = '23514'; end if;
  if p_link is null or p_link !~ '^https?://[^ ]+/pay/[A-Za-z0-9_-]{20,}$'
     or encode(sha256(convert_to(regexp_replace(p_link, '^.*/pay/', ''), 'UTF8')), 'hex') <> q.token_sha256 then
    raise exception 'That link is not this request''s' using errcode = '22023';
  end if;
  if q.texted_at is not null or q.emailed_at is not null then return jsonb_build_object('ok', true, 'already', true); end if;
  select * into rn from renters where id = b.renter_id;
  v_email := coalesce(rn.email, (select u.email from users u where u.id = rn.user_id));
  if v_email is not null then
    begin
      perform app.staff_send_message(null, b.id, 'Place your deposit hold for booking ' || b.booking_number,
        format('Hi %s, booking %s is on %s at %s. Please place the deposit hold of %s before pickup with this secure link: %s. It is a hold, not a charge, and it is released after the rental.',
               coalesce(nullif(split_part(btrim(rn.legal_name), ' ', 1), ''), 'there'), b.booking_number, app.fmt_date(b.pickup_at), app.fmt_time(b.pickup_at),
               app.fmt_money(q.amount_cents), p_link));
      update payment_requests set emailed_at = now() where id = q.id;
      return jsonb_build_object('ok', true, 'by', 'email', 'to', v_email);
    exception when others then
      null; -- the email could not be queued: the text below, then the task
    end;
  end if;
  return public.server_deposit_link_send_pre5642(p_id, p_link);
end $$;
revoke all on function public.server_deposit_link_send(uuid, text), public.server_deposit_link_send_pre5642(uuid, text) from public, anon, authenticated;
grant execute on function public.server_deposit_link_send(uuid, text), public.server_deposit_link_send_pre5642(uuid, text) to service_role;
