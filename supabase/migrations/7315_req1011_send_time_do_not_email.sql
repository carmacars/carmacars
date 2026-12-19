-- 7315 (REQ-1011, Dec 19 2026): a do_not_email booking emails no renter, owner or insurer, also when the email was queued
-- before the booking was marked do_not_email (a review ask queued days ahead, a back-entry revived later) or came through a
-- recipient rule that answers before 6397's filter (7233 renter_tracker_alert, 7280 insurer_car_registration, 6441).
-- The live audit of Dec 19 found one renter review email sent after Dec 13 on a do_not_email booking.
-- The check now runs again when the email is sent: app.outbox_claim marks every due email of such a booking that is not
-- for staff (audience staff_*) suppressed before it claims. No applied migration is edited: app.outbox_claim is wrapped.
create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

alter function app.outbox_claim(integer, timestamptz) rename to outbox_claim_pre7315;
create function app.outbox_claim(p_limit integer default 20, p_now timestamptz default now())
returns table (id uuid, code text, category text, to_address text, to_name text, from_address text, reply_to text, subject text,
               payload jsonb, attempts integer, unsubscribe_url text, template_html text, template_text text)
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  update notification_outbox o
     set status = 'suppressed', status_reason = 'The booking is do_not_email (REQ-1011): checked again when sent', updated_at = now()
   where o.status in ('queued', 'delayed') and o.send_after <= p_now and o.booking_id is not null and o.audience not like 'staff\_%'
     and exists (select 1 from bookings b where b.id = o.booking_id and b.do_not_email);
  return query select * from app.outbox_claim_pre7315(p_limit, p_now);
end $$;
select pg_temp.copy_grants('app.outbox_claim(integer, timestamptz)'::regprocedure, 'app.outbox_claim_pre7315(integer, timestamptz)'::regprocedure);
revoke all on function app.outbox_claim_pre7315(integer, timestamptz) from public, anon, authenticated;
