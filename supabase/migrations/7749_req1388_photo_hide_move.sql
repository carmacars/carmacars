-- 7749 (REQ-1388): an Admin hides one photo of a car from every public place and shows it again, and moves a photo that was
-- filed on the wrong car to the right one. Both on the car's Listing tab and as Admin connector tools (preview, then confirm).
--   1. vehicle_photos.hidden_at. A hidden photo was only possible for a studio view (3030: Take off the site); a car's own photo
--      came back on the site with the next job or publish that set is_public. The guard of 0566 now keeps is_public off while
--      the photo is hidden, so every public read (they all read is_public) leaves it out. Nothing is deleted.
--   2. app.photo_hide {photo, hidden}, app.photo_move {photo, vehicle}: Admins only, in the audit log.
--   3. The connector's photo_standard links: a partner car's photos are kept in vehicle-public (partners/<car>/..., REQ-1150),
--      the links named vehicle-originals and failed. Each photo also says whether it is hidden.
-- Every function is changed in place from its live definition (patch_fn). The table is changed last (REQ-1059). SCHEMA_MARKER 7749.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig); n integer := position(p_old in d);
begin
  if n = 0 then raise exception '7749: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute overlay(d placing p_new from n for length(p_old));
end $$;

-- ================================================================ 1. hidden means not public, whatever sets is_public
select pg_temp.patch_fn('app.vehicle_photos_watermark_guard()'::regprocedure,
  $o$coalesce(new.quality_flags ? 'watermark', false) then$o$, $n$(new.hidden_at is not null or coalesce(new.quality_flags ? 'watermark', false)) then$n$);
-- a studio view being made again stays live by its path (r45.redo_live), not by is_public
select pg_temp.patch_fn('app.photo_render_live(vehicle_photos)'::regprocedure, 'select coalesce((ph.r48 and', 'select ph.hidden_at is null and coalesce((ph.r48 and');
select pg_temp.patch_fn('app.photo_r48_angle(uuid, jsonb)'::regprocedure, $o$set is_public = (v_do = 'show'),$o$,
  $n$set is_public = (v_do = 'show'), hidden_at = case when v_do = 'hide' then now() end,$n$);
-- the cover, the picture of the car in lists and mail, and what a studio view is made from: never a hidden photo
select pg_temp.patch_fn('app.primary_photo(uuid)'::regprocedure, 'where ph.vehicle_id = p_vehicle and', 'where ph.vehicle_id = p_vehicle and ph.hidden_at is null and');
select pg_temp.patch_fn('app.vehicle_cover_image(uuid)'::regprocedure, 'where ph.vehicle_id = p_vehicle and', 'where ph.vehicle_id = p_vehicle and ph.hidden_at is null and');
select pg_temp.patch_fn('app.row_car_photos(uuid[])'::regprocedure, 'and ph.is_cover and', 'and ph.is_cover and ph.hidden_at is null and');
select pg_temp.patch_fn('app.photo_r48_refs(uuid, text)'::regprocedure, 'where ph.vehicle_id = p_vehicle and', 'where ph.vehicle_id = p_vehicle and ph.hidden_at is null and');
select pg_temp.patch_fn('app.photo_r48_extra_queue(uuid, integer)'::regprocedure, 'where ph.vehicle_id = p_vehicle and', 'where ph.vehicle_id = p_vehicle and ph.hidden_at is null and');

-- ================================================================ 2. hide, show, move
create function app.photo_hide(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare ph vehicle_photos; v_hide boolean := (p ->> 'hidden')::boolean; v_public boolean;
begin
  perform app.assert_admin(p_by);
  if v_hide is null then raise exception 'Say hidden true or false' using errcode = '22023'; end if;
  select * into ph from vehicle_photos where id = nullif(p ->> 'photo', '')::uuid for update;
  if ph.id is null or ph.replaced_at is not null or ph.status = 'rejected' then raise exception 'That photo is not one of the car''s photos now' using errcode = 'P0002'; end if;
  if (ph.hidden_at is not null or (ph.r48 and coalesce((ph.r45 ->> 'hidden')::boolean, false))) = v_hide then
    return jsonb_build_object('photo', ph.id, 'hidden', v_hide, 'on_site', ph.is_public, 'changed', false);
  end if;
  -- with it, the studio cut-out made from it (r48_source). Shown again: only what was approved goes back
  update vehicle_photos x set hidden_at = case when v_hide then now() end,
         is_public = not v_hide and x.status = 'approved' and nullif(x.processed_path, '') is not null
                     and not (x.ai_generated and coalesce(x.r45 ->> 'state', '') = 'flagged')
                     and (x.r48 or coalesce((select st.is_public from listing_shot_types st where st.code = x.shot_type), false)),
         r45 = case when x.r48 then coalesce(x.r45, '{}'::jsonb) || jsonb_build_object('hidden', v_hide) else x.r45 end
   where x.id = ph.id or (x.r48_source = ph.id and x.replaced_at is null);
  select is_public into v_public from vehicle_photos where id = ph.id;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (p_by, case when v_hide then 'photo_hidden' else 'photo_shown' end, 'vehicle_photos', ph.id::text,
          jsonb_build_object('hidden', not v_hide, 'on_site', ph.is_public), jsonb_build_object('hidden', v_hide, 'on_site', v_public));
  return jsonb_build_object('photo', ph.id, 'hidden', v_hide, 'on_site', v_public, 'changed', true);
end $$;

create function app.photo_move(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare ph vehicle_photos; v_to uuid := nullif(p ->> 'vehicle', '')::uuid; v_max integer := (app.settings()).listing_max_photos;
        v_shot text; v_redo boolean; v_intake uuid; v_cover uuid;
begin
  perform app.assert_admin(p_by);
  select * into ph from vehicle_photos where id = nullif(p ->> 'photo', '')::uuid for update;
  if ph.id is null or ph.replaced_at is not null or ph.status = 'rejected' then raise exception 'That photo is not one of the car''s photos now' using errcode = 'P0002'; end if;
  if ph.r48 or ph.ai_generated then raise exception 'This view was made for its car. Take it off the site instead of moving it' using errcode = '23514'; end if;
  if not exists (select 1 from vehicles v where v.id = v_to) then raise exception 'Choose the car the photo belongs to' using errcode = 'P0002'; end if;
  if v_to = ph.vehicle_id then raise exception 'The photo is on this car already' using errcode = '23514'; end if;
  if exists (select 1 from vehicles v where v.id in (v_to, ph.vehicle_id) and v.is_sample) then raise exception 'A sample car''s photos are not moved' using errcode = '23514'; end if;
  if app.listing_photo_count(v_to) >= v_max then
    raise exception 'This car has % photos, the most a car takes. Remove a photo before you add another.', v_max using errcode = '23514';
  end if;
  if exists (select 1 from listing_jobs j where j.vehicle_photo_id = ph.id and j.status = 'running') then
    raise exception 'This photo is being processed now. Try again in a minute' using errcode = '23514';
  end if;
  update listing_jobs set status = 'cancelled' where vehicle_photo_id = ph.id and status = 'queued' and kind <> 'resize';
  -- a view the other car already has keeps its photo: this one goes with the extra photos
  v_shot := case when app.photo_is_extra(ph.shot_type) or not exists (select 1 from vehicle_photos x where x.vehicle_id = v_to and x.shot_type = ph.shot_type
                                                                         and x.replaced_at is null and x.status <> 'rejected' and not x.r48 and not x.ai_generated) then ph.shot_type
                 when app.photo_is_exterior(ph.shot_type) then 'exterior_more' else 'other' end;
  -- an edited outside photo can carry the first car's model name on its wall: it is made again for this car (as 0660 does);
  -- so is a photo not processed yet, whose job was the first car's
  v_redo := nullif(ph.processed_path, '') is null
            or (ph.processed_path <> ph.original_path and exists (select 1 from listing_shot_types s where s.code = v_shot and s.rebackground));
  v_intake := (select i.id from listing_intakes i where i.vehicle_id = v_to order by i.created_at desc limit 1);
  if v_intake is null and v_redo then v_intake := app.photo_r48_intake(v_to); end if;
  -- the first car's studio cut-out of this photo goes with it
  update vehicle_photos set replaced_at = now(), is_public = false where r48_source = ph.id and replaced_at is null;
  update vehicle_photos x set vehicle_id = v_to, intake_id = v_intake, shot_type = v_shot,
         angle = coalesce((select s.photo_angle from listing_shot_types s where s.code = v_shot), x.angle),
         is_cover = false, sort_order = coalesce((select max(y.sort_order) + 1 from vehicle_photos y where y.vehicle_id = v_to and not y.r48), 0),
         alt_text = null, r45 = null, resort = null, photo_spec_tried = null
   where x.id = ph.id;
  if v_redo then
    update vehicle_photos set background_status = 'pending', is_public = false, plate_status = 'unchecked', plate_boxes = '[]'::jsonb,
           plate_suggestion = null, uncovered_path = null, plate_carry = null, reframed_at = now() where id = ph.id;
    perform app.enqueue_listing_job(v_intake, 'process_photo', ph.id);
  end if;
  -- the first car's cover, when this photo was it
  v_cover := (app.primary_photo(ph.vehicle_id)).id;
  if v_cover is not null then
    update vehicle_photos x set is_cover = (x.id = v_cover) where x.vehicle_id = ph.vehicle_id and x.is_cover is distinct from (x.id = v_cover);
  end if;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (p_by, 'photo_moved', 'vehicle_photos', ph.id::text, jsonb_build_object('vehicle_id', ph.vehicle_id, 'shot_type', ph.shot_type),
          jsonb_build_object('vehicle_id', v_to, 'shot_type', v_shot));
  return jsonb_build_object('photo', ph.id, 'from', ph.vehicle_id, 'vehicle', v_to, 'car', app.vehicle_name(v_to), 'shot', v_shot,
                            'made_again', v_redo, 'hidden', ph.hidden_at is not null);
end $$;
revoke all on function app.photo_hide(uuid, jsonb), app.photo_move(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.photo_hide(uuid, jsonb), app.photo_move(uuid, jsonb) to service_role;

-- the list on the Listing tab says which photos are hidden, and whether this person may hide and move
select pg_temp.patch_fn('app.photo_views(uuid, jsonb)'::regprocedure, $o$'public', ph.is_public)$o$, $n$'public', ph.is_public, 'hidden', ph.hidden_at is not null)$n$);
select pg_temp.patch_fn('app.photo_views(uuid, jsonb)'::regprocedure, $o$return jsonb_build_object($o$, $n$return jsonb_build_object('admin', app.user_is_admin(p_by),
    'cars', case when app.user_is_admin(p_by) then (select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'label', concat_ws(' · ', app.vehicle_name(v.id), v.colour, v.plate)) order by app.vehicle_name(v.id), v.id), '[]'::jsonb)
                                                     from vehicles v where v.retired_at is null and not coalesce(v.is_sample, false) and v.id::text is distinct from p ->> 'vehicle') end,$n$);

-- the door, in place (7050)
select pg_temp.patch_fn('app.door(uuid, text, text, text, jsonb)'::regprocedure, E'AS $function$\nbegin\n', E'AS $function$\nbegin\n' ||
$b$  if p_call in ('ops_do', 'admin_do') and p_name in ('photo_hide', 'photo_move') then
    perform app.door_begin(p_user, p_aal);
    return case p_name when 'photo_hide' then app.photo_hide(p_user, coalesce(p, '{}'::jsonb) - '_va') else app.photo_move(p_user, coalesce(p, '{}'::jsonb) - '_va') end;
  end if;
$b$);

-- ================================================================ 3. the connector
select pg_temp.patch_fn('app.api_action(text)'::regprocedure, 'select case p_tool', $n$select case p_tool
    when 'photo_hide' then '{"call":"admin_do","name":"photo_hide","target":"vehicle_photo"}'::jsonb
    when 'photo_move' then '{"call":"admin_do","name":"photo_move","target":"vehicle_photo"}'::jsonb$n$);
select pg_temp.patch_fn('app.api_target(text, jsonb)'::regprocedure, E'\nbegin\n', $n$
begin
  if p_target = 'vehicle_photo' then
    return (select jsonb_build_object('photo_id', ph.id, 'vehicle_id', ph.vehicle_id, 'car', app.vehicle_name(ph.vehicle_id), 'shot', ph.shot_type,
                     'hidden', ph.hidden_at is not null, 'on_site', ph.is_public, 'cover', ph.is_cover, 'admin_path', '/admin/vehicles/' || ph.vehicle_id || '?tab=listing')
              from vehicle_photos ph where ph.id::text = p ->> 'photo');
  end if;
$n$);
select pg_temp.patch_fn('app.comms_listing_files(jsonb)'::regprocedure, $o$app.comms_file('vehicle-originals',$o$,
  $n$app.comms_file(case when ph.original_path like 'partners/%' then 'vehicle-public' else 'vehicle-originals' end,$n$);
select pg_temp.patch_fn('app.comms_listing_files(jsonb)'::regprocedure, $o$'public', ph.is_public,$o$, $n$'public', ph.is_public, 'hidden', ph.hidden_at is not null,$n$);

-- GUIDES 7749 START (generated by supabase/seed/gen-guides.mjs from docs/guides/content; do not edit by hand)
select app.guide_release_section('admin', 'fleet-and-listings', 'chapter', 'calendar-sync-with-turo-and-other-platforms', 'Vehicles is the fleet. Listings turns a car into a page on carmacars.ca in four steps: photos, covered plates, a review, and live on the site.

## Vehicles

**Cars** > **Vehicles**

1. Filter by status; More filters has who supplies the car, retired cars and the mode. Each row shows the plate, class, owner, mode, status, listing and daily rate.
2. Search by plate, model or owner. **Cars** > **Rates for many cars** changes the rates of many cars at once.
3. Open a car for its tabs: Overview, Rates, Fees and coverage, Calendar, Listing, and Owner, documents, tracker. The Tracker card links to Fleet tracking.

![](/guides/img/admin-08-vehicles-desktop-46461f49.jpg "desktop; size: 1440 900; address: carmacars.ca/admin/vehicles; pins: 1 74.3 31.1, 2 37.5 24.3, 3 48.6 52.4")

## Set a car''s rates and kilometres

Open the car, then the **Rates** tab. Everything on it saves together, in one step.

1. Type the four rates. Only the daily rate is needed: an empty weekend rate is the daily rate, an empty weekly rate is 6 days at the daily rate, and an empty monthly rate is 22 days.
2. Kilometres: keep **Use the defaults** (the kilometres a day in Settings, Kilometre choices, and the extra kilometre rate in Fee defaults for the car''s class), or choose **Custom for this car** and type them.
3. Check the deposit (the class default is filled in), and the delivery and pickup fees: each is one way, an empty pickup fee is the delivery fee, and 0 means not offered.
4. Read What renters pay under the fields: real prices for a weekend, a few weekdays, a week and a month, worked out the way bookings are priced. Press **Save the rates**.

| Rate | What it means |
| --- | --- |
| Daily rate | A price per day, for each day that starts on a Sunday, Monday, Tuesday, Wednesday or Thursday |
| Weekend rate | A price per day, not for the whole weekend: each day that starts on a Friday or Saturday. Friday 10 am to Sunday 10 am is 2 days at this rate; Sunday to Monday is a daily day |
| Weekly rate | The price for 7 days. Rentals of 7 to 29 days cost this for each 7 days, counted by the day. A 1 to 6 day rental never costs more |
| Monthly rate | The price for 30 days. A 7 to 29 day rental never costs more |

5. Lead-time pricing for this car, below the rates: **Program settings** (the tiers there), **Off for this car**, or **Its own tiers** (a table like the one in Program settings). Press **Save**.
6. **Price limits**, beside them: the lowest and highest daily rate the owner accepts. **This car** sets the car''s own; the owner''s line sets them for every car of that owner (a car''s own come first, field by field). Empty is no limit. Press **Save price limits**. Owners set the same limits in their portal.

> Good to know: Price limits hold the rental a day (after lead-time pricing, the non-refundable discount, a discount, a promo code or a price typed by hand; never fees, add-ons or tax) between the minimum and the maximum: one line, "Minimum daily rate for this car" or "Maximum daily rate for this car", brings it back. Never on an Owner Booking or a booking billed to an insurer. To price one request outside them, open its review screen, **More options**, tick **Allow a price outside the car''s price limits (Admin only)** and say why: it is kept on the booking and in the audit log. Untick it and the limits apply again.

> Tip: A problem shows on its own field, in words, as you type. When similar cars have rates, a line suggests them with Use these; it is only a hint. The same fields are on **Add a car**, so a car can be added with its rates in one pass.

## Fleet tracking

**Cars** > **Vehicles**, the **Fleet tracking** tab. Fleet staff have the same map as **Fleet map** in their menu; customer service, Sales and Finance open it from **Find a car** (**Car map**) and field staff under **Map**, read only: every staff member sees where the cars are, and only Admins and fleet staff mark alerts as seen. Every car on the same map as the Live map, with who has it. A car''s page and a booking''s page show **Where the car is** (or **No tracker yet**). Each owner sees the location and trips of their own cars in the owner portal, never the renter or the booking.

The page has five tabs: **Cars**, **Alerts**, **Trips**, **Events** and **Setup** (Admins only).

1. **Cars**: three numbers (on rent, moving, open alerts), the map, and the list. The map shows each car as its photo in a ring: green moving (the arrow is its heading), yellow engine on, blue parked, orange not reporting. The list shows each car''s name and state, with **Late** in red or a low tracker battery.
2. Press a car on the map or in the list for its card: the booking, the renter, when it is due back, last report, odometer, fuel, tracker battery, whether the tracker has the car''s power, and the trip under way.
3. **Alerts**: speeding, left Ontario, left your zone, still driving after the return time, low tracker battery, unplugged and not reporting. Each also comes to the bell and, with phone alerts on, under Urgent alerts. Press **Show** to see the car on the map, **Seen** when it is handled, or **Mark all as seen**. Seen alerts are folded under **Seen**.
4. **Trips**: each booking''s kilometres and top speed (red at the speeding level). Press the last trip to draw its route on the Cars map.

## Pair a tracker with a car

1. On the **Setup** tab, a new tracker that reports shows under **Trackers**, "Reporting, not on a car yet". Press **Pair**, choose the car and the install date.
2. Or press **Pair a tracker** and type its device ID (the IMEI or serial number on the tracker).
3. The install date starts the Tracker Fee on the owner''s invoice when the car has none yet. A replacement tracker keeps the car''s first date; the old tracker is taken off by itself.
4. **Remove** takes a tracker off a car (tick "faulty" for a broken one). The Tracker Fee is not changed.

## Tracking settings

On the **Setup** tab, open **Tracking settings**: the speeding level (140 km/h), the minutes of grace after the return time (15), the low battery level (20%), the hours before "not reporting" (6), the Ontario alert, and one optional zone (a name, its centre and a radius in km). History keeps a moving car''s position once a minute for 90 days, trips and alerts for 365 days (at most 365: the privacy policy keeps tracker data 12 months).

1. Demo mode (off): simulated cars drive the GTA''s highways here and on the Live map, for a demonstration. Nothing is saved. Turn it off before the trackers go live.
2. **Make the ingest key** (at the bottom of Tracking settings): the relay or tracker service signs every batch of positions with it. It is shown once; making a new one stops the old one at once.

> Tip: The Live map shows the same cars with its Fleet layer (tick Fleet).

## Tracker events, evidence and pound flags (release 48)

The **Events** tab of **Fleet tracking** (pound flags show there too when a car is at a pound). It is off until the trackers are installed: an Admin turns on **Tracker events** under **Setup** > **Tracker event settings and charges**.

On, each event makes one alert per car, kind and 30 minutes (never a flood), an evidence record, and a notice to the renter and to the car''s owner:

- **Speeding over 180, 220 or 300 km/h**: one record per event, at the highest limit reached, with that limit''s speeding charge of Settings > Program ($500, $1,000 and $2,500 plus HST by default). One event is one charge: 226 km/h is $1,000, not $500 plus $1,000. The renter is told what the Tracker recorded, the charge and the clause (rental agreement 10.5).
- **Over the speeding alert level** (140 km/h) and **harsh driving**: a friendly heads-up to the renter, no charge.
- **Left Ontario**, **driving after the return time**, a tracker unplugged or tampered with: a notice with the clause. No set charge.
- **Left Canada**: urgent, once per crossing. Admins and on-duty Fleet get an alert, an email and a text at once (always on), Fleet gets an urgent To do, and the renter is told that leaving Canada needs written approval (rental agreement 10.1). Leaving Ontario for another province or a state reaches the same people the same way.
- **Driving at night** (off unless you turn it on): staff and the owner only. The agreement sets no curfew.
- **At a pound**: see Pound flags below.

The **Tracker events** table shows each record: when, the car and booking, the speed and the map point, where it came from, how many readings it keeps, its seal (a SHA-256), the charge and the clause, and who was told.

1. To bill a speeding record, press **Charge** on its row (an Admin or Finance). The charge is added to the booking with the evidence record attached, and it is taken from the deposit first.
2. The record goes into the dispute pack by itself, with the notice the renter got.

**Pound flags**: a car whose tracker parks inside a pound lot''s radius for 20 minutes is flagged. Fleet gets an urgent To do and alert, Fleet and Admins an email, and the renter is told to call.

1. Call the lot (its phone and hours are on the flag), then the renter. Keep the receipts.
2. Press **Record the path**: the non-return charge ($1,000) or the theft recovery charge ($1,500) with the tow, impound and storage costs, **Recovered, nothing to charge**, or **Not a pound**. Write what happened.
3. A charge still waits for its other evidence (the final late notice, the receipt) like every fee.

**Pound lots**: the known Ontario lots, with name, address, phone and hours. It starts with the lots the Toronto and Peel police publish.

1. Press **Find the pins from the addresses** once; a lot with no pin cannot flag a car.
2. **Edit** a lot to add its hours, fix its details or type its pin, and tick **I checked these details with the lot**.
3. **Add a lot** for any other pound you know of.

> Note: The renter''s notice about a charge is always sent. The renter can mute the heads-up, and the owner can mute their alerts, in their own notification settings.

## The listing pipeline

Open **Cars** > **Listings**. A draft waiting for review shows Needs review.

1. Each row shows the car, plate, state, photos and the work done on it so far.
2. Press **Start a listing** to begin one for a car that has none.
3. Open a car to review it.

![](/guides/img/admin-09-listings-desktop-970819b6.jpg "desktop; size: 1440 560; address: carmacars.ca/admin/listings; pins: 1 53.5 37.0, 2 87.2 21.1, 3 32.6 37.0")

## Review a listing

1. Steps to go live shows four numbered steps: **1 Photos** (how many of the required photos are in, 14 for most cars, 13 for a two-seater with no rear seats), **2 Cover plates**, **3 Review** and **4 Live on the site**. Each says what it needs and has one button to where it is done; the step to do now is in red. A step that stopped (a photo edit or the copy) shows under them with **Retry**.
2. Similar cars on file lists possible duplicates. Press **Not a duplicate** or **Same car**. An open flag does not keep the car off the site; only Same car does.
3. The copy is written by itself from the car''s facts and published when it passes the checks: nothing to type. To change a line, press Change; that field is then locked and kept by every new version.
4. Under Photos, each public photo shows its plate state: Plate not checked, Plate covered or No plate visible.

![](/guides/img/admin-10-listing-review-desktop-352745fd.jpg "desktop; size: 1440 1100; address: carmacars.ca/admin/listings/704abf3d-8905-443d-a157-d52769cf7449; pins: 1 20.6 16.6, 2 86.1 47.5, 3 19.9 106.8, 4 74.9 106.8")

## Say what each photo shows

**Cars** > **Vehicles**, a car, then the **Listing** tab.

**What each photo shows** lists the car''s own photos in the site''s order. Choose the view each one shows. The side and front views come first, so an inside photo never leads the page. A view has one photo: the photo that had it moves down.

## Cover the licence plate

The plates are checked by themselves. Every photo is looked at by the vision model within the day''s free AI share: a plate it finds is blurred so no character can be read (the photo shows Covered automatically, with how sure it was), a photo with no plate is marked No plate visible (No plate seen automatically), and a photo it is not sure of stays Plate not checked for you. While photos wait, the Photos card says how many. A wrong decision: press **Undo** on the photo (the photo as it was comes back, Plate not checked), or **Not a plate: no plate visible** on a cover put where there is no plate.

To cover a plate yourself, press **Cover the plate** on the photo. The editor opens right under it.

1. Check the box over the plate, or press **Suggest the plate**.
2. Drag over a plate to draw a box. Drag a box to move it, or its corner to resize it.
3. The plate is blurred so no character can be read, only over the plate itself, with rounded corners and a soft edge. Nothing is drawn on a plate. A car with no front plate gets no box there. The studio photos Gemini makes have no plate at all: it is taken off cleanly, and a bumper without a plate is left as it is.
4. Press **Save the covered photo**. **Clear the boxes** starts over.
5. No plate in the shot? Press **No plate visible on this photo**.

![](/guides/img/admin-11-plate-editor-desktop-4219ad93.jpg "desktop; size: 690 703; address: carmacars.ca/admin/listings/704abf3d-8905-443d-a157-d52769cf7449; pins: 1 42.5 83.8, 2 49.6 29.9, 3 4.3 77.4, 4 15.5 83.8, 5 18.1 91.2")

> Tip: The covered photo replaces the public one; the original is kept privately. Keyboard: N adds a box, the arrows move it, Shift and the arrows resize it, Delete removes it.

## Publish

1. A real car that is not on the site is a line on To do: press **Set rates and publish**. The daily rate is filled in (the car''s own, or the suggested rate from similar cars or the class); change it if you like and press **Publish now**.
2. On the car itself, the Listing tab has **Publish now**; each open item of its checklist has a button to where it is done.
3. From a listing review: press **Approve and publish**, **Approve, publish later**, or **Send back** with what to fix.

> Watch out: The plate check never holds a car back: a real photo whose plate is not checked stays private (the other photos, or the sample photos, show instead) and goes public by itself once its plate is covered or marked not visible. Listings already live show "Plate not checked" on such photos.

## Photos filed under the wrong shot, and interior windows

1. On the Photos card, each shot lists its photos. A photo filed under the wrong shot: press **Remove** under it, then **Remove it**. The shot is free again: take or pick the right photo. The removed photo is kept privately and the removal is in the history. A live listing''s photos change in the review instead (Reject).
2. Dashboard and seat photos: what shows through the windows is replaced by the studio background when the cut is clean (a quality check: some but not most of the frame seen through, high in the frame, a few clean regions, sharp edges). Otherwise the windows are blurred, and the photo is marked windows blurred. Nothing to do.
3. A car with 2 seats or fewer needs no Rear seats photo.

## A listing without photos yet: sample photos

A car can be listed before its photos are taken. Until then the site shows a sample photo.

1. Submit the listing without photos. The listing copy is still written for you from the car''s details.
2. The car page and the car''s card show a sample photo, captioned "Sample photo", so renters know it is not this car. Staff see "Using sample photos" on the car and in Listings.
3. Publishing does not wait for a plate check: a sample photo has no plate.
4. Add the real photos when they are taken. Once real photos are approved they replace the sample at once; nothing else to do.

## Sample photos

**Settings** > **Sample photos**. The pictures a car shows until its real photos are in.

1. Every body type has a built-in picture (sedan, SUV, truck, van, coupe, hatchback, electric car).
2. Add your own: choose the Body type, and a Make and Model if the photo is of that exact model, pick the Photo, and press **Add the photo**.
3. The most specific photo wins: make and model, then make and body type, then body type. **Turn off** or **Delete** a photo you no longer want.
4. Cars using sample photos lists the cars still waiting for real photos. Each real car showing sample photos is also a line on To do, with **Add photos**.

![](/guides/img/admin-36-sample-photos-desktop-55c64070.jpg "desktop; size: 1440 812; address: carmacars.ca/admin/settings/sample-photos; pins: 4 26.8 28.9")

## Publish now, and new cars published by themselves

Nothing between a new car and the site has to be finished first: the car goes on the site, and what is still open shows on its checklist.

1. **Settings** > **Program**, **Publish new cars automatically** (on by default): a new real car goes on the site by itself as soon as it has its year, make and model and its rates, when it is added with rates, when its rates are saved, when it is added for an owner, or when an owner''s application is approved.
2. Otherwise open the car: its Listing tab says why it is not on the site and has **Publish now**. A car with no rates yet is published with the suggested rates (similar cars, else the class defaults in Program settings); change them later on the Rates tab.
3. Every real car has its listing from the moment it is added, as a draft. It shows in Listings and in Not on the site yet until it is published.
4. An owner''s own application waits for your decision before its car is published by itself; Publish now still works.
5. A car taken off the site by staff, or scheduled for a later date, is never published by itself: press **Publish now**.

## The checklist: what is still open on a listed car

Open items never stop publishing. They show as warnings on the car''s Listing tab and after Publish now.

| Item | What it means |
| --- | --- |
| Paperwork | Ownership permit, registry forms, agreements signed, Forms C and D, upfront payment, registry visit, tracker, safety certificate |
| Insurance | Not on the fleet insurance policy yet: the car can be booked, but not handed over |
| Details | Colour, body, seats, gearbox: the car page leaves out what is missing |
| Photos | No real photos: sample photos stand in. A photo whose plate is not checked stays private until it is |
| No VIN yet | A car added by its plate alone: add the VIN when you have it |
| Possible duplicate | An open flag in Similar cars. Only Same car keeps the car off the site |
| Owner terms | The management fee (Revenue Share) and fees not set: a request uses the owner''s terms or the standard grid |

## The fleet policy rule at handover

A program owner''s car is listed and can be requested, offered and paid for while its paperwork is open. It is never handed over until the insurer confirms in writing that it is on the fleet insurance policy.

- Staff see a warning on a request and an offer for a car not on the policy yet.
- The handover refuses the car until the insurer''s confirmation is recorded (Owners and onboarding). The field app says so on the job.
- Only real states keep a car off the site: retired, left the program, out of service, Turo only, bookings turned off, a self-managed owner in arrears, or a paused listing.

## Cars on sample photos

**Cars**, **Listings** ends with **Cars on sample photos**: each real car whose page still shows sample photos, with its newest handover photos (the check-in and check-out photos field staff take).

1. Where a handover photographed the car, press **Use the handover photos**. They go into the car''s listing as if taken on the capture screen.
2. When every required shot is there, the listing is submitted: Gemini makes each photo from the original, then the listing waits for your review like any other.
3. A car with no handover photos yet gets them at its next handover, or press **Start a listing** and take them.

> Good to know: The listing photos use no Cloudflare image processing: Gemini makes every photo and the site makes the sizes.

## A car''s registration and documents

Open the car, then **Owner & documents**. The **Registration** card:

1. Correct the **VIN** (it is checked: 17 characters, the check digit, not on another car; decoded again for the body style and trim), the **Year** and the **Body style**.
2. Type the **Ontario permit number** and the date the **Plate sticker expires**. Fleet gets a task 30 days and 7 days before; save the new date after the renewal and the task closes.
3. Under **Documents**, choose the kind (**Ownership permit**, Safety Standards Certificate, owner''s insurance, other), pick the photo or PDF and press **Upload**. The ownership permit clears that item of the owner''s checklist.
4. For the **Safety Standards Certificate**, also type its number, the date it was issued and the date it expires. Fleet gets a task 30 days and 7 days before it expires; upload the new certificate with its dates and the task closes. It is a document on the car, not a service record, and nothing is billed to the owner.
5. **Add a car** requires the ownership permit (the registration) under **Documents**; the Safety Standards Certificate is optional. The permit is emailed to the insurer from the Blind Spot address and fills in a missing plate or VIN. Cars without one are listed on **Ownership documents** (the Fleet To do opens it): choose all the permits at once and each is filed on its car. Set the insurer''s email for new cars on **Incident cards**, in the policy form.

## A car added under the wrong owner

Open the car, Overview, **Who supplies the car**, **Move to another owner**. Choose the owner, or **CarmaCars (owner not known yet)**: the car becomes a company car, with no owner schedule or terms.

- The car''s unsigned owner application and vehicle schedule are withdrawn (kept in the history), and its draft owner invoices are deleted. Nobody is notified.
- It is refused once anything for the car is signed, issued, paid or on a statement.

### The VIN from the car, not typed

Every VIN field (Add a car, Add a car for an owner, the car''s **Registration**, **Start a listing**) has **Scan the barcode** and **Photo of the VIN**. Scan the barcode in the driver''s door frame or at the bottom of the windshield: the phone''s camera reads it by itself. Or take a photo of the VIN plate or sticker: the barcode in it is read first, else the photo is read for the printed VIN. The VIN is checked (17 characters, the check digit; I, O and Q become 1 and 0) and decoded as when you type it. Check it against the car before saving.

### Photos in any order

**Add photos** on the listing takes any number of photos at once from the camera roll. Each is sorted to its shot by itself (front three-quarter, sides, rear, dashboard, seats and the rest); a shot that already has its photo sends the new one to the extra photos, so nothing is replaced by accident. The shots are a guide, not a rule: a listing is complete with 10 photos that can go on the site and one outside photo for the cover. Outside photos get the studio background: the car is cropped to its edges and placed big in the frame with its wheels on the floor and a soft shadow under the tyres, and any corner watermark or caption beside the car is left out. Inside and detail photos are kept as taken; when one has a watermark, a logo or caption text on it, the edge with the mark is cut off by itself, and a photo whose mark cannot be cut off (one in the middle) stays off the site until you replace it. **Cover the plate** opens on every outside photo with the plate box suggested; check it and save.

Outside photos made before the newest framing (the car small in the frame, or without the model''s name behind it) are made again with **Frame the outside photos again** above the photos of the listing, then **Yes, frame again**. The cover and the main outside views get the model''s name lettered behind the car, as on the sample photos (for example CLA, C CLASS, AMG GT). The photos leave the site until their plates are checked again: the plate box is suggested on the new photos; check each and cover it. On a published listing each goes back on the site once its plate is checked.

## Showroom photos

Outside photos go in the CarmaCars showroom by themselves. When a real photographed room is stored (dealership or studio photos licensed for commercial use, fetched once from Wikimedia Commons with their author and licence kept), the car stands in it: about 70% of the width, its wheels on the room''s floor, a soft shadow and a faint reflection under it, its light matched to the room, and no sign or lettering on the real wall. Program settings > Listings has the switch (Photographed showroom rooms, on), the car''s width and the cut-out quality floor: a cut-out that is not clean enough (pieces, a blurry or ragged edge) is never placed in a room, the real photo is used instead (its plate covered as usual) and the photo says so. Without a stored room it is the drawn dark showroom: a simple dark dealership with linear lights in the ceiling, a slatted wood wall between two light strips with a big lit CarmaCars sign, and a polished dark floor with the car''s reflection and a shadow under each tyre. Every angle of a car is in the same room, and the cover has the model''s name in metal letters on the wall under the sign. The image model may relight the car or turn it slightly; a photo that shows another car, model or colour is not used. **Settings** > **Program settings** > **Listings** has the switch (Showroom photos, on), the image model that makes the photos look photographed, and its daily limit. Past the limit, or when the image model is not available, the site makes the showroom itself for free, and the photo says why under it.

- A car whose photos were made on the black studio: press **Apply showroom to this car** above its photos, then **Yes, apply**.
- Every car at once: **Listings** > **Showroom photos** > **Apply showroom to every car**, then **Yes, every car**.
- Under a photo in the showroom: **Redo** makes it again, **Back to the original** puts back the version before the showroom.

A car that stays where it was keeps its plate check. When the image model made the photo, check the plate again: the photo is off the site until you do. Photos made in the first showroom are made again in the new one with **Apply showroom to this car** or **Apply showroom to every car**.

## Failed photos

The site makes the photo sizes itself: the image service is asked only to cut the car out (**Settings** > **Program settings** > **Listings**: the switch to let the image service make every photo step is off). When the image service is busy or over its allowance, the photo still goes on the site from the original and is made again later. A listing marked Failed has **Retry failed photos** in its note; **Retry failed photos** at the top does every listing. They are made again a few at a time, and the listing leaves Failed when they are done.

## The primary photo is always the front exterior (release 43)

The first photo of every car on the site, in the cards, the feeds and the Marketplace kit is its exterior at the standard angle (front three-quarter, in the dark showroom). An inside photo is never ahead of an outside one, and the cover mark follows by itself whenever photos are added, made again or reordered.

- **Primary photo is not exterior** is a flag and a filter in **Cars** > **Vehicles**: it marks a car whose first photo is an inside one because its best outside photo is not on the site yet, or it has none. Add or approve an outside photo and the flag clears by itself.
- **Make the photos in the Gemini studio** on the car page makes every photo of the car again from its original with Gemini, and generates its missing angles. A photo Gemini cannot make well stays off the site, flagged. It needs the image model switched on in Program settings, Listings.
- The same press checks the car''s **Other detail** photos again: an outside view filed there is moved to the outside photos (the front three-quarter becomes the first photo) and made in the showroom. This is what clears the flag on a car that showed nothing to redo.
- Every outside photo has the same room behind it: Gemini replaces the whole background from the original photo.
- Every plate is blurred; nothing is drawn on it and there is no text anywhere else. Inside photos stay sharp from front to back.
- **Redo every car with Gemini** (Listings, Showroom photos; Admin and Fleet) is the same as **Redo every car** on the Photo standard card.

## The photo standard: every photo made by Gemini (release 45)

Every listing photo is made by Gemini from the original photo, never from a cut-out. Outside photos get their whole background replaced by the CarmaCars showroom, with nothing of the place they were taken in left. Inside photos are cleaned up (no clutter) and sharp from front to back. Every plate is blurred so no character can be read; no plate is drawn and there is no text anywhere else on the photo.

- **The check.** A second Gemini look compares each new photo with the original and refuses it when the old background shows, the car is warped, another colour or model, has parts added or missing, a plate can be read, or there is text anywhere. The site also checks the edges are the dark showroom. A refused photo is made again, twice; then it stays off the site and is counted as flagged.
- **Missing angles.** Every car shows the standard set: front three-quarter, front, side profile, rear three-quarter, rear, dashboard, front seats, rear seats and trunk. An angle the car has no photo of is generated by Gemini from the car''s own photos, in the same showroom, and marked **AI generated** on the listing (staff only). A real photo of that angle replaces it by itself.
- **The order.** The front three-quarter is always first, then the other outside photos, then the inside ones. A car whose first photo would be an inside one shows no photos and cannot be published until it has an outside one; its front three-quarter is generated first.
- **By itself.** Every 5 minutes the job brings the next cars to the standard, newest listed cars first, until every car is done (about a day for the whole fleet). A photo already at the standard is never made again unless you ask. **Program settings** > **Listings**: the daily Gemini limit (2000 calls), the calls kept for new uploads (50) and the switch.
- **Listings** > **Photo standard** (Admin and Fleet) shows each car: photos at the standard out of all, AI angles, flagged photos and the last run. **Redo this car now** makes all of its photos again at once; **Redo every car** makes every photo of every car again. **Make the photos in the Gemini studio** on a car page does the same as Redo this car now.

## The first photo: plain, with a model, or a flyer

On a listing, under **First photo**, choose what shows first on the site and in the Marketplace kit. Switch any time; the other photos stay as they are.

- **Plain car**: the cover photo as it is (the default).
- **With a model**: a car-show photo made by the image model, with a fully clothed adult model beside the car. It needs the image model; until it is made (or when the image model is not there) the plain cover shows, and the listing says why.
- **Flyer**: the cover photo with a band like a printed flyer: the car, the price a day from its live rates, the call to action, a badge and the logo. When the price, the words or the cover photo change, it is made again by itself within 10 minutes; the plain cover shows meanwhile.

**Make it again** makes the chosen one again. The words of the flyer and the description of the model are in **Settings** > **Program settings** > **Listings** (First photo "flyer" and First photo "with a model"); {car}, {price}, {weekly} and {monthly} are filled for each car.

## Marketing photos in other scenes

For Marketplace and social posts, a car''s outside photos can be made again in other scenes. The website keeps its own photos in the dark showroom: a marketing set never replaces them.

1. On a listing, under **Marketing photos**, choose a scene, or **Mix: a different scene on each photo**, and press **Make the marketing set**.
2. The copies show as they are made. The dark showroom and the plain white studio are made by the site when the image model is not there; the photographic scenes (a bright showroom, a city street at night, the Toronto waterfront, a parking garage, Highway, a scenic road, Brick building) need the image model, and say so on the copy when it is not there.
3. **Download (ZIP)** takes the set; the Marketplace kit''s **With scenes (ZIP)** takes the same set.

**Settings** > **Program settings** > **Marketing scenes** lists the scenes. A scene made in a real place has a photo of that place: Brick building picks its photo by itself: the widest outside photo, as taken, of the shareholders'' own cars. To use another, press **Change the reference photo** and pick one (the shareholders'' cars'' photos come first), or upload one. The scenes'' names and words are in the **Marketing scenes** setting.

## Extra photos

A photo that fits no shot is an extra photo. Under the shots, **Extra outside photos** (put on the studio background) and **Extra inside and detail photos** (touched up) each take any number at once. They count toward the 10 photos, get the same plate check, and come after the standard shots on the car''s page.

1. In the review, **Extra photos, in their order on the car page** lists them.
2. Drag a photo by its handle (⋮⋮), or press **Earlier** or **Later**.
3. Press **Save the order**.

## Fix a cut-out

When the background removal cuts badly (a mirror or a wheel missing, background left beside the car), press **Edit the cut-out** under the outside photo.

1. **Cut-out** shows the car over the photo as taken, shown faintly. Choose **Erase** and brush over what should go, or **Restore** and brush over what the cut-out took off. Set **Brush size** and **Zoom**; when zoomed, **Move the view** pans. **Undo** takes back the last stroke.
2. **On the studio** shows the car on the studio background. Drag the car to move it and use **Size** to make it larger or smaller. **Centre and full size** puts it back.
3. Press **Save as a new version**. The photo is made again in about a minute; the version before and the photo as taken are kept. **Reset to the automatic cut-out** starts again from the automatic one.

> Good to know: If the car did not move, the plate check carries over: a photo marked no plate visible stays so, and a covered plate is covered again on the new photo when the review is open. If the car moved, check the plate again. A photo made before cut-outs were kept shows **Make the cut-out** first; the editor opens by itself when it is ready.

Every photo also gets a light touch-up by itself (exposure, levels, a little contrast and colour, mild sharpening), never enough to change the paint colour or hide a scratch. Turn it off for one photo with **Use original colours** under it (the photo is made again; approve it again), or for every photo in Admin > Settings > **Program settings** (Listings) with **Auto-enhance listing photos**. The photo as uploaded is always kept.
## Import photos from a Google Drive link

The owner often hands over a car''s photos as a public Google Drive folder, or one big folder with a folder per make and then per car. You do not download them: paste the link.

**One car.** On the car''s listing, under the capture, **Import photos from a Google Drive link**. Paste the folder link (shared with Anyone with the link) and press **Import the photos**. Every photo in the folder, and in the folders inside it, is added to this car as if you had pressed Add photos: each is sorted to its shot (else filed as an extra photo, in file-name order), put on the studio background and checked for its plate. The box under the link, **Submit the listing for processing when its photos are in**, is on by default.

**Many cars.** **Cars** > **Import photos from Drive** (a button on Vehicles). Paste the top folder''s link and press **Read the folder**. The page walks every folder and proposes a car for each folder that holds photos, from the year, make, model, colour and plate in the folder names (the make folder above counts; 01 Motors partner cars come first). Check the table: tick or untick **Import**, change the car in the list (the likely cars come first), leave out a folder with **Do not import this folder**. A line marked **Check this one** matched two alike cars. Then press **Import N photos from M folders**.

1. The page follows the import by itself. You can leave it and come back: it runs in the background.
2. The end shows the summary: imported, skipped and failed, and why for each (a file over 15 MB, a file that is not a photo, the same photo already on the car, a folder not shared).
3. **Try the failed photos again** takes only the ones that failed. Pressing Import on the same link again never adds a photo twice: a Drive file already on the car is skipped, and so is the same picture under another name. A photo you took off the car can be imported again.

> Good to know: JPG, PNG, HEIC and WebP only (HEIC and WebP are made JPEG first). At most 15 MB a photo, 600 photos, 400 folders and 4 GB in one import. Drive is asked politely, one photo at a time; a big import takes a while.

> Good to know: Without a key, Drive shows only the first 50 files of a folder on its public page; a folder with more is read in full when Drive allows it. In **Settings**, the **Photo import from Google Drive** box takes a Google API key with the Drive API on (after it is saved only its last 4 characters are shown, and it is never written to the change log): with it, folders of any size are read and photos download without Drive''s warning pages.

## Test bookings and deleting a car

1. On a booking made only to try the site, press **Mark as a test booking** (Admins only; the reason is optional). **Make it a real booking again** undoes it.
2. A car whose bookings are all test bookings can be deleted: the test bookings and their test payments go with it, and a copy is kept in the archive of deleted requests.
3. A car with a real booking cannot be deleted.

## Pickup from owner and return to owner (release 28)

On a car''s page, **Pickup from owner and return to owner** records the car''s condition when CarmaCars picks it up from its owner or gives it back: the date and time, km, fuel, many photos at once with the suggested angles, and notes. **Add photos** adds more to a record later. The owner sees these records read only on the car''s page in their portal. They are the baseline condition for any dispute.

## Parts for a car in a claim

Every claim, our own or an insurer''s, has a parts list. **Our claims** > **Parts to find** lists every open claim, the ones with parts still to find first. An incident with an insurance claim shows the same list. Finance and Fleet use it too.

1. Open **Our claims** and the claim, then **Add parts**: write one part on each line.
2. Each part shows searches for that car: Google, eBay, RockAuto, Amazon, used parts yards near Toronto and Alibaba. **Edit** a part to add its part number (searches get exact) or how many you need.
3. **Message to a supplier** holds one message with the car, its VIN and every part still to find. Copy it and send it yourself.
4. Press **Add a quote** for each price you find: the price for one in Canadian dollars, shipping for all of them, the days to arrive and the link. The cheapest total comes first. Press **Choose** on the one to buy.
5. Buy the part, then press **Mark ordered** (Admins only). It does not order or pay for anything. When the part arrives, press **Mark received**. **Look again** puts a part back to To find.

## Incident cards (release 34)
**Cars** > **Vehicles** > **Incident cards** prints the card for each car: what to do in an accident or a breakdown, the support number from Settings, a roadside number when there is one, a QR code to report it in the app, and the fleet insurance slip. Open a car and press **Incident card** to print only that car; on the list, **Print all cars** prints them all, two cards to a Letter page with crop marks, ready to laminate. Under Fleet insurance policy press **Add the policy** (the insurer, the policy number, the dates, the named insured, the roadside number on the slip) and choose the uploaded slip if you have one: it is printed as it is, otherwise the fields are. The card never shows a premium. Fleet staff print the same cards from their portal.

## Field jobs, shifts and who gets a job

**Cars**, then **Field jobs**, is the board Fleet uses, with every action Fleet has. Shifts are paused (release 50): none is published by itself (Program settings, Shifts published by themselves, off), the open shifts nobody claimed were cancelled, and the claimed ones stay with their jobs. **Publish shifts** still adds one by hand. A job goes on a shift somebody works first (a person on it who has passed the academy basics), else on an open shift; a job on a shift nobody works moves within the hour once a worked shift is near. A job with no shift near that starts within two days goes straight to the least busy field person who may work and whose availability covers that day and time, without a shift, and they get the job notice (with nobody available it stays unassigned); a renter''s job 2 hours out that nobody acknowledged alerts the person on it and every Admin every 30 minutes; a later one stays unassigned, and those with nobody to work them give Fleet one To do, **field job(s) have no shift anybody works**. Every job still goes on a shift and to its person (Who gets an automatic job: the least busy): a shift of its own day first; on a day without one, a pickup goes on the shift before it and a return on the shift after it; work not done when a shift ends moves to the next shift every hour. Switched back on, shifts are published by themselves from the shift template (one shift of 10:00 to 17:00 every second day by default, 14 days ahead, only forward from the latest shift), with a shift of its own for any handover or return no shift covers, and a shift you cancel is not published again. Field staff take them. **Missing check-in and check-out**, on the same page, lists every past rental without its photos and readings, with **Give to field staff**. Jobs go on shifts, not on people: each job is put on the shift covering its time (or that day''s), whoever holds the shift does it (several people share the jobs, least busy first), a shift nobody holds keeps its jobs for whoever claims it, and work lands only on days with shifts (work due on a day without shifts moves to the day before, or to the next day with shifts when it comes in on the day; the booking''s own times never change). A booking whose handover or return falls on a day with no shifts shows a warning on the board and on the booking. **To a shift** moves a job to another shift. You can give a job to a field person on a shift that day or to an Admin, take it off with **Unassign** (tick **Tell them** to let them know), and an Admin who holds a job opens it on the field portal. A person who has not passed the academy cannot be given a job or take a shift. A shift with jobs and nobody on it within 24 hours alerts Fleet and the Admins once.


### Shifts in your Google Calendar (release 50)

In Settings > **My profile** (and at the bottom of **Field jobs**), **Add shifts, townhalls, interviews and Admin calls to my calendar** gives you a private calendar link with every field shift, 14 days back to 60 days ahead: the day, the start and end (Toronto time), who claimed it or Open, the tasks on it and a link back to it. It also has the weekly townhall and the weekly Admin call (the next 8 of each) and every booked interview call with its time, the applicant''s first name, the role and the call link. Each booked interview call also comes to every Admin once as a calendar invite by email, and again only if its time changes.

1. Press **Add to my calendar**.
2. Press **Google Calendar**, then **Add** in Google. Or **Apple Calendar** or **Outlook**, or **Copy link** and add it in another calendar app by URL.
3. Google and Outlook refresh a subscribed calendar on its own schedule, every few hours, so a change can take that long to show.
4. Keep the link to yourself. **Regenerate link** makes a new one and stops the old one; **Turn off** stops it.

## Every view generated from the car''s photos (release 47)

Every car shows nine generated views in the order of the sample photos: front three-quarter (always first, the cover), side profile, rear three-quarter, front, rear, dashboard, front seats, rear seats and trunk. Gemini makes each car from references; the site puts it on the same dealership background, so every car stands in the same room.

- **What Gemini is sent.** The car''s listing photos (its exact colour, trim and wheels); when it has none of that side (outside or inside), its newest check-in and check-out photos instead (only as references: they are never shown on the site). Then the sample view of that angle (for the camera position only) and the stock photo of the model. Gemini makes the car alone on a flat key colour; it never draws the room. Plates taken off, no text, no logos added.
- **The check.** A second Gemini look compares the result with the real photos (same car, colour, wheels and trim, nothing warped, not a render) and with the angle. A refused view is made again, twice, told what was wrong; still refused, it is flagged (release 50: only views that passed are on the site).
- **The real photos.** They stay in the car''s record and on the Admin car page, marked as they were; the site shows the generated view of an angle in place of the real one only once it has passed. Generated views are marked **AI generated** for staff only.
- **By itself.** Every 5 minutes the job takes the front three-quarter of every car first (newest listed first), then the other angles, within the daily Gemini limit (about a day for the whole fleet). **Program settings** > **Listings**: the switch for the generated views.
- **Listings** > **Photo standard** shows each car''s **Generated set** (views made out of nine, being made, flagged, and "from check-in photos" when those were used). **Redo this car now** and **Redo every car** make the generated views again too; the views on the site stay until the new ones pass.
- **Showroom background plates** (**Program settings**, Admin): the room for front, side and rear views. Gemini made them once and a second look confirmed each looks like a real photo. Upload a real photo of a showroom (empty floor in the middle, no people, cars, signs or logos) to replace one or all three; **Make a new one** has Gemini make it again.

## The studio set: every car photographed the same way (release 48)

Every car gets the same nine views, as if all were photographed in one studio on one day: the same angle, camera height, lens and framing for each view, the car facing the same way as the sample covers (the front three-quarter and the side with the nose to the left), plates taken off cleanly, the car itself unchanged.

- The scene: every car stands in the same scene so the covers line up as you scroll: the dark dealership with the CarmaCars sign on the wall by default, with the model''s name on the wall behind the car on the first photo. **Program settings** > **Listings**: the scene for every car. On a car, **Studio photos** > **Scene** picks another for that car only (highway, brick building and the other marketing scenes).
- No photo of an angle? Gemini makes it from the car''s other photos. A car with no photo at all gets its outside views from the stock photo of its model, in its own colour.
- One set everywhere: once a car''s front three-quarter is made, the site shows only its made views, in the standard order, the front three-quarter first: the same photo on the home page, the search cards, the car page, the partner feeds and in the sitemap. The real photos stay in the car''s record.
- The check: Gemini checks each view against the car''s own photos: the same car (model, colour, wheels), the right angle, the nose the right way, the old background gone (the site also measures it), no readable plate. Smaller doubts (framing, a part the photos do not show) stop only the first two tries.
- On a car, **Studio photos** shows each view beside the car''s own photos of that angle, marked **AI**. **Make again** makes one view again; **Take off the site** and **Put on the site**.
- **Listings** > **Photo standard** shows the fleet''s progress: views made out of all, cars with their studio cover, and about how many days are left at Gemini''s daily limit.
- Marketing set: **Make the marketing set** uses the studio views (the same angle and cover as the site) in the scene you choose, plus up to three lifestyle shots: an adult model with the car, styled like a luxury car advert, always fully dressed and tasteful. Each is marked **AI**; tick **In the ZIP** for the photos you want in a post. A lifestyle shot Gemini declines is skipped.
- Background plates (**Program settings**, Admin): one set per scene. Choose the scene, then upload a real photo of the place to replace one or all three.

## Studio renders first (release 48)

- Every car gets the full studio set made from its own photos: same colour, wheels and trim, the same framing for every car.
- On the site the views come first, in the sample photos'' order: front three-quarter (the cover), side profile, rear three-quarter, front, rear, dashboard, front seats, rear seats, trunk. Up to six of the car''s real outside photos follow, each cut out on the same dealership background. The real photos themselves stay in the car''s record.
- A render goes live as soon as it passes the photo check. There is no approval step. To change one, open the car, **Studio photos**, then **Make again** or **Take off the site**. Taking the side profile off makes the next render the cover.
- The car page says **Rendered photos** above the gallery, with **See its real photos**.
- New cars get their renders by themselves. To do every published car now: **Listings**, **Photo standard**, **Render every published car**. The line beside it shows how many cars are done. It works within the image model''s daily limit.
- When a car''s set is live, the owner gets an email and an alert ("Your car has new studio photos"), and Fleet gets "Studio photos live" in the next digest. Look the photos over.
- The Cars filter lists one model per family (for example CLA-Class or 3 Series). The trim shows on the car. A car whose model family is not recognised is listed in **Data health**: fix the typo, or ask for the family to be added.

## One look: studio renders only (release 50)

- Once a car has a studio view that passed, the site shows its studio views: the car page, the cards, the landing and area pages, the partner feeds, the social preview image and the car picture in emails. The car''s own photos are shown only cut out on the studio background.
- The studio (R50 hotfix 2): the site checks that the background is one flat key colour and the whole car is in the frame, before anything else is paid. Then Gemini checks the car, the view, the way the nose points and the plates against the real photos. Then the site cuts the car out and puts it on the dealership background with the CarmaCars sign, at its view''s size and place. The background is one image, exactly the same for every view of every car (no car name on the wall).
- The views are exactly the sample photos'' angles, in the same order: front three-quarter (the cover), side, rear three-quarter, front, rear, dashboard, seats, wheel. A view the car has no photo of is made by Gemini from the car''s other photos (its listing photos, else its check-in and check-out photos), the same paint, rims and trim. Then up to six of the car''s real outside photos follow, each cut out on the same background. A refused view is made again, told why, after 20 minutes, then an hour; after three tries it is flagged with the reasons on **Photo standard**.
- Home, heroes and sample cards: where a section or a card shows a sample car, a real car takes its place only as a cutout (the car alone on the section''s own picture, or on the studio background on a card), never its full photo with its background.
- The cost guard: Each Gemini image counts in the daily photo budget (Program settings). One view gets at most 3 image calls a day. When the last 24 hours took more than 8 image calls for each view that passed, the studio pauses for a day and the Admins get an alert. **Photo standard** shows the calls, the spend and the pause; clear **Listing photo r48 paused at** in Program settings to start again sooner. A Gemini check that gives no verdict is recorded with its cause (the error Google sent, an answer cut off, or no answer in time).
- No view passed yet: the car shows its photos as before (its own photos, or the sample photos with their caption), never the empty studio. Its own photos stay in the car''s record, for the views and for staff.
- **Studio grid.** **Listings** > **Photo standard** > **Studio grid** shows every published car''s views side by side, with **Live**, **Being made**, **Gate refused** or **Flagged** and the reasons, so a view that drifts from the others is easy to spot. Use **Make again** on the car''s **Studio photos** to redo one..

## Add old photos
**Cars** > **Check-in visits** > **Add old photos** is the same screen field staff, Fleet and customer service use: photos of an earlier check-in or check-out onto its booking, for every booking picked up or returned in the last `old_photos_days` (60), whoever handled it. One booking at a time, or **A pile of photos** sorted by the time each was taken and the plate read from it. Each photo shows on the photo report as "added later by" the person with its capture time; nobody outside the team is told. The windows are in Settings > Program settings > Field jobs and handovers: `old_photos_days`, `old_photos_match_hours`, `old_photos_group_minutes`.
', 'Fleet and listings', 'Vehicles, the listing pipeline, similar cars and covering licence plates.',
  'Vehicles is the fleet. Listings turns a car into a page on carmacars.ca in four steps: photos, covered plates, a review, and live on the site.

## Vehicles

**Cars** > **Vehicles**

1. Filter by status; More filters has who supplies the car, retired cars and the mode. Each row shows the plate, class, owner, mode, status, listing and daily rate.
2. Search by plate, model or owner. **Cars** > **Rates for many cars** changes the rates of many cars at once.
3. Open a car for its tabs: Overview, Rates, Fees and coverage, Calendar, Listing, and Owner, documents, tracker. The Tracker card links to Fleet tracking.

![](/guides/img/admin-08-vehicles-desktop-46461f49.jpg "desktop; size: 1440 900; address: carmacars.ca/admin/vehicles; pins: 1 74.3 31.1, 2 37.5 24.3, 3 48.6 52.4")

## Set a car''s rates and kilometres

Open the car, then the **Rates** tab. Everything on it saves together, in one step.

1. Type the four rates. Only the daily rate is needed: an empty weekend rate is the daily rate, an empty weekly rate is 6 days at the daily rate, and an empty monthly rate is 22 days.
2. Kilometres: keep **Use the defaults** (the kilometres a day in Settings, Kilometre choices, and the extra kilometre rate in Fee defaults for the car''s class), or choose **Custom for this car** and type them.
3. Check the deposit (the class default is filled in), and the delivery and pickup fees: each is one way, an empty pickup fee is the delivery fee, and 0 means not offered.
4. Read What renters pay under the fields: real prices for a weekend, a few weekdays, a week and a month, worked out the way bookings are priced. Press **Save the rates**.

| Rate | What it means |
| --- | --- |
| Daily rate | A price per day, for each day that starts on a Sunday, Monday, Tuesday, Wednesday or Thursday |
| Weekend rate | A price per day, not for the whole weekend: each day that starts on a Friday or Saturday. Friday 10 am to Sunday 10 am is 2 days at this rate; Sunday to Monday is a daily day |
| Weekly rate | The price for 7 days. Rentals of 7 to 29 days cost this for each 7 days, counted by the day. A 1 to 6 day rental never costs more |
| Monthly rate | The price for 30 days. A 7 to 29 day rental never costs more |

5. Lead-time pricing for this car, below the rates: **Program settings** (the tiers there), **Off for this car**, or **Its own tiers** (a table like the one in Program settings). Press **Save**.
6. **Price limits**, beside them: the lowest and highest daily rate the owner accepts. **This car** sets the car''s own; the owner''s line sets them for every car of that owner (a car''s own come first, field by field). Empty is no limit. Press **Save price limits**. Owners set the same limits in their portal.

> Good to know: Price limits hold the rental a day (after lead-time pricing, the non-refundable discount, a discount, a promo code or a price typed by hand; never fees, add-ons or tax) between the minimum and the maximum: one line, "Minimum daily rate for this car" or "Maximum daily rate for this car", brings it back. Never on an Owner Booking or a booking billed to an insurer. To price one request outside them, open its review screen, **More options**, tick **Allow a price outside the car''s price limits (Admin only)** and say why: it is kept on the booking and in the audit log. Untick it and the limits apply again.

> Tip: A problem shows on its own field, in words, as you type. When similar cars have rates, a line suggests them with Use these; it is only a hint. The same fields are on **Add a car**, so a car can be added with its rates in one pass.

## Fleet tracking

**Cars** > **Vehicles**, the **Fleet tracking** tab. Fleet staff have the same map as **Fleet map** in their menu; customer service, Sales and Finance open it from **Find a car** (**Car map**) and field staff under **Map**, read only: every staff member sees where the cars are, and only Admins and fleet staff mark alerts as seen. Every car on the same map as the Live map, with who has it. A car''s page and a booking''s page show **Where the car is** (or **No tracker yet**). Each owner sees the location and trips of their own cars in the owner portal, never the renter or the booking.

The page has five tabs: **Cars**, **Alerts**, **Trips**, **Events** and **Setup** (Admins only).

1. **Cars**: three numbers (on rent, moving, open alerts), the map, and the list. The map shows each car as its photo in a ring: green moving (the arrow is its heading), yellow engine on, blue parked, orange not reporting. The list shows each car''s name and state, with **Late** in red or a low tracker battery.
2. Press a car on the map or in the list for its card: the booking, the renter, when it is due back, last report, odometer, fuel, tracker battery, whether the tracker has the car''s power, and the trip under way.
3. **Alerts**: speeding, left Ontario, left your zone, still driving after the return time, low tracker battery, unplugged and not reporting. Each also comes to the bell and, with phone alerts on, under Urgent alerts. Press **Show** to see the car on the map, **Seen** when it is handled, or **Mark all as seen**. Seen alerts are folded under **Seen**.
4. **Trips**: each booking''s kilometres and top speed (red at the speeding level). Press the last trip to draw its route on the Cars map.

## Pair a tracker with a car

1. On the **Setup** tab, a new tracker that reports shows under **Trackers**, "Reporting, not on a car yet". Press **Pair**, choose the car and the install date.
2. Or press **Pair a tracker** and type its device ID (the IMEI or serial number on the tracker).
3. The install date starts the Tracker Fee on the owner''s invoice when the car has none yet. A replacement tracker keeps the car''s first date; the old tracker is taken off by itself.
4. **Remove** takes a tracker off a car (tick "faulty" for a broken one). The Tracker Fee is not changed.

## Tracking settings

On the **Setup** tab, open **Tracking settings**: the speeding level (140 km/h), the minutes of grace after the return time (15), the low battery level (20%), the hours before "not reporting" (6), the Ontario alert, and one optional zone (a name, its centre and a radius in km). History keeps a moving car''s position once a minute for 90 days, trips and alerts for 365 days (at most 365: the privacy policy keeps tracker data 12 months).

1. Demo mode (off): simulated cars drive the GTA''s highways here and on the Live map, for a demonstration. Nothing is saved. Turn it off before the trackers go live.
2. **Make the ingest key** (at the bottom of Tracking settings): the relay or tracker service signs every batch of positions with it. It is shown once; making a new one stops the old one at once.

> Tip: The Live map shows the same cars with its Fleet layer (tick Fleet).

## Tracker events, evidence and pound flags (release 48)

The **Events** tab of **Fleet tracking** (pound flags show there too when a car is at a pound). It is off until the trackers are installed: an Admin turns on **Tracker events** under **Setup** > **Tracker event settings and charges**.

On, each event makes one alert per car, kind and 30 minutes (never a flood), an evidence record, and a notice to the renter and to the car''s owner:

- **Speeding over 180, 220 or 300 km/h**: one record per event, at the highest limit reached, with that limit''s speeding charge of Settings > Program ($500, $1,000 and $2,500 plus HST by default). One event is one charge: 226 km/h is $1,000, not $500 plus $1,000. The renter is told what the Tracker recorded, the charge and the clause (rental agreement 10.5).
- **Over the speeding alert level** (140 km/h) and **harsh driving**: a friendly heads-up to the renter, no charge.
- **Left Ontario**, **driving after the return time**, a tracker unplugged or tampered with: a notice with the clause. No set charge.
- **Left Canada**: urgent, once per crossing. Admins and on-duty Fleet get an alert, an email and a text at once (always on), Fleet gets an urgent To do, and the renter is told that leaving Canada needs written approval (rental agreement 10.1). Leaving Ontario for another province or a state reaches the same people the same way.
- **Driving at night** (off unless you turn it on): staff and the owner only. The agreement sets no curfew.
- **At a pound**: see Pound flags below.

The **Tracker events** table shows each record: when, the car and booking, the speed and the map point, where it came from, how many readings it keeps, its seal (a SHA-256), the charge and the clause, and who was told.

1. To bill a speeding record, press **Charge** on its row (an Admin or Finance). The charge is added to the booking with the evidence record attached, and it is taken from the deposit first.
2. The record goes into the dispute pack by itself, with the notice the renter got.

**Pound flags**: a car whose tracker parks inside a pound lot''s radius for 20 minutes is flagged. Fleet gets an urgent To do and alert, Fleet and Admins an email, and the renter is told to call.

1. Call the lot (its phone and hours are on the flag), then the renter. Keep the receipts.
2. Press **Record the path**: the non-return charge ($1,000) or the theft recovery charge ($1,500) with the tow, impound and storage costs, **Recovered, nothing to charge**, or **Not a pound**. Write what happened.
3. A charge still waits for its other evidence (the final late notice, the receipt) like every fee.

**Pound lots**: the known Ontario lots, with name, address, phone and hours. It starts with the lots the Toronto and Peel police publish.

1. Press **Find the pins from the addresses** once; a lot with no pin cannot flag a car.
2. **Edit** a lot to add its hours, fix its details or type its pin, and tick **I checked these details with the lot**.
3. **Add a lot** for any other pound you know of.

> Note: The renter''s notice about a charge is always sent. The renter can mute the heads-up, and the owner can mute their alerts, in their own notification settings.

## The listing pipeline

Open **Cars** > **Listings**. A draft waiting for review shows Needs review.

1. Each row shows the car, plate, state, photos and the work done on it so far.
2. Press **Start a listing** to begin one for a car that has none.
3. Open a car to review it.

![](/guides/img/admin-09-listings-desktop-970819b6.jpg "desktop; size: 1440 560; address: carmacars.ca/admin/listings; pins: 1 53.5 37.0, 2 87.2 21.1, 3 32.6 37.0")

## Review a listing

1. Steps to go live shows four numbered steps: **1 Photos** (how many of the required photos are in, 14 for most cars, 13 for a two-seater with no rear seats), **2 Cover plates**, **3 Review** and **4 Live on the site**. Each says what it needs and has one button to where it is done; the step to do now is in red. A step that stopped (a photo edit or the copy) shows under them with **Retry**.
2. Similar cars on file lists possible duplicates. Press **Not a duplicate** or **Same car**. An open flag does not keep the car off the site; only Same car does.
3. The copy is written by itself from the car''s facts and published when it passes the checks: nothing to type. To change a line, press Change; that field is then locked and kept by every new version.
4. Under Photos, each public photo shows its plate state: Plate not checked, Plate covered or No plate visible.

![](/guides/img/admin-10-listing-review-desktop-352745fd.jpg "desktop; size: 1440 1100; address: carmacars.ca/admin/listings/704abf3d-8905-443d-a157-d52769cf7449; pins: 1 20.6 16.6, 2 86.1 47.5, 3 19.9 106.8, 4 74.9 106.8")

## Say what each photo shows

**Cars** > **Vehicles**, a car, then the **Listing** tab.

**What each photo shows** lists the car''s own photos in the site''s order. Choose the view each one shows. The side and front views come first, so an inside photo never leads the page. A view has one photo: the photo that had it moves down.

A photo that should not be seen: press **Hide from the site** under it. It leaves the car''s page, the cards and every other public place at once and is kept here. **Show on the site** puts it back. A photo of another car: press **Move to another car**, choose the car, then **Move the photo**. An outside photo that was edited is made again for its new car first.

## Cover the licence plate

The plates are checked by themselves. Every photo is looked at by the vision model within the day''s free AI share: a plate it finds is blurred so no character can be read (the photo shows Covered automatically, with how sure it was), a photo with no plate is marked No plate visible (No plate seen automatically), and a photo it is not sure of stays Plate not checked for you. While photos wait, the Photos card says how many. A wrong decision: press **Undo** on the photo (the photo as it was comes back, Plate not checked), or **Not a plate: no plate visible** on a cover put where there is no plate.

To cover a plate yourself, press **Cover the plate** on the photo. The editor opens right under it.

1. Check the box over the plate, or press **Suggest the plate**.
2. Drag over a plate to draw a box. Drag a box to move it, or its corner to resize it.
3. The plate is blurred so no character can be read, only over the plate itself, with rounded corners and a soft edge. Nothing is drawn on a plate. A car with no front plate gets no box there. The studio photos Gemini makes have no plate at all: it is taken off cleanly, and a bumper without a plate is left as it is.
4. Press **Save the covered photo**. **Clear the boxes** starts over.
5. No plate in the shot? Press **No plate visible on this photo**.

![](/guides/img/admin-11-plate-editor-desktop-4219ad93.jpg "desktop; size: 690 703; address: carmacars.ca/admin/listings/704abf3d-8905-443d-a157-d52769cf7449; pins: 1 42.5 83.8, 2 49.6 29.9, 3 4.3 77.4, 4 15.5 83.8, 5 18.1 91.2")

> Tip: The covered photo replaces the public one; the original is kept privately. Keyboard: N adds a box, the arrows move it, Shift and the arrows resize it, Delete removes it.

## Publish

1. A real car that is not on the site is a line on To do: press **Set rates and publish**. The daily rate is filled in (the car''s own, or the suggested rate from similar cars or the class); change it if you like and press **Publish now**.
2. On the car itself, the Listing tab has **Publish now**; each open item of its checklist has a button to where it is done.
3. From a listing review: press **Approve and publish**, **Approve, publish later**, or **Send back** with what to fix.

> Watch out: The plate check never holds a car back: a real photo whose plate is not checked stays private (the other photos, or the sample photos, show instead) and goes public by itself once its plate is covered or marked not visible. Listings already live show "Plate not checked" on such photos.

## Photos filed under the wrong shot, and interior windows

1. On the Photos card, each shot lists its photos. A photo filed under the wrong shot: press **Remove** under it, then **Remove it**. The shot is free again: take or pick the right photo. The removed photo is kept privately and the removal is in the history. A live listing''s photos change in the review instead (Reject).
2. Dashboard and seat photos: what shows through the windows is replaced by the studio background when the cut is clean (a quality check: some but not most of the frame seen through, high in the frame, a few clean regions, sharp edges). Otherwise the windows are blurred, and the photo is marked windows blurred. Nothing to do.
3. A car with 2 seats or fewer needs no Rear seats photo.

## A listing without photos yet: sample photos

A car can be listed before its photos are taken. Until then the site shows a sample photo.

1. Submit the listing without photos. The listing copy is still written for you from the car''s details.
2. The car page and the car''s card show a sample photo, captioned "Sample photo", so renters know it is not this car. Staff see "Using sample photos" on the car and in Listings.
3. Publishing does not wait for a plate check: a sample photo has no plate.
4. Add the real photos when they are taken. Once real photos are approved they replace the sample at once; nothing else to do.

## Sample photos

**Settings** > **Sample photos**. The pictures a car shows until its real photos are in.

1. Every body type has a built-in picture (sedan, SUV, truck, van, coupe, hatchback, electric car).
2. Add your own: choose the Body type, and a Make and Model if the photo is of that exact model, pick the Photo, and press **Add the photo**.
3. The most specific photo wins: make and model, then make and body type, then body type. **Turn off** or **Delete** a photo you no longer want.
4. Cars using sample photos lists the cars still waiting for real photos. Each real car showing sample photos is also a line on To do, with **Add photos**.

![](/guides/img/admin-36-sample-photos-desktop-55c64070.jpg "desktop; size: 1440 812; address: carmacars.ca/admin/settings/sample-photos; pins: 4 26.8 28.9")

## Publish now, and new cars published by themselves

Nothing between a new car and the site has to be finished first: the car goes on the site, and what is still open shows on its checklist.

1. **Settings** > **Program**, **Publish new cars automatically** (on by default): a new real car goes on the site by itself as soon as it has its year, make and model and its rates, when it is added with rates, when its rates are saved, when it is added for an owner, or when an owner''s application is approved.
2. Otherwise open the car: its Listing tab says why it is not on the site and has **Publish now**. A car with no rates yet is published with the suggested rates (similar cars, else the class defaults in Program settings); change them later on the Rates tab.
3. Every real car has its listing from the moment it is added, as a draft. It shows in Listings and in Not on the site yet until it is published.
4. An owner''s own application waits for your decision before its car is published by itself; Publish now still works.
5. A car taken off the site by staff, or scheduled for a later date, is never published by itself: press **Publish now**.

## The checklist: what is still open on a listed car

Open items never stop publishing. They show as warnings on the car''s Listing tab and after Publish now.

| Item | What it means |
| --- | --- |
| Paperwork | Ownership permit, registry forms, agreements signed, Forms C and D, upfront payment, registry visit, tracker, safety certificate |
| Insurance | Not on the fleet insurance policy yet: the car can be booked, but not handed over |
| Details | Colour, body, seats, gearbox: the car page leaves out what is missing |
| Photos | No real photos: sample photos stand in. A photo whose plate is not checked stays private until it is |
| No VIN yet | A car added by its plate alone: add the VIN when you have it |
| Possible duplicate | An open flag in Similar cars. Only Same car keeps the car off the site |
| Owner terms | The management fee (Revenue Share) and fees not set: a request uses the owner''s terms or the standard grid |

## The fleet policy rule at handover

A program owner''s car is listed and can be requested, offered and paid for while its paperwork is open. It is never handed over until the insurer confirms in writing that it is on the fleet insurance policy.

- Staff see a warning on a request and an offer for a car not on the policy yet.
- The handover refuses the car until the insurer''s confirmation is recorded (Owners and onboarding). The field app says so on the job.
- Only real states keep a car off the site: retired, left the program, out of service, Turo only, bookings turned off, a self-managed owner in arrears, or a paused listing.

## Cars on sample photos

**Cars**, **Listings** ends with **Cars on sample photos**: each real car whose page still shows sample photos, with its newest handover photos (the check-in and check-out photos field staff take).

1. Where a handover photographed the car, press **Use the handover photos**. They go into the car''s listing as if taken on the capture screen.
2. When every required shot is there, the listing is submitted: Gemini makes each photo from the original, then the listing waits for your review like any other.
3. A car with no handover photos yet gets them at its next handover, or press **Start a listing** and take them.

> Good to know: The listing photos use no Cloudflare image processing: Gemini makes every photo and the site makes the sizes.

## A car''s registration and documents

Open the car, then **Owner & documents**. The **Registration** card:

1. Correct the **VIN** (it is checked: 17 characters, the check digit, not on another car; decoded again for the body style and trim), the **Year** and the **Body style**.
2. Type the **Ontario permit number** and the date the **Plate sticker expires**. Fleet gets a task 30 days and 7 days before; save the new date after the renewal and the task closes.
3. Under **Documents**, choose the kind (**Ownership permit**, Safety Standards Certificate, owner''s insurance, other), pick the photo or PDF and press **Upload**. The ownership permit clears that item of the owner''s checklist.
4. For the **Safety Standards Certificate**, also type its number, the date it was issued and the date it expires. Fleet gets a task 30 days and 7 days before it expires; upload the new certificate with its dates and the task closes. It is a document on the car, not a service record, and nothing is billed to the owner.
5. **Add a car** requires the ownership permit (the registration) under **Documents**; the Safety Standards Certificate is optional. The permit is emailed to the insurer from the Blind Spot address and fills in a missing plate or VIN. Cars without one are listed on **Ownership documents** (the Fleet To do opens it): choose all the permits at once and each is filed on its car. Set the insurer''s email for new cars on **Incident cards**, in the policy form.

## A car added under the wrong owner

Open the car, Overview, **Who supplies the car**, **Move to another owner**. Choose the owner, or **CarmaCars (owner not known yet)**: the car becomes a company car, with no owner schedule or terms.

- The car''s unsigned owner application and vehicle schedule are withdrawn (kept in the history), and its draft owner invoices are deleted. Nobody is notified.
- It is refused once anything for the car is signed, issued, paid or on a statement.

### The VIN from the car, not typed

Every VIN field (Add a car, Add a car for an owner, the car''s **Registration**, **Start a listing**) has **Scan the barcode** and **Photo of the VIN**. Scan the barcode in the driver''s door frame or at the bottom of the windshield: the phone''s camera reads it by itself. Or take a photo of the VIN plate or sticker: the barcode in it is read first, else the photo is read for the printed VIN. The VIN is checked (17 characters, the check digit; I, O and Q become 1 and 0) and decoded as when you type it. Check it against the car before saving.

### Photos in any order

**Add photos** on the listing takes any number of photos at once from the camera roll. Each is sorted to its shot by itself (front three-quarter, sides, rear, dashboard, seats and the rest); a shot that already has its photo sends the new one to the extra photos, so nothing is replaced by accident. The shots are a guide, not a rule: a listing is complete with 10 photos that can go on the site and one outside photo for the cover. Outside photos get the studio background: the car is cropped to its edges and placed big in the frame with its wheels on the floor and a soft shadow under the tyres, and any corner watermark or caption beside the car is left out. Inside and detail photos are kept as taken; when one has a watermark, a logo or caption text on it, the edge with the mark is cut off by itself, and a photo whose mark cannot be cut off (one in the middle) stays off the site until you replace it. **Cover the plate** opens on every outside photo with the plate box suggested; check it and save.

Outside photos made before the newest framing (the car small in the frame, or without the model''s name behind it) are made again with **Frame the outside photos again** above the photos of the listing, then **Yes, frame again**. The cover and the main outside views get the model''s name lettered behind the car, as on the sample photos (for example CLA, C CLASS, AMG GT). The photos leave the site until their plates are checked again: the plate box is suggested on the new photos; check each and cover it. On a published listing each goes back on the site once its plate is checked.

## Showroom photos

Outside photos go in the CarmaCars showroom by themselves. When a real photographed room is stored (dealership or studio photos licensed for commercial use, fetched once from Wikimedia Commons with their author and licence kept), the car stands in it: about 70% of the width, its wheels on the room''s floor, a soft shadow and a faint reflection under it, its light matched to the room, and no sign or lettering on the real wall. Program settings > Listings has the switch (Photographed showroom rooms, on), the car''s width and the cut-out quality floor: a cut-out that is not clean enough (pieces, a blurry or ragged edge) is never placed in a room, the real photo is used instead (its plate covered as usual) and the photo says so. Without a stored room it is the drawn dark showroom: a simple dark dealership with linear lights in the ceiling, a slatted wood wall between two light strips with a big lit CarmaCars sign, and a polished dark floor with the car''s reflection and a shadow under each tyre. Every angle of a car is in the same room, and the cover has the model''s name in metal letters on the wall under the sign. The image model may relight the car or turn it slightly; a photo that shows another car, model or colour is not used. **Settings** > **Program settings** > **Listings** has the switch (Showroom photos, on), the image model that makes the photos look photographed, and its daily limit. Past the limit, or when the image model is not available, the site makes the showroom itself for free, and the photo says why under it.

- A car whose photos were made on the black studio: press **Apply showroom to this car** above its photos, then **Yes, apply**.
- Every car at once: **Listings** > **Showroom photos** > **Apply showroom to every car**, then **Yes, every car**.
- Under a photo in the showroom: **Redo** makes it again, **Back to the original** puts back the version before the showroom.

A car that stays where it was keeps its plate check. When the image model made the photo, check the plate again: the photo is off the site until you do. Photos made in the first showroom are made again in the new one with **Apply showroom to this car** or **Apply showroom to every car**.

## Failed photos

The site makes the photo sizes itself: the image service is asked only to cut the car out (**Settings** > **Program settings** > **Listings**: the switch to let the image service make every photo step is off). When the image service is busy or over its allowance, the photo still goes on the site from the original and is made again later. A listing marked Failed has **Retry failed photos** in its note; **Retry failed photos** at the top does every listing. They are made again a few at a time, and the listing leaves Failed when they are done.

## The primary photo is always the front exterior (release 43)

The first photo of every car on the site, in the cards, the feeds and the Marketplace kit is its exterior at the standard angle (front three-quarter, in the dark showroom). An inside photo is never ahead of an outside one, and the cover mark follows by itself whenever photos are added, made again or reordered.

- **Primary photo is not exterior** is a flag and a filter in **Cars** > **Vehicles**: it marks a car whose first photo is an inside one because its best outside photo is not on the site yet, or it has none. Add or approve an outside photo and the flag clears by itself.
- **Make the photos in the Gemini studio** on the car page makes every photo of the car again from its original with Gemini, and generates its missing angles. A photo Gemini cannot make well stays off the site, flagged. It needs the image model switched on in Program settings, Listings.
- The same press checks the car''s **Other detail** photos again: an outside view filed there is moved to the outside photos (the front three-quarter becomes the first photo) and made in the showroom. This is what clears the flag on a car that showed nothing to redo.
- Every outside photo has the same room behind it: Gemini replaces the whole background from the original photo.
- Every plate is blurred; nothing is drawn on it and there is no text anywhere else. Inside photos stay sharp from front to back.
- **Redo every car with Gemini** (Listings, Showroom photos; Admin and Fleet) is the same as **Redo every car** on the Photo standard card.

## The photo standard: every photo made by Gemini (release 45)

Every listing photo is made by Gemini from the original photo, never from a cut-out. Outside photos get their whole background replaced by the CarmaCars showroom, with nothing of the place they were taken in left. Inside photos are cleaned up (no clutter) and sharp from front to back. Every plate is blurred so no character can be read; no plate is drawn and there is no text anywhere else on the photo.

- **The check.** A second Gemini look compares each new photo with the original and refuses it when the old background shows, the car is warped, another colour or model, has parts added or missing, a plate can be read, or there is text anywhere. The site also checks the edges are the dark showroom. A refused photo is made again, twice; then it stays off the site and is counted as flagged.
- **Missing angles.** Every car shows the standard set: front three-quarter, front, side profile, rear three-quarter, rear, dashboard, front seats, rear seats and trunk. An angle the car has no photo of is generated by Gemini from the car''s own photos, in the same showroom, and marked **AI generated** on the listing (staff only). A real photo of that angle replaces it by itself.
- **The order.** The front three-quarter is always first, then the other outside photos, then the inside ones. A car whose first photo would be an inside one shows no photos and cannot be published until it has an outside one; its front three-quarter is generated first.
- **By itself.** Every 5 minutes the job brings the next cars to the standard, newest listed cars first, until every car is done (about a day for the whole fleet). A photo already at the standard is never made again unless you ask. **Program settings** > **Listings**: the daily Gemini limit (2000 calls), the calls kept for new uploads (50) and the switch.
- **Listings** > **Photo standard** (Admin and Fleet) shows each car: photos at the standard out of all, AI angles, flagged photos and the last run. **Redo this car now** makes all of its photos again at once; **Redo every car** makes every photo of every car again. **Make the photos in the Gemini studio** on a car page does the same as Redo this car now.

## The first photo: plain, with a model, or a flyer

On a listing, under **First photo**, choose what shows first on the site and in the Marketplace kit. Switch any time; the other photos stay as they are.

- **Plain car**: the cover photo as it is (the default).
- **With a model**: a car-show photo made by the image model, with a fully clothed adult model beside the car. It needs the image model; until it is made (or when the image model is not there) the plain cover shows, and the listing says why.
- **Flyer**: the cover photo with a band like a printed flyer: the car, the price a day from its live rates, the call to action, a badge and the logo. When the price, the words or the cover photo change, it is made again by itself within 10 minutes; the plain cover shows meanwhile.

**Make it again** makes the chosen one again. The words of the flyer and the description of the model are in **Settings** > **Program settings** > **Listings** (First photo "flyer" and First photo "with a model"); {car}, {price}, {weekly} and {monthly} are filled for each car.

## Marketing photos in other scenes

For Marketplace and social posts, a car''s outside photos can be made again in other scenes. The website keeps its own photos in the dark showroom: a marketing set never replaces them.

1. On a listing, under **Marketing photos**, choose a scene, or **Mix: a different scene on each photo**, and press **Make the marketing set**.
2. The copies show as they are made. The dark showroom and the plain white studio are made by the site when the image model is not there; the photographic scenes (a bright showroom, a city street at night, the Toronto waterfront, a parking garage, Highway, a scenic road, Brick building) need the image model, and say so on the copy when it is not there.
3. **Download (ZIP)** takes the set; the Marketplace kit''s **With scenes (ZIP)** takes the same set.

**Settings** > **Program settings** > **Marketing scenes** lists the scenes. A scene made in a real place has a photo of that place: Brick building picks its photo by itself: the widest outside photo, as taken, of the shareholders'' own cars. To use another, press **Change the reference photo** and pick one (the shareholders'' cars'' photos come first), or upload one. The scenes'' names and words are in the **Marketing scenes** setting.

## Extra photos

A photo that fits no shot is an extra photo. Under the shots, **Extra outside photos** (put on the studio background) and **Extra inside and detail photos** (touched up) each take any number at once. They count toward the 10 photos, get the same plate check, and come after the standard shots on the car''s page.

1. In the review, **Extra photos, in their order on the car page** lists them.
2. Drag a photo by its handle (⋮⋮), or press **Earlier** or **Later**.
3. Press **Save the order**.

## Fix a cut-out

When the background removal cuts badly (a mirror or a wheel missing, background left beside the car), press **Edit the cut-out** under the outside photo.

1. **Cut-out** shows the car over the photo as taken, shown faintly. Choose **Erase** and brush over what should go, or **Restore** and brush over what the cut-out took off. Set **Brush size** and **Zoom**; when zoomed, **Move the view** pans. **Undo** takes back the last stroke.
2. **On the studio** shows the car on the studio background. Drag the car to move it and use **Size** to make it larger or smaller. **Centre and full size** puts it back.
3. Press **Save as a new version**. The photo is made again in about a minute; the version before and the photo as taken are kept. **Reset to the automatic cut-out** starts again from the automatic one.

> Good to know: If the car did not move, the plate check carries over: a photo marked no plate visible stays so, and a covered plate is covered again on the new photo when the review is open. If the car moved, check the plate again. A photo made before cut-outs were kept shows **Make the cut-out** first; the editor opens by itself when it is ready.

Every photo also gets a light touch-up by itself (exposure, levels, a little contrast and colour, mild sharpening), never enough to change the paint colour or hide a scratch. Turn it off for one photo with **Use original colours** under it (the photo is made again; approve it again), or for every photo in Admin > Settings > **Program settings** (Listings) with **Auto-enhance listing photos**. The photo as uploaded is always kept.
## Import photos from a Google Drive link

The owner often hands over a car''s photos as a public Google Drive folder, or one big folder with a folder per make and then per car. You do not download them: paste the link.

**One car.** On the car''s listing, under the capture, **Import photos from a Google Drive link**. Paste the folder link (shared with Anyone with the link) and press **Import the photos**. Every photo in the folder, and in the folders inside it, is added to this car as if you had pressed Add photos: each is sorted to its shot (else filed as an extra photo, in file-name order), put on the studio background and checked for its plate. The box under the link, **Submit the listing for processing when its photos are in**, is on by default.

**Many cars.** **Cars** > **Import photos from Drive** (a button on Vehicles). Paste the top folder''s link and press **Read the folder**. The page walks every folder and proposes a car for each folder that holds photos, from the year, make, model, colour and plate in the folder names (the make folder above counts; 01 Motors partner cars come first). Check the table: tick or untick **Import**, change the car in the list (the likely cars come first), leave out a folder with **Do not import this folder**. A line marked **Check this one** matched two alike cars. Then press **Import N photos from M folders**.

1. The page follows the import by itself. You can leave it and come back: it runs in the background.
2. The end shows the summary: imported, skipped and failed, and why for each (a file over 15 MB, a file that is not a photo, the same photo already on the car, a folder not shared).
3. **Try the failed photos again** takes only the ones that failed. Pressing Import on the same link again never adds a photo twice: a Drive file already on the car is skipped, and so is the same picture under another name. A photo you took off the car can be imported again.

> Good to know: JPG, PNG, HEIC and WebP only (HEIC and WebP are made JPEG first). At most 15 MB a photo, 600 photos, 400 folders and 4 GB in one import. Drive is asked politely, one photo at a time; a big import takes a while.

> Good to know: Without a key, Drive shows only the first 50 files of a folder on its public page; a folder with more is read in full when Drive allows it. In **Settings**, the **Photo import from Google Drive** box takes a Google API key with the Drive API on (after it is saved only its last 4 characters are shown, and it is never written to the change log): with it, folders of any size are read and photos download without Drive''s warning pages.

## Test bookings and deleting a car

1. On a booking made only to try the site, press **Mark as a test booking** (Admins only; the reason is optional). **Make it a real booking again** undoes it.
2. A car whose bookings are all test bookings can be deleted: the test bookings and their test payments go with it, and a copy is kept in the archive of deleted requests.
3. A car with a real booking cannot be deleted.

## Pickup from owner and return to owner (release 28)

On a car''s page, **Pickup from owner and return to owner** records the car''s condition when CarmaCars picks it up from its owner or gives it back: the date and time, km, fuel, many photos at once with the suggested angles, and notes. **Add photos** adds more to a record later. The owner sees these records read only on the car''s page in their portal. They are the baseline condition for any dispute.

## Parts for a car in a claim

Every claim, our own or an insurer''s, has a parts list. **Our claims** > **Parts to find** lists every open claim, the ones with parts still to find first. An incident with an insurance claim shows the same list. Finance and Fleet use it too.

1. Open **Our claims** and the claim, then **Add parts**: write one part on each line.
2. Each part shows searches for that car: Google, eBay, RockAuto, Amazon, used parts yards near Toronto and Alibaba. **Edit** a part to add its part number (searches get exact) or how many you need.
3. **Message to a supplier** holds one message with the car, its VIN and every part still to find. Copy it and send it yourself.
4. Press **Add a quote** for each price you find: the price for one in Canadian dollars, shipping for all of them, the days to arrive and the link. The cheapest total comes first. Press **Choose** on the one to buy.
5. Buy the part, then press **Mark ordered** (Admins only). It does not order or pay for anything. When the part arrives, press **Mark received**. **Look again** puts a part back to To find.

## Incident cards (release 34)
**Cars** > **Vehicles** > **Incident cards** prints the card for each car: what to do in an accident or a breakdown, the support number from Settings, a roadside number when there is one, a QR code to report it in the app, and the fleet insurance slip. Open a car and press **Incident card** to print only that car; on the list, **Print all cars** prints them all, two cards to a Letter page with crop marks, ready to laminate. Under Fleet insurance policy press **Add the policy** (the insurer, the policy number, the dates, the named insured, the roadside number on the slip) and choose the uploaded slip if you have one: it is printed as it is, otherwise the fields are. The card never shows a premium. Fleet staff print the same cards from their portal.

## Field jobs, shifts and who gets a job

**Cars**, then **Field jobs**, is the board Fleet uses, with every action Fleet has. Shifts are paused (release 50): none is published by itself (Program settings, Shifts published by themselves, off), the open shifts nobody claimed were cancelled, and the claimed ones stay with their jobs. **Publish shifts** still adds one by hand. A job goes on a shift somebody works first (a person on it who has passed the academy basics), else on an open shift; a job on a shift nobody works moves within the hour once a worked shift is near. A job with no shift near that starts within two days goes straight to the least busy field person who may work and whose availability covers that day and time, without a shift, and they get the job notice (with nobody available it stays unassigned); a renter''s job 2 hours out that nobody acknowledged alerts the person on it and every Admin every 30 minutes; a later one stays unassigned, and those with nobody to work them give Fleet one To do, **field job(s) have no shift anybody works**. Every job still goes on a shift and to its person (Who gets an automatic job: the least busy): a shift of its own day first; on a day without one, a pickup goes on the shift before it and a return on the shift after it; work not done when a shift ends moves to the next shift every hour. Switched back on, shifts are published by themselves from the shift template (one shift of 10:00 to 17:00 every second day by default, 14 days ahead, only forward from the latest shift), with a shift of its own for any handover or return no shift covers, and a shift you cancel is not published again. Field staff take them. **Missing check-in and check-out**, on the same page, lists every past rental without its photos and readings, with **Give to field staff**. Jobs go on shifts, not on people: each job is put on the shift covering its time (or that day''s), whoever holds the shift does it (several people share the jobs, least busy first), a shift nobody holds keeps its jobs for whoever claims it, and work lands only on days with shifts (work due on a day without shifts moves to the day before, or to the next day with shifts when it comes in on the day; the booking''s own times never change). A booking whose handover or return falls on a day with no shifts shows a warning on the board and on the booking. **To a shift** moves a job to another shift. You can give a job to a field person on a shift that day or to an Admin, take it off with **Unassign** (tick **Tell them** to let them know), and an Admin who holds a job opens it on the field portal. A person who has not passed the academy cannot be given a job or take a shift. A shift with jobs and nobody on it within 24 hours alerts Fleet and the Admins once.


### Shifts in your Google Calendar (release 50)

In Settings > **My profile** (and at the bottom of **Field jobs**), **Add shifts, townhalls, interviews and Admin calls to my calendar** gives you a private calendar link with every field shift, 14 days back to 60 days ahead: the day, the start and end (Toronto time), who claimed it or Open, the tasks on it and a link back to it. It also has the weekly townhall and the weekly Admin call (the next 8 of each) and every booked interview call with its time, the applicant''s first name, the role and the call link. Each booked interview call also comes to every Admin once as a calendar invite by email, and again only if its time changes.

1. Press **Add to my calendar**.
2. Press **Google Calendar**, then **Add** in Google. Or **Apple Calendar** or **Outlook**, or **Copy link** and add it in another calendar app by URL.
3. Google and Outlook refresh a subscribed calendar on its own schedule, every few hours, so a change can take that long to show.
4. Keep the link to yourself. **Regenerate link** makes a new one and stops the old one; **Turn off** stops it.

## Every view generated from the car''s photos (release 47)

Every car shows nine generated views in the order of the sample photos: front three-quarter (always first, the cover), side profile, rear three-quarter, front, rear, dashboard, front seats, rear seats and trunk. Gemini makes each car from references; the site puts it on the same dealership background, so every car stands in the same room.

- **What Gemini is sent.** The car''s listing photos (its exact colour, trim and wheels); when it has none of that side (outside or inside), its newest check-in and check-out photos instead (only as references: they are never shown on the site). Then the sample view of that angle (for the camera position only) and the stock photo of the model. Gemini makes the car alone on a flat key colour; it never draws the room. Plates taken off, no text, no logos added.
- **The check.** A second Gemini look compares the result with the real photos (same car, colour, wheels and trim, nothing warped, not a render) and with the angle. A refused view is made again, twice, told what was wrong; still refused, it is flagged (release 50: only views that passed are on the site).
- **The real photos.** They stay in the car''s record and on the Admin car page, marked as they were; the site shows the generated view of an angle in place of the real one only once it has passed. Generated views are marked **AI generated** for staff only.
- **By itself.** Every 5 minutes the job takes the front three-quarter of every car first (newest listed first), then the other angles, within the daily Gemini limit (about a day for the whole fleet). **Program settings** > **Listings**: the switch for the generated views.
- **Listings** > **Photo standard** shows each car''s **Generated set** (views made out of nine, being made, flagged, and "from check-in photos" when those were used). **Redo this car now** and **Redo every car** make the generated views again too; the views on the site stay until the new ones pass.
- **Showroom background plates** (**Program settings**, Admin): the room for front, side and rear views. Gemini made them once and a second look confirmed each looks like a real photo. Upload a real photo of a showroom (empty floor in the middle, no people, cars, signs or logos) to replace one or all three; **Make a new one** has Gemini make it again.

## The studio set: every car photographed the same way (release 48)

Every car gets the same nine views, as if all were photographed in one studio on one day: the same angle, camera height, lens and framing for each view, the car facing the same way as the sample covers (the front three-quarter and the side with the nose to the left), plates taken off cleanly, the car itself unchanged.

- The scene: every car stands in the same scene so the covers line up as you scroll: the dark dealership with the CarmaCars sign on the wall by default, with the model''s name on the wall behind the car on the first photo. **Program settings** > **Listings**: the scene for every car. On a car, **Studio photos** > **Scene** picks another for that car only (highway, brick building and the other marketing scenes).
- No photo of an angle? Gemini makes it from the car''s other photos. A car with no photo at all gets its outside views from the stock photo of its model, in its own colour.
- One set everywhere: once a car''s front three-quarter is made, the site shows only its made views, in the standard order, the front three-quarter first: the same photo on the home page, the search cards, the car page, the partner feeds and in the sitemap. The real photos stay in the car''s record.
- The check: Gemini checks each view against the car''s own photos: the same car (model, colour, wheels), the right angle, the nose the right way, the old background gone (the site also measures it), no readable plate. Smaller doubts (framing, a part the photos do not show) stop only the first two tries.
- On a car, **Studio photos** shows each view beside the car''s own photos of that angle, marked **AI**. **Make again** makes one view again; **Take off the site** and **Put on the site**.
- **Listings** > **Photo standard** shows the fleet''s progress: views made out of all, cars with their studio cover, and about how many days are left at Gemini''s daily limit.
- Marketing set: **Make the marketing set** uses the studio views (the same angle and cover as the site) in the scene you choose, plus up to three lifestyle shots: an adult model with the car, styled like a luxury car advert, always fully dressed and tasteful. Each is marked **AI**; tick **In the ZIP** for the photos you want in a post. A lifestyle shot Gemini declines is skipped.
- Background plates (**Program settings**, Admin): one set per scene. Choose the scene, then upload a real photo of the place to replace one or all three.

## Studio renders first (release 48)

- Every car gets the full studio set made from its own photos: same colour, wheels and trim, the same framing for every car.
- On the site the views come first, in the sample photos'' order: front three-quarter (the cover), side profile, rear three-quarter, front, rear, dashboard, front seats, rear seats, trunk. Up to six of the car''s real outside photos follow, each cut out on the same dealership background. The real photos themselves stay in the car''s record.
- A render goes live as soon as it passes the photo check. There is no approval step. To change one, open the car, **Studio photos**, then **Make again** or **Take off the site**. Taking the side profile off makes the next render the cover.
- The car page says **Rendered photos** above the gallery, with **See its real photos**.
- New cars get their renders by themselves. To do every published car now: **Listings**, **Photo standard**, **Render every published car**. The line beside it shows how many cars are done. It works within the image model''s daily limit.
- When a car''s set is live, the owner gets an email and an alert ("Your car has new studio photos"), and Fleet gets "Studio photos live" in the next digest. Look the photos over.
- The Cars filter lists one model per family (for example CLA-Class or 3 Series). The trim shows on the car. A car whose model family is not recognised is listed in **Data health**: fix the typo, or ask for the family to be added.

## One look: studio renders only (release 50)

- Once a car has a studio view that passed, the site shows its studio views: the car page, the cards, the landing and area pages, the partner feeds, the social preview image and the car picture in emails. The car''s own photos are shown only cut out on the studio background.
- The studio (R50 hotfix 2): the site checks that the background is one flat key colour and the whole car is in the frame, before anything else is paid. Then Gemini checks the car, the view, the way the nose points and the plates against the real photos. Then the site cuts the car out and puts it on the dealership background with the CarmaCars sign, at its view''s size and place. The background is one image, exactly the same for every view of every car (no car name on the wall).
- The views are exactly the sample photos'' angles, in the same order: front three-quarter (the cover), side, rear three-quarter, front, rear, dashboard, seats, wheel. A view the car has no photo of is made by Gemini from the car''s other photos (its listing photos, else its check-in and check-out photos), the same paint, rims and trim. Then up to six of the car''s real outside photos follow, each cut out on the same background. A refused view is made again, told why, after 20 minutes, then an hour; after three tries it is flagged with the reasons on **Photo standard**.
- Home, heroes and sample cards: where a section or a card shows a sample car, a real car takes its place only as a cutout (the car alone on the section''s own picture, or on the studio background on a card), never its full photo with its background.
- The cost guard: Each Gemini image counts in the daily photo budget (Program settings). One view gets at most 3 image calls a day. When the last 24 hours took more than 8 image calls for each view that passed, the studio pauses for a day and the Admins get an alert. **Photo standard** shows the calls, the spend and the pause; clear **Listing photo r48 paused at** in Program settings to start again sooner. A Gemini check that gives no verdict is recorded with its cause (the error Google sent, an answer cut off, or no answer in time).
- No view passed yet: the car shows its photos as before (its own photos, or the sample photos with their caption), never the empty studio. Its own photos stay in the car''s record, for the views and for staff.
- **Studio grid.** **Listings** > **Photo standard** > **Studio grid** shows every published car''s views side by side, with **Live**, **Being made**, **Gate refused** or **Flagged** and the reasons, so a view that drifts from the others is easy to spot. Use **Make again** on the car''s **Studio photos** to redo one..

## Add old photos
**Cars** > **Check-in visits** > **Add old photos** is the same screen field staff, Fleet and customer service use: photos of an earlier check-in or check-out onto its booking, for every booking picked up or returned in the last `old_photos_days` (60), whoever handled it. One booking at a time, or **A pile of photos** sorted by the time each was taken and the plate read from it. Each photo shows on the photo report as "added later by" the person with its capture time; nobody outside the team is told. The windows are in Settings > Program settings > Field jobs and handovers: `old_photos_days`, `old_photos_match_hours`, `old_photos_group_minutes`.
',
  '<p class="gd-p">Vehicles is the fleet. Listings turns a car into a page on carmacars.ca in four steps: photos, covered plates, a review, and live on the site.</p><section class="gd-task" id="fleet-and-listings-vehicles" data-gd-task><h2 class="gd-h2">Vehicles</h2><p class="gd-p"><b class="gd-ui">Cars</b> &gt; <b class="gd-ui">Vehicles</b></p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Filter by status; More filters has who supplies the car, retired cars and the mode. Each row shows the plate, class, owner, mode, status, listing and daily rate.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Search by plate, model or owner. <b class="gd-ui">Cars</b> &gt; <b class="gd-ui">Rates for many cars</b> changes the rates of many cars at once.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Open a car for its tabs: Overview, Rates, Fees and coverage, Calendar, Listing, and Owner, documents, tracker. The Tracker card links to Fleet tracking.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/vehicles</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/900"><img src="/guides/img/admin-08-vehicles-desktop-46461f49.jpg" alt="" loading="lazy" decoding="async" width="1440" height="900"><span class="gd-pin" style="left:74.3%;top:31.1%" aria-hidden="true">1</span><span class="gd-pin" style="left:37.5%;top:24.3%" aria-hidden="true">2</span><span class="gd-pin" style="left:48.6%;top:52.4%" aria-hidden="true">3</span></div></div></figure></div></section><section class="gd-task" id="fleet-and-listings-set-a-car-s-rates-and-kilometres" data-gd-task><h2 class="gd-h2">Set a car&#39;s rates and kilometres</h2><p class="gd-p">Open the car, then the <b class="gd-ui">Rates</b> tab. Everything on it saves together, in one step.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Type the four rates. Only the daily rate is needed: an empty weekend rate is the daily rate, an empty weekly rate is 6 days at the daily rate, and an empty monthly rate is 22 days.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Kilometres: keep <b class="gd-ui">Use the defaults</b> (the kilometres a day in Settings, Kilometre choices, and the extra kilometre rate in Fee defaults for the car&#39;s class), or choose <b class="gd-ui">Custom for this car</b> and type them.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Check the deposit (the class default is filled in), and the delivery and pickup fees: each is one way, an empty pickup fee is the delivery fee, and 0 means not offered.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Read What renters pay under the fields: real prices for a weekend, a few weekdays, a week and a month, worked out the way bookings are priced. Press <b class="gd-ui">Save the rates</b>.</div></li></ol></div><div class="gd-tablewrap" tabindex="0" role="region" aria-label="Table"><table class="gd-table"><thead><tr><th scope="col">Rate</th><th scope="col">What it means</th></tr></thead><tbody><tr><td>Daily rate</td><td>A price per day, for each day that starts on a Sunday, Monday, Tuesday, Wednesday or Thursday</td></tr><tr><td>Weekend rate</td><td>A price per day, not for the whole weekend: each day that starts on a Friday or Saturday. Friday 10 am to Sunday 10 am is 2 days at this rate; Sunday to Monday is a daily day</td></tr><tr><td>Weekly rate</td><td>The price for 7 days. Rentals of 7 to 29 days cost this for each 7 days, counted by the day. A 1 to 6 day rental never costs more</td></tr><tr><td>Monthly rate</td><td>The price for 30 days. A 7 to 29 day rental never costs more</td></tr></tbody></table></div><div class="gd-stepblock"><ol class="gd-ol" start="5"><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Lead-time pricing for this car, below the rates: <b class="gd-ui">Program settings</b> (the tiers there), <b class="gd-ui">Off for this car</b>, or <b class="gd-ui">Its own tiers</b> (a table like the one in Program settings). Press <b class="gd-ui">Save</b>.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Price limits</b>, beside them: the lowest and highest daily rate the owner accepts. <b class="gd-ui">This car</b> sets the car&#39;s own; the owner&#39;s line sets them for every car of that owner (a car&#39;s own come first, field by field). Empty is no limit. Press <b class="gd-ui">Save price limits</b>. Owners set the same limits in their portal.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Price limits hold the rental a day (after lead-time pricing, the non-refundable discount, a discount, a promo code or a price typed by hand; never fees, add-ons or tax) between the minimum and the maximum: one line, &quot;Minimum daily rate for this car&quot; or &quot;Maximum daily rate for this car&quot;, brings it back. Never on an Owner Booking or a booking billed to an insurer. To price one request outside them, open its review screen, <b class="gd-ui">More options</b>, tick <b class="gd-ui">Allow a price outside the car&#39;s price limits (Admin only)</b> and say why: it is kept on the booking and in the audit log. Untick it and the limits apply again.</div></aside><aside class="gd-box"><span class="gd-lbl">Tip</span><div>A problem shows on its own field, in words, as you type. When similar cars have rates, a line suggests them with Use these; it is only a hint. The same fields are on <b class="gd-ui">Add a car</b>, so a car can be added with its rates in one pass.</div></aside></section><section class="gd-task" id="fleet-and-listings-fleet-tracking" data-gd-task><h2 class="gd-h2">Fleet tracking</h2><p class="gd-p"><b class="gd-ui">Cars</b> &gt; <b class="gd-ui">Vehicles</b>, the <b class="gd-ui">Fleet tracking</b> tab. Fleet staff have the same map as <b class="gd-ui">Fleet map</b> in their menu; customer service, Sales and Finance open it from <b class="gd-ui">Find a car</b> (<b class="gd-ui">Car map</b>) and field staff under <b class="gd-ui">Map</b>, read only: every staff member sees where the cars are, and only Admins and fleet staff mark alerts as seen. Every car on the same map as the Live map, with who has it. A car&#39;s page and a booking&#39;s page show <b class="gd-ui">Where the car is</b> (or <b class="gd-ui">No tracker yet</b>). Each owner sees the location and trips of their own cars in the owner portal, never the renter or the booking.</p><p class="gd-p">The page has five tabs: <b class="gd-ui">Cars</b>, <b class="gd-ui">Alerts</b>, <b class="gd-ui">Trips</b>, <b class="gd-ui">Events</b> and <b class="gd-ui">Setup</b> (Admins only).</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Cars</b>: three numbers (on rent, moving, open alerts), the map, and the list. The map shows each car as its photo in a ring: green moving (the arrow is its heading), yellow engine on, blue parked, orange not reporting. The list shows each car&#39;s name and state, with <b class="gd-ui">Late</b> in red or a low tracker battery.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press a car on the map or in the list for its card: the booking, the renter, when it is due back, last report, odometer, fuel, tracker battery, whether the tracker has the car&#39;s power, and the trip under way.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Alerts</b>: speeding, left Ontario, left your zone, still driving after the return time, low tracker battery, unplugged and not reporting. Each also comes to the bell and, with phone alerts on, under Urgent alerts. Press <b class="gd-ui">Show</b> to see the car on the map, <b class="gd-ui">Seen</b> when it is handled, or <b class="gd-ui">Mark all as seen</b>. Seen alerts are folded under <b class="gd-ui">Seen</b>.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Trips</b>: each booking&#39;s kilometres and top speed (red at the speeding level). Press the last trip to draw its route on the Cars map.</div></li></ol></div></section><section class="gd-task" id="fleet-and-listings-pair-a-tracker-with-a-car" data-gd-task><h2 class="gd-h2">Pair a tracker with a car</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On the <b class="gd-ui">Setup</b> tab, a new tracker that reports shows under <b class="gd-ui">Trackers</b>, &quot;Reporting, not on a car yet&quot;. Press <b class="gd-ui">Pair</b>, choose the car and the install date.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Or press <b class="gd-ui">Pair a tracker</b> and type its device ID (the IMEI or serial number on the tracker).</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The install date starts the Tracker Fee on the owner&#39;s invoice when the car has none yet. A replacement tracker keeps the car&#39;s first date; the old tracker is taken off by itself.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Remove</b> takes a tracker off a car (tick &quot;faulty&quot; for a broken one). The Tracker Fee is not changed.</div></li></ol></div></section><section class="gd-task" id="fleet-and-listings-tracking-settings" data-gd-task><h2 class="gd-h2">Tracking settings</h2><p class="gd-p">On the <b class="gd-ui">Setup</b> tab, open <b class="gd-ui">Tracking settings</b>: the speeding level (140 km/h), the minutes of grace after the return time (15), the low battery level (20%), the hours before &quot;not reporting&quot; (6), the Ontario alert, and one optional zone (a name, its centre and a radius in km). History keeps a moving car&#39;s position once a minute for 90 days, trips and alerts for 365 days (at most 365: the privacy policy keeps tracker data 12 months).</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Demo mode (off): simulated cars drive the GTA&#39;s highways here and on the Live map, for a demonstration. Nothing is saved. Turn it off before the trackers go live.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Make the ingest key</b> (at the bottom of Tracking settings): the relay or tracker service signs every batch of positions with it. It is shown once; making a new one stops the old one at once.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>The Live map shows the same cars with its Fleet layer (tick Fleet).</div></aside></section><section class="gd-task" id="fleet-and-listings-tracker-events-evidence-and-pound-flags-release-48" data-gd-task><h2 class="gd-h2">Tracker events, evidence and pound flags (release 48)</h2><p class="gd-p">The <b class="gd-ui">Events</b> tab of <b class="gd-ui">Fleet tracking</b> (pound flags show there too when a car is at a pound). It is off until the trackers are installed: an Admin turns on <b class="gd-ui">Tracker events</b> under <b class="gd-ui">Setup</b> &gt; <b class="gd-ui">Tracker event settings and charges</b>.</p><p class="gd-p">On, each event makes one alert per car, kind and 30 minutes (never a flood), an evidence record, and a notice to the renter and to the car&#39;s owner:</p><ul class="gd-ul"><li><b class="gd-ui">Speeding over 180, 220 or 300 km/h</b>: one record per event, at the highest limit reached, with that limit&#39;s speeding charge of Settings &gt; Program ($500, $1,000 and $2,500 plus HST by default). One event is one charge: 226 km/h is $1,000, not $500 plus $1,000. The renter is told what the Tracker recorded, the charge and the clause (rental agreement 10.5).</li><li><b class="gd-ui">Over the speeding alert level</b> (140 km/h) and <b class="gd-ui">harsh driving</b>: a friendly heads-up to the renter, no charge.</li><li><b class="gd-ui">Left Ontario</b>, <b class="gd-ui">driving after the return time</b>, a tracker unplugged or tampered with: a notice with the clause. No set charge.</li><li><b class="gd-ui">Left Canada</b>: urgent, once per crossing. Admins and on-duty Fleet get an alert, an email and a text at once (always on), Fleet gets an urgent To do, and the renter is told that leaving Canada needs written approval (rental agreement 10.1). Leaving Ontario for another province or a state reaches the same people the same way.</li><li><b class="gd-ui">Driving at night</b> (off unless you turn it on): staff and the owner only. The agreement sets no curfew.</li><li><b class="gd-ui">At a pound</b>: see Pound flags below.</li></ul><p class="gd-p">The <b class="gd-ui">Tracker events</b> table shows each record: when, the car and booking, the speed and the map point, where it came from, how many readings it keeps, its seal (a SHA-256), the charge and the clause, and who was told.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">To bill a speeding record, press <b class="gd-ui">Charge</b> on its row (an Admin or Finance). The charge is added to the booking with the evidence record attached, and it is taken from the deposit first.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The record goes into the dispute pack by itself, with the notice the renter got.</div></li></ol></div><p class="gd-p"><b class="gd-ui">Pound flags</b>: a car whose tracker parks inside a pound lot&#39;s radius for 20 minutes is flagged. Fleet gets an urgent To do and alert, Fleet and Admins an email, and the renter is told to call.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Call the lot (its phone and hours are on the flag), then the renter. Keep the receipts.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Record the path</b>: the non-return charge ($1,000) or the theft recovery charge ($1,500) with the tow, impound and storage costs, <b class="gd-ui">Recovered, nothing to charge</b>, or <b class="gd-ui">Not a pound</b>. Write what happened.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A charge still waits for its other evidence (the final late notice, the receipt) like every fee.</div></li></ol></div><p class="gd-p"><b class="gd-ui">Pound lots</b>: the known Ontario lots, with name, address, phone and hours. It starts with the lots the Toronto and Peel police publish.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Find the pins from the addresses</b> once; a lot with no pin cannot flag a car.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Edit</b> a lot to add its hours, fix its details or type its pin, and tick <b class="gd-ui">I checked these details with the lot</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Add a lot</b> for any other pound you know of.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Note</span><div>The renter&#39;s notice about a charge is always sent. The renter can mute the heads-up, and the owner can mute their alerts, in their own notification settings.</div></aside></section><section class="gd-task" id="fleet-and-listings-the-listing-pipeline" data-gd-task><h2 class="gd-h2">The listing pipeline</h2><p class="gd-p">Open <b class="gd-ui">Cars</b> &gt; <b class="gd-ui">Listings</b>. A draft waiting for review shows Needs review.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Each row shows the car, plate, state, photos and the work done on it so far.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Start a listing</b> to begin one for a car that has none.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Open a car to review it.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/listings</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/560"><img src="/guides/img/admin-09-listings-desktop-970819b6.jpg" alt="" loading="lazy" decoding="async" width="1440" height="560"><span class="gd-pin" style="left:53.5%;top:37%" aria-hidden="true">1</span><span class="gd-pin" style="left:87.2%;top:21.1%" aria-hidden="true">2</span><span class="gd-pin" style="left:32.6%;top:37%" aria-hidden="true">3</span></div></div></figure></div></section><section class="gd-task" id="fleet-and-listings-review-a-listing" data-gd-task><h2 class="gd-h2">Review a listing</h2><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Steps to go live shows four numbered steps: <b class="gd-ui">1 Photos</b> (how many of the required photos are in, 14 for most cars, 13 for a two-seater with no rear seats), <b class="gd-ui">2 Cover plates</b>, <b class="gd-ui">3 Review</b> and <b class="gd-ui">4 Live on the site</b>. Each says what it needs and has one button to where it is done; the step to do now is in red. A step that stopped (a photo edit or the copy) shows under them with <b class="gd-ui">Retry</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Similar cars on file lists possible duplicates. Press <b class="gd-ui">Not a duplicate</b> or <b class="gd-ui">Same car</b>. An open flag does not keep the car off the site; only Same car does.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The copy is written by itself from the car&#39;s facts and published when it passes the checks: nothing to type. To change a line, press Change; that field is then locked and kept by every new version.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Under Photos, each public photo shows its plate state: Plate not checked, Plate covered or No plate visible.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/listings/704abf3d-8905-443d-a157-d52769cf7449</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/1100"><img src="/guides/img/admin-10-listing-review-desktop-352745fd.jpg" alt="" loading="lazy" decoding="async" width="1440" height="1100"><span class="gd-pin" style="left:20.6%;top:16.6%" aria-hidden="true">1</span><span class="gd-pin" style="left:86.1%;top:47.5%" aria-hidden="true">2</span><span class="gd-pin" style="left:19.9%;top:100%" aria-hidden="true">3</span><span class="gd-pin" style="left:74.9%;top:100%" aria-hidden="true">4</span></div></div></figure></div></section><section class="gd-task" id="fleet-and-listings-say-what-each-photo-shows" data-gd-task><h2 class="gd-h2">Say what each photo shows</h2><p class="gd-p"><b class="gd-ui">Cars</b> &gt; <b class="gd-ui">Vehicles</b>, a car, then the <b class="gd-ui">Listing</b> tab.</p><p class="gd-p"><b class="gd-ui">What each photo shows</b> lists the car&#39;s own photos in the site&#39;s order. Choose the view each one shows. The side and front views come first, so an inside photo never leads the page. A view has one photo: the photo that had it moves down.</p><p class="gd-p">A photo that should not be seen: press <b class="gd-ui">Hide from the site</b> under it. It leaves the car&#39;s page, the cards and every other public place at once and is kept here. <b class="gd-ui">Show on the site</b> puts it back. A photo of another car: press <b class="gd-ui">Move to another car</b>, choose the car, then <b class="gd-ui">Move the photo</b>. An outside photo that was edited is made again for its new car first.</p></section><section class="gd-task" id="fleet-and-listings-cover-the-licence-plate" data-gd-task><h2 class="gd-h2">Cover the licence plate</h2><p class="gd-p">The plates are checked by themselves. Every photo is looked at by the vision model within the day&#39;s free AI share: a plate it finds is blurred so no character can be read (the photo shows Covered automatically, with how sure it was), a photo with no plate is marked No plate visible (No plate seen automatically), and a photo it is not sure of stays Plate not checked for you. While photos wait, the Photos card says how many. A wrong decision: press <b class="gd-ui">Undo</b> on the photo (the photo as it was comes back, Plate not checked), or <b class="gd-ui">Not a plate: no plate visible</b> on a cover put where there is no plate.</p><p class="gd-p">To cover a plate yourself, press <b class="gd-ui">Cover the plate</b> on the photo. The editor opens right under it.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Check the box over the plate, or press <b class="gd-ui">Suggest the plate</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Drag over a plate to draw a box. Drag a box to move it, or its corner to resize it.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The plate is blurred so no character can be read, only over the plate itself, with rounded corners and a soft edge. Nothing is drawn on a plate. A car with no front plate gets no box there. The studio photos Gemini makes have no plate at all: it is taken off cleanly, and a bumper without a plate is left as it is.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Press <b class="gd-ui">Save the covered photo</b>. <b class="gd-ui">Clear the boxes</b> starts over.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">No plate in the shot? Press <b class="gd-ui">No plate visible on this photo</b>.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/listings/704abf3d-8905-443d-a157-d52769cf7449</span></div><div class="gd-imgwrap" style="aspect-ratio:690/703"><img src="/guides/img/admin-11-plate-editor-desktop-4219ad93.jpg" alt="" loading="lazy" decoding="async" width="690" height="703"><span class="gd-pin" style="left:42.5%;top:83.8%" aria-hidden="true">1</span><span class="gd-pin" style="left:49.6%;top:29.9%" aria-hidden="true">2</span><span class="gd-pin" style="left:4.3%;top:77.4%" aria-hidden="true">3</span><span class="gd-pin" style="left:15.5%;top:83.8%" aria-hidden="true">4</span><span class="gd-pin" style="left:18.1%;top:91.2%" aria-hidden="true">5</span></div></div></figure></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>The covered photo replaces the public one; the original is kept privately. Keyboard: N adds a box, the arrows move it, Shift and the arrows resize it, Delete removes it.</div></aside></section><section class="gd-task" id="fleet-and-listings-publish" data-gd-task><h2 class="gd-h2">Publish</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A real car that is not on the site is a line on To do: press <b class="gd-ui">Set rates and publish</b>. The daily rate is filled in (the car&#39;s own, or the suggested rate from similar cars or the class); change it if you like and press <b class="gd-ui">Publish now</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">On the car itself, the Listing tab has <b class="gd-ui">Publish now</b>; each open item of its checklist has a button to where it is done.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">From a listing review: press <b class="gd-ui">Approve and publish</b>, <b class="gd-ui">Approve, publish later</b>, or <b class="gd-ui">Send back</b> with what to fix.</div></li></ol></div><aside class="gd-box gd-box--warn"><span class="gd-lbl">Watch out</span><div>The plate check never holds a car back: a real photo whose plate is not checked stays private (the other photos, or the sample photos, show instead) and goes public by itself once its plate is covered or marked not visible. Listings already live show &quot;Plate not checked&quot; on such photos.</div></aside></section><section class="gd-task" id="fleet-and-listings-photos-filed-under-the-wrong-shot-and-interior-windows" data-gd-task><h2 class="gd-h2">Photos filed under the wrong shot, and interior windows</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On the Photos card, each shot lists its photos. A photo filed under the wrong shot: press <b class="gd-ui">Remove</b> under it, then <b class="gd-ui">Remove it</b>. The shot is free again: take or pick the right photo. The removed photo is kept privately and the removal is in the history. A live listing&#39;s photos change in the review instead (Reject).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Dashboard and seat photos: what shows through the windows is replaced by the studio background when the cut is clean (a quality check: some but not most of the frame seen through, high in the frame, a few clean regions, sharp edges). Otherwise the windows are blurred, and the photo is marked windows blurred. Nothing to do.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A car with 2 seats or fewer needs no Rear seats photo.</div></li></ol></div></section><section class="gd-task" id="fleet-and-listings-a-listing-without-photos-yet-sample-photos" data-gd-task><h2 class="gd-h2">A listing without photos yet: sample photos</h2><p class="gd-p">A car can be listed before its photos are taken. Until then the site shows a sample photo.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Submit the listing without photos. The listing copy is still written for you from the car&#39;s details.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The car page and the car&#39;s card show a sample photo, captioned &quot;Sample photo&quot;, so renters know it is not this car. Staff see &quot;Using sample photos&quot; on the car and in Listings.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Publishing does not wait for a plate check: a sample photo has no plate.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Add the real photos when they are taken. Once real photos are approved they replace the sample at once; nothing else to do.</div></li></ol></div></section><section class="gd-task" id="fleet-and-listings-sample-photos" data-gd-task><h2 class="gd-h2">Sample photos</h2><p class="gd-p"><b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Sample photos</b>. The pictures a car shows until its real photos are in.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Every body type has a built-in picture (sedan, SUV, truck, van, coupe, hatchback, electric car).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Add your own: choose the Body type, and a Make and Model if the photo is of that exact model, pick the Photo, and press <b class="gd-ui">Add the photo</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The most specific photo wins: make and model, then make and body type, then body type. <b class="gd-ui">Turn off</b> or <b class="gd-ui">Delete</b> a photo you no longer want.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Cars using sample photos lists the cars still waiting for real photos. Each real car showing sample photos is also a line on To do, with <b class="gd-ui">Add photos</b>.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/settings/sample-photos</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/812"><img src="/guides/img/admin-36-sample-photos-desktop-55c64070.jpg" alt="" loading="lazy" decoding="async" width="1440" height="812"><span class="gd-pin" style="left:26.8%;top:28.9%" aria-hidden="true">4</span></div></div></figure></div></section><section class="gd-task" id="fleet-and-listings-publish-now-and-new-cars-published-by-themselves" data-gd-task><h2 class="gd-h2">Publish now, and new cars published by themselves</h2><p class="gd-p">Nothing between a new car and the site has to be finished first: the car goes on the site, and what is still open shows on its checklist.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program</b>, <b class="gd-ui">Publish new cars automatically</b> (on by default): a new real car goes on the site by itself as soon as it has its year, make and model and its rates, when it is added with rates, when its rates are saved, when it is added for an owner, or when an owner&#39;s application is approved.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Otherwise open the car: its Listing tab says why it is not on the site and has <b class="gd-ui">Publish now</b>. A car with no rates yet is published with the suggested rates (similar cars, else the class defaults in Program settings); change them later on the Rates tab.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Every real car has its listing from the moment it is added, as a draft. It shows in Listings and in Not on the site yet until it is published.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">An owner&#39;s own application waits for your decision before its car is published by itself; Publish now still works.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">A car taken off the site by staff, or scheduled for a later date, is never published by itself: press <b class="gd-ui">Publish now</b>.</div></li></ol></div></section><section class="gd-task" id="fleet-and-listings-the-checklist-what-is-still-open-on-a-listed-car" data-gd-task><h2 class="gd-h2">The checklist: what is still open on a listed car</h2><p class="gd-p">Open items never stop publishing. They show as warnings on the car&#39;s Listing tab and after Publish now.</p><div class="gd-tablewrap" tabindex="0" role="region" aria-label="Table"><table class="gd-table"><thead><tr><th scope="col">Item</th><th scope="col">What it means</th></tr></thead><tbody><tr><td>Paperwork</td><td>Ownership permit, registry forms, agreements signed, Forms C and D, upfront payment, registry visit, tracker, safety certificate</td></tr><tr><td>Insurance</td><td>Not on the fleet insurance policy yet: the car can be booked, but not handed over</td></tr><tr><td>Details</td><td>Colour, body, seats, gearbox: the car page leaves out what is missing</td></tr><tr><td>Photos</td><td>No real photos: sample photos stand in. A photo whose plate is not checked stays private until it is</td></tr><tr><td>No VIN yet</td><td>A car added by its plate alone: add the VIN when you have it</td></tr><tr><td>Possible duplicate</td><td>An open flag in Similar cars. Only Same car keeps the car off the site</td></tr><tr><td>Owner terms</td><td>The management fee (Revenue Share) and fees not set: a request uses the owner&#39;s terms or the standard grid</td></tr></tbody></table></div></section><section class="gd-task" id="fleet-and-listings-the-fleet-policy-rule-at-handover" data-gd-task><h2 class="gd-h2">The fleet policy rule at handover</h2><p class="gd-p">A program owner&#39;s car is listed and can be requested, offered and paid for while its paperwork is open. It is never handed over until the insurer confirms in writing that it is on the fleet insurance policy.</p><ul class="gd-ul"><li>Staff see a warning on a request and an offer for a car not on the policy yet.</li><li>The handover refuses the car until the insurer&#39;s confirmation is recorded (Owners and onboarding). The field app says so on the job.</li><li>Only real states keep a car off the site: retired, left the program, out of service, Turo only, bookings turned off, a self-managed owner in arrears, or a paused listing.</li></ul></section><section class="gd-task" id="fleet-and-listings-cars-on-sample-photos" data-gd-task><h2 class="gd-h2">Cars on sample photos</h2><p class="gd-p"><b class="gd-ui">Cars</b>, <b class="gd-ui">Listings</b> ends with <b class="gd-ui">Cars on sample photos</b>: each real car whose page still shows sample photos, with its newest handover photos (the check-in and check-out photos field staff take).</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Where a handover photographed the car, press <b class="gd-ui">Use the handover photos</b>. They go into the car&#39;s listing as if taken on the capture screen.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">When every required shot is there, the listing is submitted: Gemini makes each photo from the original, then the listing waits for your review like any other.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A car with no handover photos yet gets them at its next handover, or press <b class="gd-ui">Start a listing</b> and take them.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>The listing photos use no Cloudflare image processing: Gemini makes every photo and the site makes the sizes.</div></aside></section><section class="gd-task" id="fleet-and-listings-a-car-s-registration-and-documents" data-gd-task><h2 class="gd-h2">A car&#39;s registration and documents</h2><p class="gd-p">Open the car, then <b class="gd-ui">Owner &amp; documents</b>. The <b class="gd-ui">Registration</b> card:</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Correct the <b class="gd-ui">VIN</b> (it is checked: 17 characters, the check digit, not on another car; decoded again for the body style and trim), the <b class="gd-ui">Year</b> and the <b class="gd-ui">Body style</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Type the <b class="gd-ui">Ontario permit number</b> and the date the <b class="gd-ui">Plate sticker expires</b>. Fleet gets a task 30 days and 7 days before; save the new date after the renewal and the task closes.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Under <b class="gd-ui">Documents</b>, choose the kind (<b class="gd-ui">Ownership permit</b>, Safety Standards Certificate, owner&#39;s insurance, other), pick the photo or PDF and press <b class="gd-ui">Upload</b>. The ownership permit clears that item of the owner&#39;s checklist.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">For the <b class="gd-ui">Safety Standards Certificate</b>, also type its number, the date it was issued and the date it expires. Fleet gets a task 30 days and 7 days before it expires; upload the new certificate with its dates and the task closes. It is a document on the car, not a service record, and nothing is billed to the owner.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Add a car</b> requires the ownership permit (the registration) under <b class="gd-ui">Documents</b>; the Safety Standards Certificate is optional. The permit is emailed to the insurer from the Blind Spot address and fills in a missing plate or VIN. Cars without one are listed on <b class="gd-ui">Ownership documents</b> (the Fleet To do opens it): choose all the permits at once and each is filed on its car. Set the insurer&#39;s email for new cars on <b class="gd-ui">Incident cards</b>, in the policy form.</div></li></ol></div></section><section class="gd-task" id="fleet-and-listings-a-car-added-under-the-wrong-owner" data-gd-task><h2 class="gd-h2">A car added under the wrong owner</h2><p class="gd-p">Open the car, Overview, <b class="gd-ui">Who supplies the car</b>, <b class="gd-ui">Move to another owner</b>. Choose the owner, or <b class="gd-ui">CarmaCars (owner not known yet)</b>: the car becomes a company car, with no owner schedule or terms.</p><ul class="gd-ul"><li>The car&#39;s unsigned owner application and vehicle schedule are withdrawn (kept in the history), and its draft owner invoices are deleted. Nobody is notified.</li><li>It is refused once anything for the car is signed, issued, paid or on a statement.</li></ul><h3 class="gd-h3">The VIN from the car, not typed</h3><p class="gd-p">Every VIN field (Add a car, Add a car for an owner, the car&#39;s <b class="gd-ui">Registration</b>, <b class="gd-ui">Start a listing</b>) has <b class="gd-ui">Scan the barcode</b> and <b class="gd-ui">Photo of the VIN</b>. Scan the barcode in the driver&#39;s door frame or at the bottom of the windshield: the phone&#39;s camera reads it by itself. Or take a photo of the VIN plate or sticker: the barcode in it is read first, else the photo is read for the printed VIN. The VIN is checked (17 characters, the check digit; I, O and Q become 1 and 0) and decoded as when you type it. Check it against the car before saving.</p><h3 class="gd-h3">Photos in any order</h3><p class="gd-p"><b class="gd-ui">Add photos</b> on the listing takes any number of photos at once from the camera roll. Each is sorted to its shot by itself (front three-quarter, sides, rear, dashboard, seats and the rest); a shot that already has its photo sends the new one to the extra photos, so nothing is replaced by accident. The shots are a guide, not a rule: a listing is complete with 10 photos that can go on the site and one outside photo for the cover. Outside photos get the studio background: the car is cropped to its edges and placed big in the frame with its wheels on the floor and a soft shadow under the tyres, and any corner watermark or caption beside the car is left out. Inside and detail photos are kept as taken; when one has a watermark, a logo or caption text on it, the edge with the mark is cut off by itself, and a photo whose mark cannot be cut off (one in the middle) stays off the site until you replace it. <b class="gd-ui">Cover the plate</b> opens on every outside photo with the plate box suggested; check it and save.</p><p class="gd-p">Outside photos made before the newest framing (the car small in the frame, or without the model&#39;s name behind it) are made again with <b class="gd-ui">Frame the outside photos again</b> above the photos of the listing, then <b class="gd-ui">Yes, frame again</b>. The cover and the main outside views get the model&#39;s name lettered behind the car, as on the sample photos (for example CLA, C CLASS, AMG GT). The photos leave the site until their plates are checked again: the plate box is suggested on the new photos; check each and cover it. On a published listing each goes back on the site once its plate is checked.</p></section><section class="gd-task" id="fleet-and-listings-showroom-photos" data-gd-task><h2 class="gd-h2">Showroom photos</h2><p class="gd-p">Outside photos go in the CarmaCars showroom by themselves. When a real photographed room is stored (dealership or studio photos licensed for commercial use, fetched once from Wikimedia Commons with their author and licence kept), the car stands in it: about 70% of the width, its wheels on the room&#39;s floor, a soft shadow and a faint reflection under it, its light matched to the room, and no sign or lettering on the real wall. Program settings &gt; Listings has the switch (Photographed showroom rooms, on), the car&#39;s width and the cut-out quality floor: a cut-out that is not clean enough (pieces, a blurry or ragged edge) is never placed in a room, the real photo is used instead (its plate covered as usual) and the photo says so. Without a stored room it is the drawn dark showroom: a simple dark dealership with linear lights in the ceiling, a slatted wood wall between two light strips with a big lit CarmaCars sign, and a polished dark floor with the car&#39;s reflection and a shadow under each tyre. Every angle of a car is in the same room, and the cover has the model&#39;s name in metal letters on the wall under the sign. The image model may relight the car or turn it slightly; a photo that shows another car, model or colour is not used. <b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program settings</b> &gt; <b class="gd-ui">Listings</b> has the switch (Showroom photos, on), the image model that makes the photos look photographed, and its daily limit. Past the limit, or when the image model is not available, the site makes the showroom itself for free, and the photo says why under it.</p><ul class="gd-ul"><li>A car whose photos were made on the black studio: press <b class="gd-ui">Apply showroom to this car</b> above its photos, then <b class="gd-ui">Yes, apply</b>.</li><li>Every car at once: <b class="gd-ui">Listings</b> &gt; <b class="gd-ui">Showroom photos</b> &gt; <b class="gd-ui">Apply showroom to every car</b>, then <b class="gd-ui">Yes, every car</b>.</li><li>Under a photo in the showroom: <b class="gd-ui">Redo</b> makes it again, <b class="gd-ui">Back to the original</b> puts back the version before the showroom.</li></ul><p class="gd-p">A car that stays where it was keeps its plate check. When the image model made the photo, check the plate again: the photo is off the site until you do. Photos made in the first showroom are made again in the new one with <b class="gd-ui">Apply showroom to this car</b> or <b class="gd-ui">Apply showroom to every car</b>.</p></section><section class="gd-task" id="fleet-and-listings-failed-photos" data-gd-task><h2 class="gd-h2">Failed photos</h2><p class="gd-p">The site makes the photo sizes itself: the image service is asked only to cut the car out (<b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program settings</b> &gt; <b class="gd-ui">Listings</b>: the switch to let the image service make every photo step is off). When the image service is busy or over its allowance, the photo still goes on the site from the original and is made again later. A listing marked Failed has <b class="gd-ui">Retry failed photos</b> in its note; <b class="gd-ui">Retry failed photos</b> at the top does every listing. They are made again a few at a time, and the listing leaves Failed when they are done.</p></section><section class="gd-task" id="fleet-and-listings-the-primary-photo-is-always-the-front-exterior-release-43" data-gd-task><h2 class="gd-h2">The primary photo is always the front exterior (release 43)</h2><p class="gd-p">The first photo of every car on the site, in the cards, the feeds and the Marketplace kit is its exterior at the standard angle (front three-quarter, in the dark showroom). An inside photo is never ahead of an outside one, and the cover mark follows by itself whenever photos are added, made again or reordered.</p><ul class="gd-ul"><li><b class="gd-ui">Primary photo is not exterior</b> is a flag and a filter in <b class="gd-ui">Cars</b> &gt; <b class="gd-ui">Vehicles</b>: it marks a car whose first photo is an inside one because its best outside photo is not on the site yet, or it has none. Add or approve an outside photo and the flag clears by itself.</li><li><b class="gd-ui">Make the photos in the Gemini studio</b> on the car page makes every photo of the car again from its original with Gemini, and generates its missing angles. A photo Gemini cannot make well stays off the site, flagged. It needs the image model switched on in Program settings, Listings.</li><li>The same press checks the car&#39;s <b class="gd-ui">Other detail</b> photos again: an outside view filed there is moved to the outside photos (the front three-quarter becomes the first photo) and made in the showroom. This is what clears the flag on a car that showed nothing to redo.</li><li>Every outside photo has the same room behind it: Gemini replaces the whole background from the original photo.</li><li>Every plate is blurred; nothing is drawn on it and there is no text anywhere else. Inside photos stay sharp from front to back.</li><li><b class="gd-ui">Redo every car with Gemini</b> (Listings, Showroom photos; Admin and Fleet) is the same as <b class="gd-ui">Redo every car</b> on the Photo standard card.</li></ul></section><section class="gd-task" id="fleet-and-listings-the-photo-standard-every-photo-made-by-gemini-release-45" data-gd-task><h2 class="gd-h2">The photo standard: every photo made by Gemini (release 45)</h2><p class="gd-p">Every listing photo is made by Gemini from the original photo, never from a cut-out. Outside photos get their whole background replaced by the CarmaCars showroom, with nothing of the place they were taken in left. Inside photos are cleaned up (no clutter) and sharp from front to back. Every plate is blurred so no character can be read; no plate is drawn and there is no text anywhere else on the photo.</p><ul class="gd-ul"><li><b class="gd-ui">The check.</b> A second Gemini look compares each new photo with the original and refuses it when the old background shows, the car is warped, another colour or model, has parts added or missing, a plate can be read, or there is text anywhere. The site also checks the edges are the dark showroom. A refused photo is made again, twice; then it stays off the site and is counted as flagged.</li><li><b class="gd-ui">Missing angles.</b> Every car shows the standard set: front three-quarter, front, side profile, rear three-quarter, rear, dashboard, front seats, rear seats and trunk. An angle the car has no photo of is generated by Gemini from the car&#39;s own photos, in the same showroom, and marked <b class="gd-ui">AI generated</b> on the listing (staff only). A real photo of that angle replaces it by itself.</li><li><b class="gd-ui">The order.</b> The front three-quarter is always first, then the other outside photos, then the inside ones. A car whose first photo would be an inside one shows no photos and cannot be published until it has an outside one; its front three-quarter is generated first.</li><li><b class="gd-ui">By itself.</b> Every 5 minutes the job brings the next cars to the standard, newest listed cars first, until every car is done (about a day for the whole fleet). A photo already at the standard is never made again unless you ask. <b class="gd-ui">Program settings</b> &gt; <b class="gd-ui">Listings</b>: the daily Gemini limit (2000 calls), the calls kept for new uploads (50) and the switch.</li><li><b class="gd-ui">Listings</b> &gt; <b class="gd-ui">Photo standard</b> (Admin and Fleet) shows each car: photos at the standard out of all, AI angles, flagged photos and the last run. <b class="gd-ui">Redo this car now</b> makes all of its photos again at once; <b class="gd-ui">Redo every car</b> makes every photo of every car again. <b class="gd-ui">Make the photos in the Gemini studio</b> on a car page does the same as Redo this car now.</li></ul></section><section class="gd-task" id="fleet-and-listings-the-first-photo-plain-with-a-model-or-a-flyer" data-gd-task><h2 class="gd-h2">The first photo: plain, with a model, or a flyer</h2><p class="gd-p">On a listing, under <b class="gd-ui">First photo</b>, choose what shows first on the site and in the Marketplace kit. Switch any time; the other photos stay as they are.</p><ul class="gd-ul"><li><b class="gd-ui">Plain car</b>: the cover photo as it is (the default).</li><li><b class="gd-ui">With a model</b>: a car-show photo made by the image model, with a fully clothed adult model beside the car. It needs the image model; until it is made (or when the image model is not there) the plain cover shows, and the listing says why.</li><li><b class="gd-ui">Flyer</b>: the cover photo with a band like a printed flyer: the car, the price a day from its live rates, the call to action, a badge and the logo. When the price, the words or the cover photo change, it is made again by itself within 10 minutes; the plain cover shows meanwhile.</li></ul><p class="gd-p"><b class="gd-ui">Make it again</b> makes the chosen one again. The words of the flyer and the description of the model are in <b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program settings</b> &gt; <b class="gd-ui">Listings</b> (First photo &quot;flyer&quot; and First photo &quot;with a model&quot;); {car}, {price}, {weekly} and {monthly} are filled for each car.</p></section><section class="gd-task" id="fleet-and-listings-marketing-photos-in-other-scenes" data-gd-task><h2 class="gd-h2">Marketing photos in other scenes</h2><p class="gd-p">For Marketplace and social posts, a car&#39;s outside photos can be made again in other scenes. The website keeps its own photos in the dark showroom: a marketing set never replaces them.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On a listing, under <b class="gd-ui">Marketing photos</b>, choose a scene, or <b class="gd-ui">Mix: a different scene on each photo</b>, and press <b class="gd-ui">Make the marketing set</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The copies show as they are made. The dark showroom and the plain white studio are made by the site when the image model is not there; the photographic scenes (a bright showroom, a city street at night, the Toronto waterfront, a parking garage, Highway, a scenic road, Brick building) need the image model, and say so on the copy when it is not there.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Download (ZIP)</b> takes the set; the Marketplace kit&#39;s <b class="gd-ui">With scenes (ZIP)</b> takes the same set.</div></li></ol></div><p class="gd-p"><b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program settings</b> &gt; <b class="gd-ui">Marketing scenes</b> lists the scenes. A scene made in a real place has a photo of that place: Brick building picks its photo by itself: the widest outside photo, as taken, of the shareholders&#39; own cars. To use another, press <b class="gd-ui">Change the reference photo</b> and pick one (the shareholders&#39; cars&#39; photos come first), or upload one. The scenes&#39; names and words are in the <b class="gd-ui">Marketing scenes</b> setting.</p></section><section class="gd-task" id="fleet-and-listings-extra-photos" data-gd-task><h2 class="gd-h2">Extra photos</h2><p class="gd-p">A photo that fits no shot is an extra photo. Under the shots, <b class="gd-ui">Extra outside photos</b> (put on the studio background) and <b class="gd-ui">Extra inside and detail photos</b> (touched up) each take any number at once. They count toward the 10 photos, get the same plate check, and come after the standard shots on the car&#39;s page.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">In the review, <b class="gd-ui">Extra photos, in their order on the car page</b> lists them.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Drag a photo by its handle (⋮⋮), or press <b class="gd-ui">Earlier</b> or <b class="gd-ui">Later</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Save the order</b>.</div></li></ol></div></section><section class="gd-task" id="fleet-and-listings-fix-a-cut-out" data-gd-task><h2 class="gd-h2">Fix a cut-out</h2><p class="gd-p">When the background removal cuts badly (a mirror or a wheel missing, background left beside the car), press <b class="gd-ui">Edit the cut-out</b> under the outside photo.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Cut-out</b> shows the car over the photo as taken, shown faintly. Choose <b class="gd-ui">Erase</b> and brush over what should go, or <b class="gd-ui">Restore</b> and brush over what the cut-out took off. Set <b class="gd-ui">Brush size</b> and <b class="gd-ui">Zoom</b>; when zoomed, <b class="gd-ui">Move the view</b> pans. <b class="gd-ui">Undo</b> takes back the last stroke.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">On the studio</b> shows the car on the studio background. Drag the car to move it and use <b class="gd-ui">Size</b> to make it larger or smaller. <b class="gd-ui">Centre and full size</b> puts it back.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Save as a new version</b>. The photo is made again in about a minute; the version before and the photo as taken are kept. <b class="gd-ui">Reset to the automatic cut-out</b> starts again from the automatic one.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>If the car did not move, the plate check carries over: a photo marked no plate visible stays so, and a covered plate is covered again on the new photo when the review is open. If the car moved, check the plate again. A photo made before cut-outs were kept shows <b class="gd-ui">Make the cut-out</b> first; the editor opens by itself when it is ready.</div></aside><p class="gd-p">Every photo also gets a light touch-up by itself (exposure, levels, a little contrast and colour, mild sharpening), never enough to change the paint colour or hide a scratch. Turn it off for one photo with <b class="gd-ui">Use original colours</b> under it (the photo is made again; approve it again), or for every photo in Admin &gt; Settings &gt; <b class="gd-ui">Program settings</b> (Listings) with <b class="gd-ui">Auto-enhance listing photos</b>. The photo as uploaded is always kept.</p></section><section class="gd-task" id="fleet-and-listings-import-photos-from-a-google-drive-link" data-gd-task><h2 class="gd-h2">Import photos from a Google Drive link</h2><p class="gd-p">The owner often hands over a car&#39;s photos as a public Google Drive folder, or one big folder with a folder per make and then per car. You do not download them: paste the link.</p><p class="gd-p"><b class="gd-ui">One car.</b> On the car&#39;s listing, under the capture, <b class="gd-ui">Import photos from a Google Drive link</b>. Paste the folder link (shared with Anyone with the link) and press <b class="gd-ui">Import the photos</b>. Every photo in the folder, and in the folders inside it, is added to this car as if you had pressed Add photos: each is sorted to its shot (else filed as an extra photo, in file-name order), put on the studio background and checked for its plate. The box under the link, <b class="gd-ui">Submit the listing for processing when its photos are in</b>, is on by default.</p><p class="gd-p"><b class="gd-ui">Many cars.</b> <b class="gd-ui">Cars</b> &gt; <b class="gd-ui">Import photos from Drive</b> (a button on Vehicles). Paste the top folder&#39;s link and press <b class="gd-ui">Read the folder</b>. The page walks every folder and proposes a car for each folder that holds photos, from the year, make, model, colour and plate in the folder names (the make folder above counts; 01 Motors partner cars come first). Check the table: tick or untick <b class="gd-ui">Import</b>, change the car in the list (the likely cars come first), leave out a folder with <b class="gd-ui">Do not import this folder</b>. A line marked <b class="gd-ui">Check this one</b> matched two alike cars. Then press <b class="gd-ui">Import N photos from M folders</b>.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The page follows the import by itself. You can leave it and come back: it runs in the background.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The end shows the summary: imported, skipped and failed, and why for each (a file over 15 MB, a file that is not a photo, the same photo already on the car, a folder not shared).</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Try the failed photos again</b> takes only the ones that failed. Pressing Import on the same link again never adds a photo twice: a Drive file already on the car is skipped, and so is the same picture under another name. A photo you took off the car can be imported again.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>JPG, PNG, HEIC and WebP only (HEIC and WebP are made JPEG first). At most 15 MB a photo, 600 photos, 400 folders and 4 GB in one import. Drive is asked politely, one photo at a time; a big import takes a while.</div></aside><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Without a key, Drive shows only the first 50 files of a folder on its public page; a folder with more is read in full when Drive allows it. In <b class="gd-ui">Settings</b>, the <b class="gd-ui">Photo import from Google Drive</b> box takes a Google API key with the Drive API on (after it is saved only its last 4 characters are shown, and it is never written to the change log): with it, folders of any size are read and photos download without Drive&#39;s warning pages.</div></aside></section><section class="gd-task" id="fleet-and-listings-test-bookings-and-deleting-a-car" data-gd-task><h2 class="gd-h2">Test bookings and deleting a car</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On a booking made only to try the site, press <b class="gd-ui">Mark as a test booking</b> (Admins only; the reason is optional). <b class="gd-ui">Make it a real booking again</b> undoes it.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">A car whose bookings are all test bookings can be deleted: the test bookings and their test payments go with it, and a copy is kept in the archive of deleted requests.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A car with a real booking cannot be deleted.</div></li></ol></div></section><section class="gd-task" id="fleet-and-listings-pickup-from-owner-and-return-to-owner-release-28" data-gd-task><h2 class="gd-h2">Pickup from owner and return to owner (release 28)</h2><p class="gd-p">On a car&#39;s page, <b class="gd-ui">Pickup from owner and return to owner</b> records the car&#39;s condition when CarmaCars picks it up from its owner or gives it back: the date and time, km, fuel, many photos at once with the suggested angles, and notes. <b class="gd-ui">Add photos</b> adds more to a record later. The owner sees these records read only on the car&#39;s page in their portal. They are the baseline condition for any dispute.</p></section><section class="gd-task" id="fleet-and-listings-parts-for-a-car-in-a-claim" data-gd-task><h2 class="gd-h2">Parts for a car in a claim</h2><p class="gd-p">Every claim, our own or an insurer&#39;s, has a parts list. <b class="gd-ui">Our claims</b> &gt; <b class="gd-ui">Parts to find</b> lists every open claim, the ones with parts still to find first. An incident with an insurance claim shows the same list. Finance and Fleet use it too.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Our claims</b> and the claim, then <b class="gd-ui">Add parts</b>: write one part on each line.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Each part shows searches for that car: Google, eBay, RockAuto, Amazon, used parts yards near Toronto and Alibaba. <b class="gd-ui">Edit</b> a part to add its part number (searches get exact) or how many you need.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Message to a supplier</b> holds one message with the car, its VIN and every part still to find. Copy it and send it yourself.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Press <b class="gd-ui">Add a quote</b> for each price you find: the price for one in Canadian dollars, shipping for all of them, the days to arrive and the link. The cheapest total comes first. Press <b class="gd-ui">Choose</b> on the one to buy.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Buy the part, then press <b class="gd-ui">Mark ordered</b> (Admins only). It does not order or pay for anything. When the part arrives, press <b class="gd-ui">Mark received</b>. <b class="gd-ui">Look again</b> puts a part back to To find.</div></li></ol></div></section><section class="gd-task" id="fleet-and-listings-incident-cards-release-34" data-gd-task><h2 class="gd-h2">Incident cards (release 34)</h2><p class="gd-p"><b class="gd-ui">Cars</b> &gt; <b class="gd-ui">Vehicles</b> &gt; <b class="gd-ui">Incident cards</b> prints the card for each car: what to do in an accident or a breakdown, the support number from Settings, a roadside number when there is one, a QR code to report it in the app, and the fleet insurance slip. Open a car and press <b class="gd-ui">Incident card</b> to print only that car; on the list, <b class="gd-ui">Print all cars</b> prints them all, two cards to a Letter page with crop marks, ready to laminate. Under Fleet insurance policy press <b class="gd-ui">Add the policy</b> (the insurer, the policy number, the dates, the named insured, the roadside number on the slip) and choose the uploaded slip if you have one: it is printed as it is, otherwise the fields are. The card never shows a premium. Fleet staff print the same cards from their portal.</p></section><section class="gd-task" id="fleet-and-listings-field-jobs-shifts-and-who-gets-a-job" data-gd-task><h2 class="gd-h2">Field jobs, shifts and who gets a job</h2><p class="gd-p"><b class="gd-ui">Cars</b>, then <b class="gd-ui">Field jobs</b>, is the board Fleet uses, with every action Fleet has. Shifts are paused (release 50): none is published by itself (Program settings, Shifts published by themselves, off), the open shifts nobody claimed were cancelled, and the claimed ones stay with their jobs. <b class="gd-ui">Publish shifts</b> still adds one by hand. A job goes on a shift somebody works first (a person on it who has passed the academy basics), else on an open shift; a job on a shift nobody works moves within the hour once a worked shift is near. A job with no shift near that starts within two days goes straight to the least busy field person who may work and whose availability covers that day and time, without a shift, and they get the job notice (with nobody available it stays unassigned); a renter&#39;s job 2 hours out that nobody acknowledged alerts the person on it and every Admin every 30 minutes; a later one stays unassigned, and those with nobody to work them give Fleet one To do, <b class="gd-ui">field job(s) have no shift anybody works</b>. Every job still goes on a shift and to its person (Who gets an automatic job: the least busy): a shift of its own day first; on a day without one, a pickup goes on the shift before it and a return on the shift after it; work not done when a shift ends moves to the next shift every hour. Switched back on, shifts are published by themselves from the shift template (one shift of 10:00 to 17:00 every second day by default, 14 days ahead, only forward from the latest shift), with a shift of its own for any handover or return no shift covers, and a shift you cancel is not published again. Field staff take them. <b class="gd-ui">Missing check-in and check-out</b>, on the same page, lists every past rental without its photos and readings, with <b class="gd-ui">Give to field staff</b>. Jobs go on shifts, not on people: each job is put on the shift covering its time (or that day&#39;s), whoever holds the shift does it (several people share the jobs, least busy first), a shift nobody holds keeps its jobs for whoever claims it, and work lands only on days with shifts (work due on a day without shifts moves to the day before, or to the next day with shifts when it comes in on the day; the booking&#39;s own times never change). A booking whose handover or return falls on a day with no shifts shows a warning on the board and on the booking. <b class="gd-ui">To a shift</b> moves a job to another shift. You can give a job to a field person on a shift that day or to an Admin, take it off with <b class="gd-ui">Unassign</b> (tick <b class="gd-ui">Tell them</b> to let them know), and an Admin who holds a job opens it on the field portal. A person who has not passed the academy cannot be given a job or take a shift. A shift with jobs and nobody on it within 24 hours alerts Fleet and the Admins once.</p><h3 class="gd-h3">Shifts in your Google Calendar (release 50)</h3><p class="gd-p">In Settings &gt; <b class="gd-ui">My profile</b> (and at the bottom of <b class="gd-ui">Field jobs</b>), <b class="gd-ui">Add shifts, townhalls, interviews and Admin calls to my calendar</b> gives you a private calendar link with every field shift, 14 days back to 60 days ahead: the day, the start and end (Toronto time), who claimed it or Open, the tasks on it and a link back to it. It also has the weekly townhall and the weekly Admin call (the next 8 of each) and every booked interview call with its time, the applicant&#39;s first name, the role and the call link. Each booked interview call also comes to every Admin once as a calendar invite by email, and again only if its time changes.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Add to my calendar</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Google Calendar</b>, then <b class="gd-ui">Add</b> in Google. Or <b class="gd-ui">Apple Calendar</b> or <b class="gd-ui">Outlook</b>, or <b class="gd-ui">Copy link</b> and add it in another calendar app by URL.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Google and Outlook refresh a subscribed calendar on its own schedule, every few hours, so a change can take that long to show.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Keep the link to yourself. <b class="gd-ui">Regenerate link</b> makes a new one and stops the old one; <b class="gd-ui">Turn off</b> stops it.</div></li></ol></div></section><section class="gd-task" id="fleet-and-listings-every-view-generated-from-the-car-s-photos-release-47" data-gd-task><h2 class="gd-h2">Every view generated from the car&#39;s photos (release 47)</h2><p class="gd-p">Every car shows nine generated views in the order of the sample photos: front three-quarter (always first, the cover), side profile, rear three-quarter, front, rear, dashboard, front seats, rear seats and trunk. Gemini makes each car from references; the site puts it on the same dealership background, so every car stands in the same room.</p><ul class="gd-ul"><li><b class="gd-ui">What Gemini is sent.</b> The car&#39;s listing photos (its exact colour, trim and wheels); when it has none of that side (outside or inside), its newest check-in and check-out photos instead (only as references: they are never shown on the site). Then the sample view of that angle (for the camera position only) and the stock photo of the model. Gemini makes the car alone on a flat key colour; it never draws the room. Plates taken off, no text, no logos added.</li><li><b class="gd-ui">The check.</b> A second Gemini look compares the result with the real photos (same car, colour, wheels and trim, nothing warped, not a render) and with the angle. A refused view is made again, twice, told what was wrong; still refused, it is flagged (release 50: only views that passed are on the site).</li><li><b class="gd-ui">The real photos.</b> They stay in the car&#39;s record and on the Admin car page, marked as they were; the site shows the generated view of an angle in place of the real one only once it has passed. Generated views are marked <b class="gd-ui">AI generated</b> for staff only.</li><li><b class="gd-ui">By itself.</b> Every 5 minutes the job takes the front three-quarter of every car first (newest listed first), then the other angles, within the daily Gemini limit (about a day for the whole fleet). <b class="gd-ui">Program settings</b> &gt; <b class="gd-ui">Listings</b>: the switch for the generated views.</li><li><b class="gd-ui">Listings</b> &gt; <b class="gd-ui">Photo standard</b> shows each car&#39;s <b class="gd-ui">Generated set</b> (views made out of nine, being made, flagged, and &quot;from check-in photos&quot; when those were used). <b class="gd-ui">Redo this car now</b> and <b class="gd-ui">Redo every car</b> make the generated views again too; the views on the site stay until the new ones pass.</li><li><b class="gd-ui">Showroom background plates</b> (<b class="gd-ui">Program settings</b>, Admin): the room for front, side and rear views. Gemini made them once and a second look confirmed each looks like a real photo. Upload a real photo of a showroom (empty floor in the middle, no people, cars, signs or logos) to replace one or all three; <b class="gd-ui">Make a new one</b> has Gemini make it again.</li></ul></section><section class="gd-task" id="fleet-and-listings-the-studio-set-every-car-photographed-the-same-way-release-4" data-gd-task><h2 class="gd-h2">The studio set: every car photographed the same way (release 48)</h2><p class="gd-p">Every car gets the same nine views, as if all were photographed in one studio on one day: the same angle, camera height, lens and framing for each view, the car facing the same way as the sample covers (the front three-quarter and the side with the nose to the left), plates taken off cleanly, the car itself unchanged.</p><ul class="gd-ul"><li>The scene: every car stands in the same scene so the covers line up as you scroll: the dark dealership with the CarmaCars sign on the wall by default, with the model&#39;s name on the wall behind the car on the first photo. <b class="gd-ui">Program settings</b> &gt; <b class="gd-ui">Listings</b>: the scene for every car. On a car, <b class="gd-ui">Studio photos</b> &gt; <b class="gd-ui">Scene</b> picks another for that car only (highway, brick building and the other marketing scenes).</li><li>No photo of an angle? Gemini makes it from the car&#39;s other photos. A car with no photo at all gets its outside views from the stock photo of its model, in its own colour.</li><li>One set everywhere: once a car&#39;s front three-quarter is made, the site shows only its made views, in the standard order, the front three-quarter first: the same photo on the home page, the search cards, the car page, the partner feeds and in the sitemap. The real photos stay in the car&#39;s record.</li><li>The check: Gemini checks each view against the car&#39;s own photos: the same car (model, colour, wheels), the right angle, the nose the right way, the old background gone (the site also measures it), no readable plate. Smaller doubts (framing, a part the photos do not show) stop only the first two tries.</li><li>On a car, <b class="gd-ui">Studio photos</b> shows each view beside the car&#39;s own photos of that angle, marked <b class="gd-ui">AI</b>. <b class="gd-ui">Make again</b> makes one view again; <b class="gd-ui">Take off the site</b> and <b class="gd-ui">Put on the site</b>.</li><li><b class="gd-ui">Listings</b> &gt; <b class="gd-ui">Photo standard</b> shows the fleet&#39;s progress: views made out of all, cars with their studio cover, and about how many days are left at Gemini&#39;s daily limit.</li><li>Marketing set: <b class="gd-ui">Make the marketing set</b> uses the studio views (the same angle and cover as the site) in the scene you choose, plus up to three lifestyle shots: an adult model with the car, styled like a luxury car advert, always fully dressed and tasteful. Each is marked <b class="gd-ui">AI</b>; tick <b class="gd-ui">In the ZIP</b> for the photos you want in a post. A lifestyle shot Gemini declines is skipped.</li><li>Background plates (<b class="gd-ui">Program settings</b>, Admin): one set per scene. Choose the scene, then upload a real photo of the place to replace one or all three.</li></ul></section><section class="gd-task" id="fleet-and-listings-studio-renders-first-release-48" data-gd-task><h2 class="gd-h2">Studio renders first (release 48)</h2><ul class="gd-ul"><li>Every car gets the full studio set made from its own photos: same colour, wheels and trim, the same framing for every car.</li><li>On the site the views come first, in the sample photos&#39; order: front three-quarter (the cover), side profile, rear three-quarter, front, rear, dashboard, front seats, rear seats, trunk. Up to six of the car&#39;s real outside photos follow, each cut out on the same dealership background. The real photos themselves stay in the car&#39;s record.</li><li>A render goes live as soon as it passes the photo check. There is no approval step. To change one, open the car, <b class="gd-ui">Studio photos</b>, then <b class="gd-ui">Make again</b> or <b class="gd-ui">Take off the site</b>. Taking the side profile off makes the next render the cover.</li><li>The car page says <b class="gd-ui">Rendered photos</b> above the gallery, with <b class="gd-ui">See its real photos</b>.</li><li>New cars get their renders by themselves. To do every published car now: <b class="gd-ui">Listings</b>, <b class="gd-ui">Photo standard</b>, <b class="gd-ui">Render every published car</b>. The line beside it shows how many cars are done. It works within the image model&#39;s daily limit.</li><li>When a car&#39;s set is live, the owner gets an email and an alert (&quot;Your car has new studio photos&quot;), and Fleet gets &quot;Studio photos live&quot; in the next digest. Look the photos over.</li><li>The Cars filter lists one model per family (for example CLA-Class or 3 Series). The trim shows on the car. A car whose model family is not recognised is listed in <b class="gd-ui">Data health</b>: fix the typo, or ask for the family to be added.</li></ul></section><section class="gd-task" id="fleet-and-listings-one-look-studio-renders-only-release-50" data-gd-task><h2 class="gd-h2">One look: studio renders only (release 50)</h2><ul class="gd-ul"><li>Once a car has a studio view that passed, the site shows its studio views: the car page, the cards, the landing and area pages, the partner feeds, the social preview image and the car picture in emails. The car&#39;s own photos are shown only cut out on the studio background.</li><li>The studio (R50 hotfix 2): the site checks that the background is one flat key colour and the whole car is in the frame, before anything else is paid. Then Gemini checks the car, the view, the way the nose points and the plates against the real photos. Then the site cuts the car out and puts it on the dealership background with the CarmaCars sign, at its view&#39;s size and place. The background is one image, exactly the same for every view of every car (no car name on the wall).</li><li>The views are exactly the sample photos&#39; angles, in the same order: front three-quarter (the cover), side, rear three-quarter, front, rear, dashboard, seats, wheel. A view the car has no photo of is made by Gemini from the car&#39;s other photos (its listing photos, else its check-in and check-out photos), the same paint, rims and trim. Then up to six of the car&#39;s real outside photos follow, each cut out on the same background. A refused view is made again, told why, after 20 minutes, then an hour; after three tries it is flagged with the reasons on <b class="gd-ui">Photo standard</b>.</li><li>Home, heroes and sample cards: where a section or a card shows a sample car, a real car takes its place only as a cutout (the car alone on the section&#39;s own picture, or on the studio background on a card), never its full photo with its background.</li><li>The cost guard: Each Gemini image counts in the daily photo budget (Program settings). One view gets at most 3 image calls a day. When the last 24 hours took more than 8 image calls for each view that passed, the studio pauses for a day and the Admins get an alert. <b class="gd-ui">Photo standard</b> shows the calls, the spend and the pause; clear <b class="gd-ui">Listing photo r48 paused at</b> in Program settings to start again sooner. A Gemini check that gives no verdict is recorded with its cause (the error Google sent, an answer cut off, or no answer in time).</li><li>No view passed yet: the car shows its photos as before (its own photos, or the sample photos with their caption), never the empty studio. Its own photos stay in the car&#39;s record, for the views and for staff.</li><li><b class="gd-ui">Studio grid.</b> <b class="gd-ui">Listings</b> &gt; <b class="gd-ui">Photo standard</b> &gt; <b class="gd-ui">Studio grid</b> shows every published car&#39;s views side by side, with <b class="gd-ui">Live</b>, <b class="gd-ui">Being made</b>, <b class="gd-ui">Gate refused</b> or <b class="gd-ui">Flagged</b> and the reasons, so a view that drifts from the others is easy to spot. Use <b class="gd-ui">Make again</b> on the car&#39;s <b class="gd-ui">Studio photos</b> to redo one..</li></ul></section><section class="gd-task" id="fleet-and-listings-add-old-photos" data-gd-task><h2 class="gd-h2">Add old photos</h2><p class="gd-p"><b class="gd-ui">Cars</b> &gt; <b class="gd-ui">Check-in visits</b> &gt; <b class="gd-ui">Add old photos</b> is the same screen field staff, Fleet and customer service use: photos of an earlier check-in or check-out onto its booking, for every booking picked up or returned in the last <span class="gd-url">old_photos_days</span> (60), whoever handled it. One booking at a time, or <b class="gd-ui">A pile of photos</b> sorted by the time each was taken and the plate read from it. Each photo shows on the photo report as &quot;added later by&quot; the person with its capture time; nobody outside the team is told. The windows are in Settings &gt; Program settings &gt; Field jobs and handovers: <span class="gd-url">old_photos_days</span>, <span class="gd-url">old_photos_match_hours</span>, <span class="gd-url">old_photos_group_minutes</span>.</p></section>');
-- GUIDES 7749 END

-- ================================================================ the column, last
alter table vehicle_photos add column hidden_at timestamptz;
comment on column vehicle_photos.hidden_at is '7749: an Admin hid the photo: never public while set (app.vehicle_photos_watermark_guard), the photo is kept';

-- ================================================================ 4. an old address of a hidden or moved photo leads nowhere
-- web/src/server/photo-now.ts sends an old photo address to the photo that took its place (REQ-1323). Not for a photo that
-- was hidden, or moved off that car: the same view of the car must not answer in its place. Yes or no for one exact path.
create function public.photo_old_gone(p_path text) returns boolean
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v_car text := substring(p_path from '^(?:vehicles|partners)/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/');
        v_name text := substring(p_path from '([A-Za-z0-9_-]+)\.[a-z]+$');
        v_own text;
begin
  v_own := coalesce(substring(v_name from '^[0-9a-f]{24}(?=-|$)'), substring(v_name from '-([0-9a-f]{8})(?:-|$)'));
  if v_car is null or v_own is null then return false; end if;
  return exists (select 1 from vehicle_photos ph
                  where (ph.id::text like v_own || '%' or ph.original_path like '%/' || v_own || '%' or ph.processed_path like '%/' || v_own || '%')
                    and ((ph.vehicle_id::text = v_car and ph.hidden_at is not null)
                         or (ph.vehicle_id::text <> v_car
                             and exists (select 1 from audit_log a where a.action = 'photo_moved' and a.entity_id = ph.id::text and a.before ->> 'vehicle_id' = v_car))));
end $$;
revoke all on function public.photo_old_gone(text) from public, anon, authenticated;
grant execute on function public.photo_old_gone(text) to service_role;

-- ================================================================ 5. the Gemini studio shows one car, and reaches past 80
-- The page asked for the first 80 views only, so a car far down the list never appeared, also from its own ?vehicle= link.
drop function public.server_studio_list(uuid, integer);
drop function app.studio_waiting_photos(integer);
create function app.studio_waiting_photos(p_limit integer default 60, p_vehicle uuid default null, p_offset integer default 0)
returns table(photo_id uuid, vehicle_id uuid, shot text, car_rank integer, job_id uuid, r45 jsonb, total bigint)
language sql stable security definer set search_path = public, app, pg_temp as $$
  with cars as (select c.vehicle_id, c.car_rank::integer as car_rank from app.photo_r48_cars() with ordinality c(vehicle_id, listed_at, car_rank))
  select ph.id, ph.vehicle_id, ph.shot_type, cars.car_rank,
         (select j.id from listing_jobs j where j.vehicle_photo_id = ph.id and j.kind = 'photo_r45' order by j.created_at desc limit 1),
         ph.r45, count(*) over ()
    from vehicle_photos ph
    join cars on cars.vehicle_id = ph.vehicle_id
   where ph.r48 and ph.replaced_at is null
     and (p_vehicle is null or ph.vehicle_id = p_vehicle)
     and ph.shot_type = any (app.photo_render_order())
     and ph.r45 ->> 'waiting' = 'no_key'
     and not exists (select 1 from listing_jobs j where j.vehicle_photo_id = ph.id and j.kind = 'photo_r45' and j.status in ('queued', 'running'))
   order by cars.car_rank, array_position(app.photo_render_order(), ph.shot_type), ph.id
   limit greatest(least(coalesce(p_limit, 60), 200), 1) offset greatest(coalesce(p_offset, 0), 0)
$$;
create function public.server_studio_list(p_admin uuid, p_limit integer default 60, p_vehicle uuid default null, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  perform app.assert_admin(p_admin);
  return (select jsonb_build_object(
    'order', to_jsonb(app.photo_render_order()),
    'total', coalesce(max(w.total), 0),
    'items', coalesce(jsonb_agg(jsonb_build_object(
        'photo_id', w.photo_id, 'vehicle_id', w.vehicle_id, 'shot', w.shot, 'car_rank', w.car_rank,
        'car', app.photo_r45_car(w.vehicle_id),
        'slug', (select l.slug from vehicle_listings l where l.vehicle_id = w.vehicle_id order by (l.status = 'published') desc, l.created_at desc limit 1),
        'why', w.r45 ->> 'why', 'reasons', w.r45 -> 'reasons',
        'input', case when w.job_id is null then null else app.listing_job_context(w.job_id) #> '{input,r45}' end)
        order by w.car_rank, array_position(app.photo_render_order(), w.shot), w.photo_id), '[]'::jsonb))
    from app.studio_waiting_photos(p_limit, p_vehicle, p_offset) w);
end $$;
revoke all on function app.studio_waiting_photos(integer, uuid, integer), public.server_studio_list(uuid, integer, uuid, integer) from public, anon, authenticated;
grant execute on function app.studio_waiting_photos(integer, uuid, integer), public.server_studio_list(uuid, integer, uuid, integer) to service_role;
