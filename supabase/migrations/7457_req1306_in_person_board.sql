-- 7457 (REQ-1306, after REQ-574): what the In person page shows. The customer tablet (/kiosk on the website, the same flow in
-- the app) marks a request with request_details.kiosk; this read lists the tablet's requests and the ones a customer started
-- and did not send, newest first, for the last 24 hours. Staff with customer service or Sales, and an Admin; Sales read a phone
-- number masked (REQ-495), as on every read through the door (2900), which this read does not pass.
create function app.in_person_board(p_by uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_since timestamptz := now() - interval '24 hours';
  v jsonb;
begin
  if not (app.user_is_admin(p_by) or app.user_va_has(p_by, 'cs', 'sales')) then
    raise exception 'Not permitted' using errcode = '42501';
  end if;
  v := jsonb_build_object(
    'sent', coalesce((select jsonb_agg(x.j order by x.at desc) from (
      select b.requested_at as at, jsonb_build_object('number', b.booking_number, 'status', b.status, 'at', b.requested_at,
               'name', r.legal_name, 'car', app.vehicle_name(b.vehicle_id), 'pickup_at', b.pickup_at, 'return_at', b.return_at,
               'signed', exists (select 1 from rental_agreements a where a.booking_id = b.id and a.status = 'signed')) as j
        from bookings b left join renters r on r.id = b.renter_id
       where b.requested_at > v_since and b.request_details ? 'kiosk'
         and b.status in ('requested', 'offered', 'pending_payment', 'confirmed')
       order by b.requested_at desc limit 30) x), '[]'::jsonb),
    'started', coalesce((select jsonb_agg(x.j order by x.at desc) from (
      select d.updated_at as at, jsonb_strip_nulls(jsonb_build_object('id', d.id, 'at', d.updated_at,
               'name', nullif(btrim(concat_ws(' ', d.data ->> 'first', d.data ->> 'last')), ''),
               'contact', coalesce(nullif(d.data ->> 'phone', ''), nullif(d.data ->> 'email', '')),
               'car', app.vehicle_name(v.id), 'car_id', v.id,
               'from', case when d.data ->> 'from' ~ '^\d{4}-\d{2}-\d{2}$' and d.data ->> 'tf' ~ '^\d{2}:\d{2}$' then (d.data ->> 'from') || 'T' || (d.data ->> 'tf') end,
               'to', case when d.data ->> 'to' ~ '^\d{4}-\d{2}-\d{2}$' and d.data ->> 'tt' ~ '^\d{2}:\d{2}$' then (d.data ->> 'to') || 'T' || (d.data ->> 'tt') end,
               'lead', (select c.lead_id from contact_captures c where c.draft_id = d.id and c.lead_id is not null order by c.last_at desc limit 1))) as j
        from form_drafts d left join vehicle_listings l on l.slug = d.data ->> 'car' left join vehicles v on v.id = l.vehicle_id
       where d.form_code = 'booking_request' and d.device_label = 'Customer tablet' and d.submitted_at is null and d.updated_at > v_since
         -- a name or a way to reach them: a car looked at and left is nobody's unfinished request
         and (nullif(btrim(coalesce(d.data ->> 'first', '')), '') is not null or nullif(d.data ->> 'phone', '') is not null or nullif(d.data ->> 'email', '') is not null)
         -- the same customer sent a request since: this one is done
         and not exists (select 1 from bookings b join renters r on r.id = b.renter_id
                          where b.requested_at > greatest(v_since, d.created_at) and b.request_details ? 'kiosk' and lower(r.email) = lower(nullif(d.data ->> 'email', '')))
       order by d.updated_at desc limit 20) x), '[]'::jsonb));
  return case when app.viewer_masks_phones(p_by) then app.mask_phones_in(p_by, v, app.phone_our_number()) else v end;
end $$;
revoke all on function app.in_person_board(uuid) from public, anon, authenticated;
grant execute on function app.in_person_board(uuid) to service_role;

create function public.server_in_person_board(p_by uuid) returns jsonb
language sql set search_path = public, app as $$ select app.in_person_board(p_by) $$;
revoke all on function public.server_in_person_board(uuid) from public, anon, authenticated;
grant execute on function public.server_in_person_board(uuid) to service_role;
