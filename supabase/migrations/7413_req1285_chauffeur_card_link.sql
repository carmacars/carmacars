-- 7413 (REQ-1285, Abbas Dec 23 2026: "Make it a chauffeur booking. Those shouldn't need id. Fix that workflow and send
-- the card link asap"). SCHEMA_MARKER 7413.
-- A chauffeur booking is a chauffeur request (0093): we drive, so nothing asks for a licence, ID or date of birth. It had
-- no way to take a card. Now it is billed in one step: a price before HST becomes an invoice to the client (6461, the
-- /pay/invoice page, card through Airwallex), emailed, and the request is confirmed when that invoice is paid.
-- A new booking agreed by phone is entered in the same step. Self-drive rentals keep every ID rule: nothing here touches
-- bookings. No applied migration is edited.

alter table chauffeur_requests add column if not exists invoice_id uuid references partner_invoices (id);
create index if not exists chauffeur_requests_invoice_idx on chauffeur_requests (invoice_id) where invoice_id is not null;

-- p {request (id or CH-...), or a new booking: vehicle (name), date, start_time, hours, pickup_address, dropoff_address,
-- passengers, occasion, name, email, phone, notes; amount_cents (before HST), description, due_on, send_email}
create or replace function app.chauffeur_bill(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  x chauffeur_requests;
  c chauffeur_vehicles;
  i partner_invoices;
  q jsonb;
  j jsonb;
  v_ref text := nullif(btrim(coalesce(p ->> 'request', p ->> 'id', '')), '');
  v_amount bigint := nullif(p ->> 'amount_cents', '')::bigint;
  v_email boolean := coalesce(nullif(p ->> 'send_email', '')::boolean, true) and not app.comms_silent();
  v_to text;
  v_hours integer := nullif(p ->> 'hours', '')::integer;
  v_hst bigint;
  v_line text;
  v_base text := rtrim(coalesce((app.settings()).notify_base_url, 'https://carmacars.ca'), '/');
begin
  perform app.chauffeur_assert(p_by);
  if not app.partner_invoice_may(p_by) then raise exception 'Finance or an Admin bills a chauffeur booking' using errcode = '42501'; end if;
  if v_amount is not null and v_amount <= 0 then raise exception 'Enter the price before HST' using errcode = '22023'; end if;
  if v_ref is not null then
    select * into x from chauffeur_requests where id::text = v_ref or reference = upper(v_ref) for update;
    if x.id is null then raise exception 'Chauffeur request % not found', v_ref using errcode = 'P0002'; end if;
    if x.status in ('completed', 'cancelled', 'declined') then raise exception 'This request is closed (%)', x.status using errcode = '23514'; end if;
    select * into c from chauffeur_vehicles where id = x.chauffeur_vehicle_id;
  else
    if v_amount is null then raise exception 'Enter the price before HST' using errcode = '22023'; end if;
    select * into c from chauffeur_vehicles where active and (id::text = p ->> 'vehicle_id'
        or lower(replace(name, '-', ' ')) = lower(replace(btrim(coalesce(p ->> 'vehicle', '')), '-', ' ')));
    if c.id is null then
      raise exception 'Choose the chauffeur vehicle: %', (select string_agg(name, ', ' order by sort_order) from chauffeur_vehicles where active) using errcode = '22023';
    end if;
    if nullif(btrim(coalesce(p ->> 'name', '')), '') is null then raise exception 'Enter the client''s name' using errcode = '22023'; end if;
    if nullif(p ->> 'date', '') is null or nullif(p ->> 'start_time', '') is null then raise exception 'Enter the date and the pickup time of the drive' using errcode = '22023'; end if;
    if char_length(btrim(coalesce(p ->> 'pickup_address', ''))) < 3 then raise exception 'Enter the pickup address' using errcode = '22023'; end if;
    v_hours := coalesce(v_hours, 2);
    q := app.chauffeur_quote(c.id, v_hours);
    insert into chauffeur_requests (chauffeur_vehicle_id, service_date, start_time, hours, pickup_address, dropoff_address, passengers, occasion, notes,
      name, email, phone, rate_cents, renter_cents, hst_cents, total_cents, sheet_cents, cut_bps, markup_bps, partner_payout_cents, carmacars_keep_cents, handled_by)
    values (c.id, (p ->> 'date')::date, (p ->> 'start_time')::time, v_hours, btrim(p ->> 'pickup_address'),
      nullif(btrim(coalesce(p ->> 'dropoff_address', '')), ''), coalesce(nullif(p ->> 'passengers', '')::integer, 1), nullif(btrim(coalesce(p ->> 'occasion', '')), ''),
      nullif(btrim(coalesce(p ->> 'notes', '')), ''), btrim(p ->> 'name'), nullif(lower(btrim(coalesce(p ->> 'email', ''))), ''), nullif(btrim(coalesce(p ->> 'phone', '')), ''),
      (q ->> 'rate_cents')::bigint, (q ->> 'renter_cents')::bigint, (q ->> 'hst_cents')::bigint, (q ->> 'total_cents')::bigint, (q ->> 'sheet_cents')::bigint,
      (q ->> 'cut_bps')::integer, (q ->> 'markup_bps')::integer, (q ->> 'partner_payout_cents')::bigint, (q ->> 'carmacars_keep_cents')::bigint, p_by)
    returning * into x;
  end if;

  if x.invoice_id is not null then
    select * into i from partner_invoices where id = x.invoice_id for update;
  end if;
  if i.id is not null and i.status <> 'void' then
    if i.paid_cents >= i.total_cents then raise exception 'Invoice % is already paid', i.invoice_number using errcode = '23514'; end if;
    if v_amount is not null and v_amount <> i.subtotal_cents then
      raise exception 'Invoice % was made for % before HST: void it first, then bill the new price', i.invoice_number, app.fmt_money(i.subtotal_cents) using errcode = '23514';
    end if;
    -- a corrected address is the one it goes to, and the one reminders use
    v_to := nullif(lower(btrim(coalesce(p ->> 'email', ''))), '');
    if v_to is not null then
      update partner_invoices set to_email = v_to where id = i.id;
      update chauffeur_requests set email = v_to where id = x.id;
    end if;
    j := app.invoice_send(p_by, jsonb_build_object('id', i.id, 'email', v_email, 'to', v_to));
  else
    v_to := coalesce(nullif(lower(btrim(coalesce(p ->> 'email', ''))), ''), x.email);
    v_amount := coalesce(v_amount, x.renter_cents);
    v_line := coalesce(nullif(btrim(coalesce(p ->> 'description', '')), ''),
      format('Chauffeured %s, %s at %s, from %s%s', c.name, app.fmt_day(x.service_date), to_char(x.start_time, 'FMHH12:MI AM'), x.pickup_address,
             coalesce(' to ' || x.dropoff_address, '')));
    j := app.invoice_save(p_by, jsonb_build_object('to_name', x.name, 'to_email', v_to, 'to_phone', x.phone,
      'due_on', coalesce(nullif(p ->> 'due_on', '')::date, greatest(app.today(), x.service_date - 2)),
      'lines', jsonb_build_array(jsonb_build_object('description', v_line, 'quantity', 1, 'unit_cents', v_amount, 'hst', true))));
    j := app.invoice_send(p_by, jsonb_build_object('id', j ->> 'id', 'email', v_email));
    v_hst := public.calc_hst(v_amount, (app.settings()).hst_bps);
    update chauffeur_requests set invoice_id = (j ->> 'id')::uuid, email = coalesce(email, v_to), renter_cents = v_amount, hst_cents = v_hst,
           total_cents = v_amount + v_hst, carmacars_keep_cents = v_amount - partner_payout_cents
     where id = x.id returning * into x;
  end if;

  update chauffeur_requests set status = case when status = 'new' then 'quoted' else status end, quoted_at = coalesce(quoted_at, now()), handled_by = p_by
   where id = x.id returning * into x;
  update tasks set status = 'done', completed_at = now(), completion_note = coalesce(completion_note, 'Card link made: ' || (j ->> 'invoice_number'))
   where related_table = 'chauffeur_requests' and related_id = x.id and status in ('open', 'in_progress', 'waiting');
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'chauffeur_bill', 'chauffeur_requests', x.id::text, jsonb_build_object('invoice_number', j ->> 'invoice_number', 'total_cents', x.total_cents, 'emailed', v_email));
  return jsonb_build_object('id', x.id, 'reference', x.reference, 'status', x.status, 'invoice_number', j ->> 'invoice_number',
    'total_cents', (j ->> 'total_cents')::bigint, 'pay_url', v_base || '/pay/invoice/' || (j ->> 'view_token'),
    'emailed_to', case when v_email then j ->> 'sent_to' end);
end $$;
revoke all on function app.chauffeur_bill(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.chauffeur_bill(uuid, jsonb) to service_role;

-- paid: the chauffeur booking is confirmed
create or replace function app.chauffeur_invoice_paid() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  update chauffeur_requests set status = 'confirmed', confirmed_at = coalesce(confirmed_at, now())
   where invoice_id = new.id and status in ('new', 'quoted');
  return new;
end $$;
revoke all on function app.chauffeur_invoice_paid() from public, anon, authenticated;
grant execute on function app.chauffeur_invoice_paid() to service_role;
drop trigger if exists chauffeur_invoice_paid on partner_invoices;
create trigger chauffeur_invoice_paid after update of paid_cents on partner_invoices
  for each row when (new.partner_id is null and new.total_cents > 0 and new.paid_cents >= new.total_cents and old.paid_cents < old.total_cents)
  execute function app.chauffeur_invoice_paid();

-- cancelled or declined: the unpaid invoice is void, so no reminder goes out and the card page takes nothing
create or replace function app.chauffeur_closed_void() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  update partner_invoices set status = 'void', voided_at = now(), void_reason = 'Chauffeur booking ' || new.reference || ' ' || new.status
   where id = new.invoice_id and status <> 'void' and paid_cents = 0;
  return new;
end $$;
revoke all on function app.chauffeur_closed_void() from public, anon, authenticated;
grant execute on function app.chauffeur_closed_void() to service_role;
drop trigger if exists chauffeur_closed_void on chauffeur_requests;
create trigger chauffeur_closed_void after update of status on chauffeur_requests
  for each row when (new.invoice_id is not null and new.status in ('cancelled', 'declined'))
  execute function app.chauffeur_closed_void();

-- the door (staff pages and the connector)
create function pg_temp.door_add(p_branch text) returns void
language plpgsql as $f$
declare d text := pg_get_functiondef('app.door(uuid, text, text, text, jsonb)'::regprocedure);
begin
  if position(E'AS $function$\nbegin\n' in d) = 0 then raise exception 'app.door does not start with begin: add the branch by hand'; end if;
  execute replace(d, E'AS $function$\nbegin\n', E'AS $function$\nbegin\n' || p_branch);
end $f$;
select pg_temp.door_add($b$  if p_call in ('admin_do', 'va_do', 'ops_do') and p_name = 'chauffeur_bill' then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return app.chauffeur_bill(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
$b$);

-- the connector: chauffeur_booking, previewed then confirmed
create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;
-- no agent key bills a client, not even a preview (as 6343, 7313 and 7411)
alter function app.agent_guard(text, text, boolean) rename to agent_guard_pre7413;
create function app.agent_guard(p_hash text, p_tool text, p_confirm boolean) returns text
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if p_tool = 'chauffeur_booking' and exists (select 1 from api_keys k join agent_roles ar on ar.user_id = k.user_id where k.key_hash = p_hash) then
    return 'This tool is not allowed for an agent: a person does it in Admin.';
  end if;
  return app.agent_guard_pre7413(p_hash, p_tool, p_confirm);
end $$;
select pg_temp.copy_grants('app.agent_guard(text, text, boolean)'::regprocedure, 'app.agent_guard_pre7413(text, text, boolean)'::regprocedure);
revoke all on function app.agent_guard_pre7413(text, text, boolean) from public, anon, authenticated;

alter function app.api_action(text) rename to api_action_pre7413;
create function app.api_action(p_tool text) returns jsonb
language sql immutable set search_path = public, app, pg_temp as $$
  select case p_tool
    when 'chauffeur_booking' then '{"call":"ops_do","name":"chauffeur_bill","target":"chauffeur_request"}'::jsonb
    else app.api_action_pre7413(p_tool) end
$$;
select pg_temp.copy_grants('app.api_action(text)'::regprocedure, 'app.api_action_pre7413(text)'::regprocedure);
alter function app.api_target(text, jsonb) rename to api_target_pre7413;
create function app.api_target(p_target text, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if p_target = 'chauffeur_request' then
    return (select jsonb_build_object('reference', r.reference, 'name', r.name, 'status', r.status, 'service_date', r.service_date, 'total_cents', r.total_cents)
              from chauffeur_requests r where r.id::text = p ->> 'request' or r.reference = upper(coalesce(p ->> 'request', '')));
  end if;
  return app.api_target_pre7413(p_target, p);
end $$;
select pg_temp.copy_grants('app.api_target(text, jsonb)'::regprocedure, 'app.api_target_pre7413(text, jsonb)'::regprocedure);
revoke all on function app.api_action_pre7413(text), app.api_target_pre7413(text, jsonb) from public, anon, authenticated;

-- GUIDES 7413 START (generated by supabase/seed/gen-guides.mjs from docs/guides/content; do not edit by hand)
select app.guide_release_section('admin', 'chauffeur-service', 'chapter', 'insurance-replacements-rates-and-billing', 'Visitors book a driver and a luxury car or van by the hour on carmacars.ca/chauffeur. The vehicles come from a partner''s chauffeur price guide, each with a rate for 2 hours and a rate for 3 hours or more.

:::flow
Request | The visitor sends the date, hours and addresses
Quote | You check with the partner and send the quote
Confirm | The client agrees and pays
Done | Mark it completed after the trip
:::

## The requests

**Bookings** > **Requests and offers**, then the **Chauffeur** tab. Each request has its number (CH-1001 and up), the vehicle, the date and start time, the hours, the pickup and drop-off addresses, the passengers, the occasion and the notes.

1. The **Quote** column is the price for the client: the hours at the 2-hour rate (exactly 2 hours) or the 3+ hour rate (3 hours or more), before HST, then HST and the total. The line under it is the quote line to send.
2. **Partner, CarmaCars** shows the partner''s sheet amount, what the partner is owed (the sheet amount less the cut) and what CarmaCars keeps (the markup plus the cut).
3. Check the vehicle and the driver with the partner for that time. To change the vehicle or the hours, press **Change**: the quote is worked out again.
4. Send the quote line by email or phone, then press **Quoted** and say how you sent it. The task in the queue is done.
5. When the client agrees, take the payment (a payment link, or at pickup), press **Confirm** and note how it is paid.
6. After the trip press **Completed**. **Decline** or **Cancel** closes a request with the reason.

> Tip: To do has a line **Chauffeur requests to quote** while any request is new, and the card Chauffeur today lists the confirmed trips of the day.

## The vehicles and their rates

**People** > **Partners and investors** > the partner, card Chauffeur vehicles.

1. Each vehicle shows the partner''s rates an hour and the client''s (the markup added, rounded to the nearest dollar).
2. Press **Edit** to change a rate, give it its own markup or cut, change the passengers, or take it off the site.
3. A vehicle the partner also rents (chauffeur / rental) links to its car pages on the public page.

> Good to know: Booking requests for cars, offers and payments do not cover chauffeur trips: a chauffeur request is a quote that you send and confirm here.
', 'Chauffeur service', 'Chauffeur requests: quote, confirm and close them; the vehicles and their hourly rates.',
  'Visitors book a driver and a luxury car or van by the hour on carmacars.ca/chauffeur. The vehicles come from a partner''s chauffeur price guide, each with a rate for 2 hours and a rate for 3 hours or more.

:::flow
Request | The visitor sends the date, hours and addresses
Quote | You check with the partner and send the quote
Confirm | The client agrees and pays
Done | Mark it completed after the trip
:::

## The requests

**Bookings** > **Requests and offers**, then the **Chauffeur** tab. Each request has its number (CH-1001 and up), the vehicle, the date and start time, the hours, the pickup and drop-off addresses, the passengers, the occasion and the notes.

1. The **Quote** column is the price for the client: the hours at the 2-hour rate (exactly 2 hours) or the 3+ hour rate (3 hours or more), before HST, then HST and the total. The line under it is the quote line to send.
2. **Partner, CarmaCars** shows the partner''s sheet amount, what the partner is owed (the sheet amount less the cut) and what CarmaCars keeps (the markup plus the cut).
3. Check the vehicle and the driver with the partner for that time. To change the vehicle or the hours, press **Change**: the quote is worked out again.
4. Send the quote line by email or phone, then press **Quoted** and say how you sent it. The task in the queue is done.
5. When the client agrees, take the payment (a payment link, or at pickup), press **Confirm** and note how it is paid.
6. After the trip press **Completed**. **Decline** or **Cancel** closes a request with the reason.

## Take a card payment

No licence, ID or date of birth: we drive. Press **Card link** on the request (or **New booking with card link** for one agreed by phone), check the email and the price before HST, and confirm. The client gets an invoice to pay by card, and the request is confirmed when it is paid.

> Tip: To do has a line **Chauffeur requests to quote** while any request is new, and the card Chauffeur today lists the confirmed trips of the day.

## The vehicles and their rates

**People** > **Partners and investors** > the partner, card Chauffeur vehicles.

1. Each vehicle shows the partner''s rates an hour and the client''s (the markup added, rounded to the nearest dollar).
2. Press **Edit** to change a rate, give it its own markup or cut, change the passengers, or take it off the site.
3. A vehicle the partner also rents (chauffeur / rental) links to its car pages on the public page.

> Good to know: Booking requests for cars, offers and payments do not cover chauffeur trips: a chauffeur request is a quote that you send and confirm here.
',
  '<p class="gd-p">Visitors book a driver and a luxury car or van by the hour on carmacars.ca/chauffeur. The vehicles come from a partner&#39;s chauffeur price guide, each with a rate for 2 hours and a rate for 3 hours or more.</p><ol class="gd-flow"><li><b>1</b><span>Request</span><em>The visitor sends the date, hours and addresses</em></li><li><b>2</b><span>Quote</span><em>You check with the partner and send the quote</em></li><li><b>3</b><span>Confirm</span><em>The client agrees and pays</em></li><li><b>4</b><span>Done</span><em>Mark it completed after the trip</em></li></ol><section class="gd-task" id="chauffeur-service-the-requests" data-gd-task><h2 class="gd-h2">The requests</h2><p class="gd-p"><b class="gd-ui">Bookings</b> &gt; <b class="gd-ui">Requests and offers</b>, then the <b class="gd-ui">Chauffeur</b> tab. Each request has its number (CH-1001 and up), the vehicle, the date and start time, the hours, the pickup and drop-off addresses, the passengers, the occasion and the notes.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The <b class="gd-ui">Quote</b> column is the price for the client: the hours at the 2-hour rate (exactly 2 hours) or the 3+ hour rate (3 hours or more), before HST, then HST and the total. The line under it is the quote line to send.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Partner, CarmaCars</b> shows the partner&#39;s sheet amount, what the partner is owed (the sheet amount less the cut) and what CarmaCars keeps (the markup plus the cut).</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Check the vehicle and the driver with the partner for that time. To change the vehicle or the hours, press <b class="gd-ui">Change</b>: the quote is worked out again.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Send the quote line by email or phone, then press <b class="gd-ui">Quoted</b> and say how you sent it. The task in the queue is done.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">When the client agrees, take the payment (a payment link, or at pickup), press <b class="gd-ui">Confirm</b> and note how it is paid.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">After the trip press <b class="gd-ui">Completed</b>. <b class="gd-ui">Decline</b> or <b class="gd-ui">Cancel</b> closes a request with the reason.</div></li></ol></div></section><section class="gd-task" id="chauffeur-service-take-a-card-payment" data-gd-task><h2 class="gd-h2">Take a card payment</h2><p class="gd-p">No licence, ID or date of birth: we drive. Press <b class="gd-ui">Card link</b> on the request (or <b class="gd-ui">New booking with card link</b> for one agreed by phone), check the email and the price before HST, and confirm. The client gets an invoice to pay by card, and the request is confirmed when it is paid.</p><aside class="gd-box"><span class="gd-lbl">Tip</span><div>To do has a line <b class="gd-ui">Chauffeur requests to quote</b> while any request is new, and the card Chauffeur today lists the confirmed trips of the day.</div></aside></section><section class="gd-task" id="chauffeur-service-the-vehicles-and-their-rates" data-gd-task><h2 class="gd-h2">The vehicles and their rates</h2><p class="gd-p"><b class="gd-ui">People</b> &gt; <b class="gd-ui">Partners and investors</b> &gt; the partner, card Chauffeur vehicles.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Each vehicle shows the partner&#39;s rates an hour and the client&#39;s (the markup added, rounded to the nearest dollar).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Edit</b> to change a rate, give it its own markup or cut, change the passengers, or take it off the site.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A vehicle the partner also rents (chauffeur / rental) links to its car pages on the public page.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Booking requests for cars, offers and payments do not cover chauffeur trips: a chauffeur request is a quote that you send and confirm here.</div></aside></section>');
-- GUIDES 7413 END
