-- REQ-1529: faults found by reading what renters really got between Dec 30 and Jan 1, next to the code that wrote it.
-- 1. "Your rental agreement, version 2 ... coverage.activation_ref: was (blank), now paid": a field name of ours, and a correction nobody has to read.
-- 2. The pickup email printed the note for our field person ("Made from the booking. Fleet can change the time ...", "procedure 3").
-- 3. "The Volkswagen Jetta is not available for your dates. The 2021 Volkswagen Jetta is".
-- 4. "See you at 3:00 pm today" and "Pickup today: meets you at 3:00 pm" in the same second.
-- 5. "Still missing: ... and jobindeep Sohi accepts the rental terms", "Thanks, abdullah".
-- 6. "151 cars ready to rent this week": most of them are partner cars we have to ask for, and ours were not in the list.
-- 7. Two welcome texts in four hours, each with "Save us as a contact".
-- 8. "We corrected details. Nothing you agreed to changes", above a new return date and a total $299 higher; "was" and "now" of every price line in one row.
-- 9. "Back to where it was at pickup (Not recorded)"; "is 2 hours overdue" ten hours after the return; "the physical Card card ending ----".
create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '% no longer contains: %', p_fn, left(p_old, 80); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ---------------------------------------------------------------- 1. agreement versions
-- every key of the agreement's snapshot has a name people read; a new key without one reads as words, never as code
select pg_temp.patch_fn('app.agreement_key_label_pre0198(text,jsonb)'::regprocedure, $q$    else p_key end;$q$,
  $q$    when 'coverage.provider' then 'Coverage: provider' when 'coverage.activation_ref' then 'Coverage: reference'
    else initcap(left(part[1], 1)) || substr(part[1], 2) || coalesce(': ' || replace(array_to_string(part[2:], ' '), '_', ' '), '') end;$q$);
select pg_temp.patch_fn('app.agreement_key_value_pre0198(text,text)'::regprocedure, $q$  return p_value;$q$,
  $q$  if p_key = 'coverage.option' then return case p_value when '1' then 'Own policy with OPCF 27' when '2' then 'Credit card coverage' when '3' then 'Protection Plan' else p_value end; end if;
  if p_key in ('places.pickup_method', 'places.return_method', 'price.rate_applied') or p_key like 'drivers.%.role' then return replace(p_value, '_', ' '); end if;
  return p_value;$q$);
-- what of a version's changes a renter reads: not our own reference, and the total stands for the tax, the subtotal and the price lines it adds up
create function app.agreement_changes_shown(p_changes jsonb) returns jsonb language sql immutable set search_path = pg_catalog as $$
  select coalesce(jsonb_agg(c order by n), '[]'::jsonb) from jsonb_array_elements(coalesce(p_changes, '[]'::jsonb)) with ordinality x(c, n)
   where c ->> 'key' not in ('coverage.provider', 'coverage.activation_ref', 'vehicle.fleet_number')
     and not (c ->> 'key' in ('price.lines', 'price.subtotal_cents', 'price.hst_cents') and p_changes @> '[{"key": "price.total_cents"}]')
$$;
-- a filed correction is worth an email only when it changes something they read, and more than the cents a sum was rounded by. A deposit, a rate or the kilometres always count.
create function app.agreement_version_told(p_version uuid) returns boolean language sql stable security definer set search_path = public, app, pg_temp as $$
  select v.kind in ('pickup', 'return') or v.status = 'awaiting_signature' or jsonb_array_length(coalesce(v.changes, '[]'::jsonb)) = 0
      or exists (select 1 from jsonb_array_elements(app.agreement_changes_shown(v.changes)) c
                  where not (c ->> 'key' in ('price.lines', 'price.subtotal_cents', 'price.hst_cents', 'price.total_cents')
                             and coalesce(abs((v.snapshot #>> '{price,total_cents}')::bigint - (o.snapshot #>> '{price,total_cents}')::bigint) < 100, false)))
    from agreement_versions v
    left join lateral (select x.snapshot from agreement_versions x where x.booking_id = v.booking_id and x.version_no < v.version_no order by x.version_no desc limit 1) o on true
   where v.id = p_version
$$;
revoke all on function app.agreement_changes_shown(jsonb), app.agreement_version_told(uuid) from public, anon, authenticated;
grant execute on function app.agreement_changes_shown(jsonb), app.agreement_version_told(uuid) to service_role;
select pg_temp.patch_fn('app.agreement_version_notify(uuid,boolean)'::regprocedure, $q$  n := app.agreement_version_notify_pre0910(p_version, p_resend);$q$,
  $q$  if not p_resend and not app.agreement_version_told(p_version) then return 0; end if;   -- 7975: it stays in the booking's documents
  n := app.agreement_version_notify_pre0910(p_version, p_resend);$q$);

-- ---------------------------------------------------------------- 2. the meeting note
-- what a person typed for the meeting is for the renter; what the site wrote for the field person is not
create function app.renter_meeting_note(j field_jobs) returns text language sql immutable set search_path = pg_catalog as $$
  select case when t <> '' and t !~* '(made from the booking|not paid yet|\(procedure [0-9]|recorded with the details later|photos and readings of this)' then t
              when j.kind::text in ('delivery', 'pickup_from_renter') then 'We will call you when we arrive.' else '' end
    from (select btrim(regexp_replace(coalesce(j.instructions, ''), '(^|\n)Taken over by [^\n]*', '', 'g'), E' \n') as t) x
$$;
revoke all on function app.renter_meeting_note(field_jobs) from public, anon, authenticated;
grant execute on function app.renter_meeting_note(field_jobs) to service_role;
select pg_temp.patch_fn('app.ntf_booking_pre0681(uuid)'::regprocedure, $q$coalesce(nullif(pj.instructions, ''), 'We will call you when we arrive.')$q$,
  $q$case when b.status = 'on_rent' then app.renter_meeting_note(rj) else app.renter_meeting_note(pj) end$q$);

-- ---------------------------------------------------------------- 3. another car of the same kind
select pg_temp.patch_fn('app.request_other_car(uuid)'::regprocedure,
  $q$format('The %s is not available for your dates. The %s is, so this offer is for that car. Approve, sign and pay to book it. First to pay gets it.',
      app.vehicle_name(b.vehicle_id), app.vehicle_name(v_car))$q$,
  $q$(select case when a.make = o.make and a.model = o.model
                 then format('The %s you picked is not available on your dates. We have another one that is free, a %s, so this offer is for that car.', concat_ws(' ', a.make, a.model), app.vehicle_name(o.id))
                 else format('The %s is not available for your dates. The %s is, so this offer is for that car.', app.vehicle_name(a.id), app.vehicle_name(o.id)) end
              || ' Approve, sign and pay to book it. First to pay gets it.' from vehicles a, vehicles o where a.id = b.vehicle_id and o.id = v_car)$q$);

-- ---------------------------------------------------------------- 4. one email before the pickup, not two
-- who meets them, where, what to bring and the deposit are in "Pickup today". "See you at ..." goes when nobody is assigned yet, or a document is missing.
select pg_temp.patch_fn('app.notify_reminders_pre0970(timestamptz)'::regprocedure, $q$                and app.car_still_out(b.id, p_now) is null loop   -- 7892
      v_id := app.ntf_emit('renter_pickup_soon'$q$, $q$                and app.car_still_out(b.id, p_now) is null   -- 7892
                and (app.ntf_missing_items(b.id) <> '' or not exists (select 1 from field_jobs j where j.booking_id = b.id and j.kind in ('handover', 'delivery')
                       and j.status not in ('cancelled', 'done') and j.assigned_to is not null)) loop   -- 7975
      v_id := app.ntf_emit('renter_pickup_soon'$q$);

-- ---------------------------------------------------------------- 5. what is still missing
select pg_temp.patch_fn('app.renter_still_needed_pre2920(uuid)'::regprocedure, $q$d.full_name || ' accepts the rental terms'$q$, $q$'The rental terms accepted by ' || d.full_name$q$);
-- a name typed in small or in capital letters is written as a name
select pg_temp.patch_fn('app.notification_payload(text,app_events,jsonb)'::regprocedure, $q$begin
  if p_code not in$q$, $q$begin
  if x ->> 'first_name' ~ '^([[:lower:]]{2,}|[[:upper:]]{3,})$' and x ->> 'first_name' <> 'there' then x := x || jsonb_build_object('first_name', initcap(x ->> 'first_name')); end if;   -- 7975
  if p_code not in$q$);
-- the offer names the rental charge as the confirmation does, without the list of rates
select pg_temp.patch_fn('app.ntf_payload_base(text,app_events,jsonb)'::regprocedure,
  $q$jsonb_build_object('label', coalesce(l ->> 'label', l ->> 'description', initcap(replace(l ->> 'charge_type', '_', ' ')))$q$,
  $q$jsonb_build_object('label', regexp_replace(coalesce(l ->> 'label', l ->> 'description', initcap(replace(l ->> 'charge_type', '_', ' '))), ' \(daily, weekend, weekly or monthly rate\)$', '')$q$);

-- ---------------------------------------------------------------- 6. the weekly email
-- our own cars come first (Dec 29), the ones free tomorrow before the others, and the headline says only what is true of every car in it
select pg_temp.patch_fn('app.marketing_weekly_payload(timestamptz)'::regprocedure,
  $q$(select * from app.marketing_listed_cars() order by published_at desc nulls last, name limit s.marketing_weekly_cars) c;$q$,
  $q$(select m.* from (select l.*, v.supply_type = 'partner' as theirs, app.vehicle_is_available(v.id, p_now + interval '1 day', p_now + interval '2 days') as free
                          from app.marketing_listed_cars() l join vehicles v on v.id = l.vehicle_id) m
            order by m.theirs, m.free desc, m.published_at desc nulls last, m.name limit s.marketing_weekly_cars) c;$q$);
select pg_temp.patch_fn('app.marketing_weekly_payload(timestamptz)'::regprocedure,
  $q$'url', s.notify_base_url || '/cars/' || c.slug) order by c.published_at desc nulls last, c.name)$q$,
  $q$'url', s.notify_base_url || '/cars/' || c.slug) order by c.theirs, c.free desc, c.published_at desc nulls last, c.name)$q$);
select pg_temp.patch_fn('app.marketing_weekly_payload(timestamptz)'::regprocedure, $q$' ready to rent this week'$q$, $q$' to choose from this week'$q$);

-- ---------------------------------------------------------------- 7. one welcome text
-- the same number is welcomed once in three days; what they ask in between gets an answer, and every offer has its own message
select pg_temp.patch_fn('app.contact_confirm_claim(text,text,text)'::regprocedure, $q$begin
  insert$q$, $q$begin
  if p_channel = 'text' and exists (select 1 from contact_confirmations c where c.channel = 'text' and c.contact = p_contact
       and c.sent_on > app.local_date(now()) - 3) then return false; end if;   -- 7975
  insert$q$);

-- ---------------------------------------------------------------- 8. a version that needs no signature says what it is
select pg_temp.patch_fn('app.ntf_payload_pre0156(text,app_events,jsonb)'::regprocedure, $q$                        else 'We corrected details on your rental agreement.$q$,
  $q$                        when exists (select 1 from jsonb_array_elements(app.agreement_changes_shown(v.changes)) c
                                      where c ->> 'key' ~ '^(dates|price|places|wording|payment)\.' or c ->> 'key' ~ '^drivers\..*\.(present|role)$' or c ->> 'key' in ('vehicle.id', 'coverage.option'))
                          then 'Your booking changed, so your agreement has a new version. What changed is below. You do not have to sign again; both agreements are attached.'
                        else 'We corrected details on your rental agreement.$q$);
select pg_temp.patch_fn('app.ntf_payload_pre0156(text,app_events,jsonb)'::regprocedure, $q$from jsonb_array_elements(v.changes) c)$q$, $q$from jsonb_array_elements(app.agreement_changes_shown(v.changes)) c)$q$);
select pg_temp.patch_fn('app.ntf_payload_pre0156(text,app_events,jsonb)'::regprocedure, $q$'has_changes', jsonb_array_length(v.changes) > 0$q$, $q$'has_changes', app.agreement_changes_shown(v.changes) <> '[]'::jsonb$q$);
select pg_temp.patch_fn('app.ntf_payload_base(text,app_events,jsonb)'::regprocedure, $q$from jsonb_array_elements(p -> 'signers') g), '')$q$,
  $q$from jsonb_array_elements(p -> 'signers') g where g ->> 'signer_name' !~ '^(CarmaCars|Agent )'), '')$q$);   -- CarmaCars is named once, at the end

-- ---------------------------------------------------------------- 9. the return and pickup emails
select pg_temp.patch_fn('app.notification_payload(text,app_events,jsonb)'::regprocedure, $q$  if p_code not in ('renter_rental_started'$q$,
  $q$  if p_code in ('renter_return_soon', 'renter_return_reminder') and x ->> 'fuel_out' = 'Not recorded' then x := x || '{"fuel_out": "as full as you got it"}'::jsonb; end if;   -- 7975
  if p_code not in ('renter_rental_started'$q$);
update notification_catalogue set preheader = 'The car is overdue. Return it or pay for an extension now.' where code = 'renter_late_return_final';
update notification_catalogue set preheader = 'Bring your original driver''s licence.' where code = 'renter_identity_approved';
