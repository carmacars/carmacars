-- 5602: extensions and expiring bookings are leads (REQ-690, queue doc section 189).
-- The owner, Dec 1: "Extensions and expiring bookings should be considered leads too, which stays on the sales person that sold
-- that rental until it is two hours before the rental ends, in which case it opens up to everybody". And: "Extensions have to be
-- handled by the same salesperson, but if they're not helping them, then it can be assigned to a different salesperson or back to
-- admin." (Reassign and Return are the existing Admin buttons.)
--   1. app.job_expiring_booking_leads (with the 15-minute capture job): a confirmed or on-rent rental that ends within 48 hours
--      gets one renter lead (source expiring_booking, once per booking and end time). It is assigned to the salesperson who sold
--      the rental (bookings.sales_staff_id), when they may take leads, and a To do for Sales goes to them. The lead says
--      payload.opens_at: 2 hours before the rental ends.
--   2. Until opens_at only that salesperson, customer service and the Admins see the lead (app.sl_route_ok); at opens_at the job
--      clears the assignment (an Admin's own assignment stays) and every salesperson sees it, as any lead.
--   3. The lead closes by itself when the rental is returned, closed or cancelled, or when it was extended (the end moved: a new
--      lead is made for the new end when it nears).
-- No applied migration is edited: the capture job is wrapped, app.sl_route_ok is replaced with the same signature.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '5602: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

create unique index if not exists leads_expiring_booking_once on leads ((payload ->> 'booking_id'), (payload ->> 'return_at')) where source = 'expiring_booking';

insert into task_rules (task_type, queue, title, priority, description)
values ('expiring_booking_lead', 'sales', 'Rental ending soon: offer an extension', 'normal',
        'A rental you sold ends within 48 hours. Call or text the renter and offer an extension. If you do not help them, it opens to every salesperson 2 hours before the rental ends.')
on conflict (task_type) do nothing;

-- who sees a lead: as 5601, and until its opens_at only the assignee, customer service and Admins
create or replace function app.sl_route_ok(p_user uuid, l leads, p_now timestamptz default now()) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(app.user_is_admin(p_user), false) or coalesce(app.user_va_has(p_user, 'cs'), false)
      or coalesce(l.assigned_to = p_user or l.sourced_by = p_user or l.generated_by = p_user, false)
      or exists (select 1 from lead_claims c where c.lead_id = l.id and c.claimed_by = p_user and c.expires_at > p_now)
      or (not exists (select 1 from lead_claims c where c.lead_id = l.id and c.claimed_by <> p_user and c.expires_at > p_now)
          and case when l.source = 'expiring_booking' and l.assigned_to is not null and l.payload ->> 'opens_at' is not null
                   then p_now >= (l.payload ->> 'opens_at')::timestamptz
                   else l.created_at <= p_now - interval '15 minutes' or (l.created_at <= p_now - interval '10 minutes' and coalesce(app.staff_is_manager(p_user), false)) end)
$$;

-- the lead is not new news: no new-lead alert (the salesperson gets the To do)
select pg_temp.patch_fn('app.lead_alert_lead(leads, text, leads)'::regprocedure,
  'l.source in (''missed_call'', ''visitor_signal'')', 'l.source in (''missed_call'', ''visitor_signal'', ''expiring_booking'')');

create or replace function app.job_expiring_booking_leads(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r record;
  rn renters;
  v_lead uuid;
  v_rep uuid;
  v_car text;
  v_opens timestamptz;
  n integer := 0;
begin
  -- the rental came back, was cancelled, or its end moved (extended): the lead is done
  update leads l set status = 'closed', handled_at = p_now, closed_reason = 'The rental was returned, cancelled or extended', assigned_to = null, updated_at = p_now
   where l.source = 'expiring_booking' and l.handled_at is null
     and exists (select 1 from bookings b where b.id = (l.payload ->> 'booking_id')::uuid
                  and (b.status not in ('confirmed', 'on_rent') or b.return_at <> (l.payload ->> 'return_at')::timestamptz));
  delete from lead_claims c using leads l where l.id = c.lead_id and l.source = 'expiring_booking' and l.handled_at is not null;
  -- 2 hours before the end: open to everybody (an Admin's own assignment stays)
  update leads l set assigned_to = null, updated_at = p_now
   where l.source = 'expiring_booking' and l.handled_at is null and l.assigned_to is not null and l.admin_assigned_at is null
     and (l.payload ->> 'opens_at')::timestamptz <= p_now;
  for r in
    select b.id, b.booking_number, b.vehicle_id, b.return_at, b.renter_id, b.sales_staff_id
      from bookings b
     where b.status in ('confirmed', 'on_rent') and b.booking_type <> 'owner' and not b.is_placeholder
       and b.return_at > p_now and b.return_at <= p_now + interval '48 hours'
       and not exists (select 1 from leads l where l.source = 'expiring_booking' and l.payload ->> 'booking_id' = b.id::text and l.payload ->> 'return_at' = b.return_at::text)
     order by b.id
  loop
    select * into rn from renters x where x.id = r.renter_id;
    continue when rn.id is null or rn.is_blocked or rn.merged_into is not null or (rn.email is null and rn.mobile is null) or app.email_is_test(rn.email);
    -- the renter already has the next rental (or an offer for it) starting around this one's end: nothing to extend
    continue when exists (select 1 from bookings x where x.renter_id = r.renter_id and x.id <> r.id and x.status in ('offered', 'pending_payment', 'confirmed', 'on_rent')
                            and x.pickup_at >= r.return_at - interval '1 day' and x.created_at > p_now - interval '10 days');
    v_car := coalesce(app.vehicle_name(r.vehicle_id), 'a car');
    v_opens := r.return_at - interval '2 hours';
    v_rep := case when r.sales_staff_id is not null and app.staff_leads_ok(r.sales_staff_id) and not app.staff_is_test(r.sales_staff_id) then r.sales_staff_id end;
    -- the lead goes to the salesperson who sold the rental: the system's own move (app.leads_open_on_insert leaves it)
    perform set_config('app.lead_admin_move', 'on', true);
    insert into leads (kind, name, email, phone, message, payload, source, vehicle_text, assigned_to, status)
    values ('contact', nullif(btrim(rn.legal_name), ''), nullif(lower(btrim(rn.email)), ''), nullif(btrim(rn.mobile), ''),
            format('Rental %s (%s) ends %s. Offer an extension.', r.booking_number, v_car, to_char(r.return_at at time zone 'America/Toronto', 'Mon FMDD, HH12:MI am')),
            jsonb_build_object('form', 'expiring_booking', 'booking_id', r.id, 'booking_number', r.booking_number, 'renter_id', r.renter_id, 'vehicle', v_car,
                               'return_at', r.return_at::text, 'opens_at', case when v_rep is not null then v_opens::text end),
            'expiring_booking', v_car, v_rep, 'new')
    returning id into v_lead;
    perform set_config('app.lead_admin_move', '', true);
    if v_rep is not null then
      perform app.raise_task(p_type => 'expiring_booking_lead',
                             p_title => left(format('Offer %s an extension: rental %s ends soon', coalesce(nullif(btrim(rn.legal_name), ''), 'the renter'), r.booking_number), 200),
                             p_detail => format('The %s ends %s. It opens to every salesperson at %s if you do not help them.', v_car,
                                                to_char(r.return_at at time zone 'America/Toronto', 'Mon FMDD, HH12:MI am'), to_char(v_opens at time zone 'America/Toronto', 'HH12:MI am')),
                             p_renter => r.renter_id, p_booking => r.id, p_related_table => 'leads', p_related_id => v_lead,
                             p_dedupe => 'expiring_booking_lead:' || r.id || ':' || r.return_at::text);
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

alter function app.job_capture(timestamptz) rename to job_capture_pre5602;
create function app.job_capture(p_now timestamptz default now()) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v text := app.job_capture_pre5602(p_now);
  n integer;
begin
  begin
    n := app.job_expiring_booking_leads(p_now);
  exception when others then
    raise warning 'expiring booking leads failed: %', sqlerrm;
    n := 0;
  end;
  return v || case when n > 0 then format(', expiring bookings made leads %s', n) else '' end;
end $$;

do $$
declare f regprocedure; g text;
begin
  -- the capture job keeps the grants of the one it wraps; the new job is for the service role only
  for f, g in select 'app.job_capture(timestamptz)'::regprocedure, 'service_role' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to %I', f, g);
  end loop;
  foreach f in array array['app.job_expiring_booking_leads(timestamptz)'::regprocedure] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
