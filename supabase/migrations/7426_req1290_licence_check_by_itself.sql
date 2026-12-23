-- 7426 (REQ-1290, Dec 23: "just implement the process to check driver licenses for me"). The photos were already read (0602, 7409),
-- but every result ended in a To do for a person, most of them because the back of an Ontario licence, which prints no name, was
-- read as a second front. Now:
--   1. app.licence_issue gives the one thing that is wrong with a driver's licence, from the photos on file now: a photo that
--      cannot be read, an expiry not after the return, an Ontario class that may not drive alone (G1), a main driver without an
--      Ontario licence, an age under the minimum, or a name, date of birth or number that is not the driver's. Null: all agrees.
--   2. What the renter can fix is asked by email and on the verify page, for that exact thing: 10 minutes after the last photo,
--      once for each photo and reason, 3 times at most. Nobody is asked before an offer. The photo keeps its status, so accepting, signing and paying go on
--      (REQ-1288). Photos sent before this release are not asked about.
--   3. All agrees: no To do. The face is compared by the person who hands over the car, on the job. Without one, customer
--      service gets the To do of 7401 from 2 hours before the pickup.
--   4. An Admin gets a To do only when the renter was asked an hour ago and a licence that may not drive is still there within a
--      day of the pickup, when the age is under the minimum, or when the person at the handover says the face is not the same.
--   A licence a person approved, or that was let go for the booking, is never asked about again.
-- Nothing is approved here. No applied migration is edited: functions are patched from their live text. SCHEMA_MARKER 7426.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7426: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. the one thing that is wrong
-- let go: an Admin accepted this driver's licence for the booking (or put them back as the main driver)
create function app.licence_let_go(p_booking uuid, p_driver uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from booking_primary_swaps w where w.booking_id = p_booking and w.from_driver_id = p_driver and w.state in ('undone', 'overridden'))
$$;

-- {code, upload, kind, why (staff), ask (the renter; only for what the renter can fix)}, or null when everything agrees.
create function app.licence_issue(p_booking uuid, p_driver uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  bd booking_drivers;
  cfg program_settings;
  s record;
  fr licence_reads;
  bk licence_reads;
  v_back text;
  v_on boolean;
  v_let_go boolean := app.licence_let_go(p_booking, p_driver);
  v_num jsonb;
  v_class text;
  v_exp date;
  v_dob date;
  v_first text;
  v_last text;
  v_name text;
begin
  select * into b from bookings where id = p_booking;
  select * into bd from booking_drivers where booking_id = p_booking and driver_id = p_driver;
  if b.id is null or bd.id is null then return '{"code": "unread", "why": "The driver is not on the booking"}'; end if;
  cfg := app.settings(app.local_date(b.pickup_at));
  select * into s from app.id_review_set(p_booking, p_driver);
  if s.front is null then return '{"code": "missing", "why": "The front of the licence is missing"}'; end if;
  if app.licence_read_open(s.front) or (s.back is not null and app.licence_read_open(s.back)) then return '{"code": "waiting", "why": "The licence is being read"}'; end if;
  select * into fr from licence_reads where upload_id = s.front order by created_at desc limit 1;
  select * into bk from licence_reads where upload_id = s.back order by created_at desc limit 1;
  if fr.id is null then return '{"code": "unread", "why": "The front of the licence could not be read by the site"}'; end if;
  if fr.quality <> 'ok' then
    return jsonb_build_object('code', 'front_photo', 'upload', s.front, 'kind', 'licence_front', 'why', 'The photo of the front cannot be read',
      'ask', 'We cannot read the photo of the front of the licence. Take it again: the whole card, sharp, with no glare.');
  end if;
  -- the barcode is exact; the back read without one prints no name and only says whether the photo can be used. The same
  -- name, number and date of birth as the front is the front sent twice.
  if bk.source is distinct from 'barcode' then
    if bk.id is not null and bk.quality <> 'ok' then v_back := 'The photo of the back cannot be read';
    elsif bk.last_name = fr.last_name and bk.date_of_birth = fr.date_of_birth and bk.licence_number = fr.licence_number then v_back := 'The photo of the back shows the front';
    end if;
    bk := null;
  end if;
  v_on := app.licence_is_ontario(coalesce(bk.issuer, fr.issuer));
  v_class := upper(coalesce(bk.licence_class, fr.licence_class));
  v_exp := coalesce(bk.expires_on, fr.expires_on);
  v_dob := coalesce(bk.date_of_birth, fr.date_of_birth);
  if v_exp <= app.local_date(b.return_at) and not v_let_go then
    return jsonb_build_object('code', 'expired', 'upload', s.front, 'kind', 'licence_front', 'why', format('The licence ends on %s, not after the return', app.fmt_day(v_exp)),
      'ask', format('This licence ends on %s. It must be valid past the day the car comes back. Send both sides of the renewed licence%s.', app.fmt_day(v_exp),
                    case when v_on then ', or the temporary licence paper from ServiceOntario' else '' end));
  end if;
  -- a G1 or a motorcycle class alone; D, AZ, GM2 and the like include a car. No province read: a class named G1 is Ontario's.
  if (v_on or (coalesce(bk.issuer, fr.issuer) is null and v_class ~ '^G1')) and not v_class = any (cfg.accepted_licence_classes) and v_class ~ '(G1|^M[12]?$)' and not v_let_go then
    return jsonb_build_object('code', 'class', 'upload', s.front, 'kind', 'licence_front', 'why', format('The licence is a %s, which may not drive alone', v_class),
      'ask', format('This is a %s licence, and a %s driver cannot drive a rental alone. Send both sides of a %s licence. If the card is lost, send the temporary licence paper from ServiceOntario.',
                    v_class, v_class, array_to_string(cfg.accepted_licence_classes, ' or ')));
  end if;
  if cfg.licence_primary_ontario and not v_let_go and not v_on and coalesce(bk.issuer, fr.issuer) is not null
     and exists (select 1 from booking_primary_swaps w where w.booking_id = p_booking and w.from_driver_id = p_driver and w.state = 'needed' and w.to_driver_id is null) then
    return jsonb_build_object('code', 'not_ontario', 'upload', s.front, 'kind', 'licence_front', 'why', format('The main driver''s licence is from %s, not from Ontario', coalesce(bk.issuer, fr.issuer)),
      'ask', format('The main driver needs an Ontario %s licence, and this one is from somewhere else. If the driver has one, send both sides of it. If not, add a main driver who has one on the same page.',
                    array_to_string(cfg.accepted_licence_classes, ' or ')));
  end if;
  if v_dob is not null and app.age_on(v_dob, app.local_date(b.pickup_at)) < cfg.min_renter_age then
    return jsonb_build_object('code', 'age', 'why', format('The driver is %s on the pickup day; the minimum is %s', app.age_on(v_dob, app.local_date(b.pickup_at)), cfg.min_renter_age));
  end if;
  if v_back is not null then
    return jsonb_build_object('code', 'back_photo', 'upload', s.back, 'kind', 'licence_back', 'why', v_back,
      'ask', 'We need a clear photo of the back of the licence. Take it again: the whole card, sharp, with no glare.');
  end if;
  if v_exp is null or v_dob is null or coalesce(bk.issuer, fr.issuer) is null or (v_on and not v_let_go and coalesce(v_class, '') !~ '^(G|[A-F])') then
    return '{"code": "unread", "why": "The expiry, the date of birth, the class or the province could not be read by the site"}';
  end if;
  v_name := ' ' || lower(btrim(regexp_replace(coalesce(bd.full_name, ''), '[^[:alnum:]]+', ' ', 'g'))) || ' ';
  v_first := split_part(lower(btrim(regexp_replace(coalesce(bk.first_name, fr.first_name, ''), '[^[:alnum:]]+', ' ', 'g'))), ' ', 1);
  v_last := lower(btrim(regexp_replace(coalesce(bk.last_name, fr.last_name, ''), '[^[:alnum:]]+', ' ', 'g')));
  if v_first = '' or v_last = '' or position(' ' || v_first || ' ' in v_name) = 0 or position(' ' || v_last || ' ' in v_name) = 0 then
    return '{"code": "name", "why": "The name on the licence is not clearly the driver''s"}';
  end if;
  if bd.date_of_birth is null or v_dob <> bd.date_of_birth or coalesce(fr.date_of_birth, v_dob) <> v_dob then
    return '{"code": "birth", "why": "The date of birth is not clearly the driver''s"}';
  end if;
  if v_on then
    v_num := app.ontario_licence_check(coalesce(bk.licence_number, fr.licence_number), coalesce(bk.last_name, fr.last_name), v_dob);
    if (v_num ->> 'format')::boolean is distinct from true or (v_num ->> 'letter')::boolean is distinct from true or (v_num ->> 'birth')::boolean is distinct from true
       or regexp_replace(upper(coalesce(fr.licence_number, bk.licence_number)), '[^A-Z0-9]', '', 'g') <> regexp_replace(upper(coalesce(bk.licence_number, fr.licence_number)), '[^A-Z0-9]', '', 'g') then
      return '{"code": "number", "why": "The licence number does not fit the name and the date of birth"}';
    end if;
  end if;
  return null;
end $$;

-- an ID waits, and every driver of the booking is verified already or has the three photos in and a licence that agrees: only the
-- face is left
create function app.licence_clear(p_booking uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from verification_uploads u where u.booking_id = p_booking and u.status = 'submitted' and u.kind in ('licence_front', 'licence_back', 'selfie'))
     and not exists (select 1 from verification_uploads u where u.booking_id = p_booking and u.status = 'submitted' and u.kind in ('licence_front', 'licence_back', 'selfie')
                        and not exists (select 1 from booking_drivers d where d.booking_id = p_booking and d.driver_id = u.driver_id))
     and not exists (select 1 from booking_drivers d left join lateral app.id_review_set(p_booking, d.driver_id) s on true
                      where d.booking_id = p_booking and d.identity_verified_on is null
                        and (d.driver_id is null or s.front is null or s.back is null or s.selfie is null or app.licence_issue(p_booking, d.driver_id) is not null))
$$;

-- ================================================================ 2. asking the renter, and the exceptions of an Admin
create table licence_asks (
  id         uuid primary key default gen_random_uuid(),
  booking_id uuid not null references bookings (id) on delete cascade,
  driver_id  uuid not null references drivers (id) on delete cascade,
  upload_id  uuid not null references verification_uploads (id) on delete cascade,
  code       text not null check (code in ('front_photo', 'back_photo', 'expired', 'class', 'not_ontario')),
  message    text not null,
  asked_at   timestamptz not null default now(),
  unique (upload_id, code)
);
comment on table licence_asks is '7426 (REQ-1290): what the site asked a renter to send again or instead, once for each photo and reason.';
create index on licence_asks (booking_id, driver_id);
create index on licence_asks (driver_id);
alter table licence_asks enable row level security;
create policy admin_all on licence_asks for all to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on licence_asks from public, anon;
create trigger audit_licence_asks after insert or update or delete on licence_asks for each row execute function app.audit_row();

insert into task_rules (task_type, queue, title, priority, auto_close, auto_close_note)
values ('licence_exception', 'admin', 'A licence that may not drive: allow it or not', 'urgent', 'expires', null) on conflict (task_type) do nothing;

create function app.licence_ask_sweep(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r record;
  v jsonb;
  v_ask uuid;
  n integer := 0;
begin
  update tasks t set status = 'done', completed_at = p_now, completion_note = 'Settled: decided, let go, or the booking ended'
    from bookings b
   where t.task_type = 'licence_exception' and t.status in ('open', 'in_progress', 'waiting') and b.id = t.booking_id
     and (b.handed_over_at is not null or b.status::text not in ('pending_payment', 'confirmed')
          or exists (select 1 from booking_primary_swaps w where w.booking_id = b.id and w.state in ('undone', 'overridden')
                        and t.dedupe_key = 'licence_exception:' || b.id || ':' || w.from_driver_id)
          or not exists (select 1 from verification_uploads u where u.booking_id = b.id and u.status = 'submitted' and u.kind in ('licence_front', 'licence_back', 'selfie')));
  for r in select b.id, b.booking_number, b.status::text as status, b.pickup_at, b.vehicle_id, b.renter_id, d.driver_id, d.full_name, s.newest
             from bookings b join booking_drivers d on d.booking_id = b.id
             cross join lateral app.id_review_set(b.id, d.driver_id) s
             join verification_uploads f on f.id = s.front
            where b.status::text in ('offered', 'tentative', 'pending_payment', 'confirmed') and b.handed_over_at is null and b.return_at > p_now
              and b.booking_type <> 'owner' and not coalesce(b.is_placeholder, false)
              and f.status = 'submitted' and s.newest < p_now - interval '10 minutes' and s.newest > timestamptz '2026-12-24 00:00+00'
              and d.identity_verified_on is null and not app.licence_let_go(b.id, d.driver_id) loop
    v := app.licence_issue(r.id, r.driver_id);
    continue when v is null;
    if v ? 'ask' and (select count(*) from licence_asks a where a.booking_id = r.id and a.driver_id = r.driver_id) < 3 then
      insert into licence_asks (booking_id, driver_id, upload_id, code, message, asked_at)
      values (r.id, r.driver_id, (v ->> 'upload')::uuid, v ->> 'code', v ->> 'ask', p_now) on conflict (upload_id, code) do nothing returning id into v_ask;
      if v_ask is not null then
        perform app.emit_event('renter_identity_rejected', 'booking', r.id,
          jsonb_build_object('booking_id', r.id, 'booking_number', r.booking_number, 'kind', v ->> 'kind', 'driver_id', r.driver_id, 'driver_name', r.full_name, 'reject_reason', v ->> 'ask'),
          'renter_identity_rejected:' || r.id || ':ask:' || v_ask);
        perform app.log_booking_event(r.id, 'verification', r.status, r.status, null, left('The renter was asked: ' || (v ->> 'ask'), 500), null, 'system',
          jsonb_build_object('driver_id', r.driver_id, 'code', v ->> 'code'));
        n := n + 1;
      end if;
    end if;
    if r.status in ('pending_payment', 'confirmed') and r.pickup_at between p_now - interval '3 hours' and p_now + interval '24 hours'
       and (v ->> 'code' = 'age' or (v ->> 'code' in ('expired', 'class', 'not_ontario')
            and exists (select 1 from licence_asks a where a.booking_id = r.id and a.driver_id = r.driver_id and a.code = v ->> 'code' and a.asked_at < p_now - interval '1 hour')))
       -- an Admin who closed it without a change is not asked again about the same photos
       and not exists (select 1 from tasks t where t.dedupe_key = 'licence_exception:' || r.id || ':' || r.driver_id and t.created_at > r.newest) then
      perform app.raise_task(p_type => 'licence_exception', p_title => format('%s: allow this licence or not?', r.booking_number),
        p_detail => format('%s. Driver: %s. Pickup %s. The renter was asked and nothing better came. Allow it: %s. Do nothing and the car is not released.', v ->> 'why', r.full_name, app.fmt_at(r.pickup_at),
          case when v ->> 'code' = 'not_ontario' then 'open the booking and press Let it go' else 'open the booking, Documents, and press Approve all' end),
        p_booking => r.id, p_vehicle => r.vehicle_id, p_renter => r.renter_id, p_due_at => r.pickup_at, p_priority => 'urgent', p_queue => 'admin',
        p_dedupe => 'licence_exception:' || r.id || ':' || r.driver_id);
    end if;
  end loop;
  return n;
end $$;
select pg_temp.patch_fn('app.notify_reminders(timestamptz)'::regprocedure,
  $o$    raise warning '7401: ID pickup sweep failed: %', sqlerrm;
  end;$o$,
  $n$    raise warning '7401: ID pickup sweep failed: %', sqlerrm;
  end;
  begin
    v := v + app.licence_ask_sweep(p_now);   -- 7426 (REQ-1290)
  exception when others then
    raise warning '7426: licence sweep failed: %', sqlerrm;
  end;$n$);

-- the verify page shows what was asked while that photo is still the newest one
select pg_temp.patch_fn('public.renter_licence_read(uuid,uuid)'::regprocedure,
  $o$        'confirmed_at', d.licence_read_confirmed_at)$o$,
  $n$        'ask', (select a.message from licence_asks a join verification_uploads u on u.id = a.upload_id and u.status = 'submitted'
                  where a.booking_id = p_booking and a.driver_id = d.id and a.code = app.licence_issue(p_booking, d.id) ->> 'code'
                  order by a.asked_at desc limit 1),   -- 7426
        'confirmed_at', d.licence_read_confirmed_at)$n$);

-- ================================================================ 3. a clear licence makes no To do; the face is compared at the handover
select pg_temp.patch_fn('app.id_review_record(jsonb)'::regprocedure,
  $o$  v_reasons := app.id_review_reasons(b.id, v_driver, s.front, s.back);$o$,
  $n$  v_reasons := case when not v_by_person then app.id_review_reasons(b.id, v_driver, s.front, s.back)
                    else coalesce(array[app.licence_issue(b.id, v_driver) ->> 'why'], '{}') end;   -- 7426
  v_reasons := array_remove(v_reasons, null);$n$);
select pg_temp.patch_fn('app.id_review_record(jsonb)'::regprocedure,
  $o$  elsif v_decision = 'person' then$o$,
  $n$  elsif v_decision = 'person' and v_by_person and app.licence_clear(b.id) then   -- 7426: the person at the handover compares the face
    if not exists (select 1 from coverage_proofs c where c.booking_id = b.id and c.status = 'submitted') then
      update tasks t set status = 'done', completed_at = now(), completion_note = 'The licence agrees. The face is compared at the handover.'
       where t.dedupe_key = 'verify_renter:' || b.id and t.status in ('open', 'in_progress', 'waiting');
    end if;
  elsif v_decision = 'person' then$n$);
-- nobody is chased for an ID that only waits for the handover
select pg_temp.patch_fn('app.job_ops_watch(timestamptz)'::regprocedure,
  $o$(exists (select 1 from booking_drivers d where d.booking_id = b.id and d.identity_verified_on is null)$o$,
  $n$((exists (select 1 from booking_drivers d where d.booking_id = b.id and d.identity_verified_on is null) and not app.licence_clear(b.id))$n$);
-- the alert of 7401 waits for the pickup time when a person is on the handover and only the face is left
select pg_temp.patch_fn('app.id_pickup_sweep(timestamptz)'::regprocedure,
  $o$              and b.pickup_at between p_now - interval '3 hours' and p_now + interval '2 hours'$o$,
  $n$              and b.pickup_at between p_now - interval '3 hours' and p_now + interval '2 hours'
              and not (b.pickup_at > p_now and app.licence_clear(b.id) and exists (select 1 from field_jobs j   -- 7426
                        where j.booking_id = b.id and j.kind in ('handover', 'delivery') and j.assigned_to is not null and j.status not in ('cancelled', 'done')))$n$);

select pg_temp.patch_fn('app.field_licence_read(uuid,jsonb)'::regprocedure,
  $o$    'coverage', null,$o$,
  $n$    'coverage', null, 'face_only', app.licence_clear(b.id),   -- 7426$n$);
-- a licence that may not drive is an Admin's to allow, never approved at the car
select pg_temp.patch_fn('app.field_licence_decide(uuid,uuid,boolean,text)'::regprocedure,
  $o$  perform set_config('app.field_as_cs', p_user::text, true);$o$,
  $n$  if p_approve and app.licence_issue(u.booking_id, u.driver_id) ->> 'code' in ('expired', 'class', 'not_ontario', 'age') then   -- 7426
    raise exception '%. Only an Admin can allow it: call the office', app.licence_issue(u.booking_id, u.driver_id) ->> 'why' using errcode = '23514';
  end if;
  perform set_config('app.field_as_cs', p_user::text, true);$n$);
-- face "unsure": nothing is approved, an Admin is told at once
select pg_temp.patch_fn('app.field_licence_approve_all(uuid,jsonb)'::regprocedure,
  $o$  u record;$o$, $n$  u record;
  b bookings;$n$);
select pg_temp.patch_fn('app.field_licence_approve_all(uuid,jsonb)'::regprocedure,
  $o$  for u in select x.id, x.kind from$o$,
  $n$  if p ->> 'face' = 'unsure' then   -- 7426
    select * into b from bookings where id = j.booking_id;
    perform app.raise_task(p_type => 'licence_exception', p_title => format('%s: the person may not be the driver on the licence', b.booking_number),
      p_detail => 'The staff member at the handover could not match the face with the licence. Call them now. Allow it: open the booking, Documents, and press Approve all. Do nothing and the car is not released.',
      p_booking => b.id, p_vehicle => b.vehicle_id, p_renter => b.renter_id, p_priority => 'urgent', p_queue => 'admin', p_dedupe => 'licence_exception:' || b.id || ':face');
    perform app.staff_alert('renter_waiting_at_pickup', 'booking', b.id, 'face:' || app.today(), format('%s: the person may not be the driver on the licence', b.booking_number),
      'The staff member at the handover could not match the face with the licence. Call them now.', jsonb_build_object('booking_id', b.id, 'booking_number', b.booking_number, 'assigned_to', p_user));
    return jsonb_build_object('approved', 0, 'refused', '[]'::jsonb, 'told', true);
  end if;
  for u in select x.id, x.kind from$n$);

do $$
declare f text;
begin
  foreach f in array array['app.licence_let_go(uuid,uuid)', 'app.licence_issue(uuid,uuid)', 'app.licence_clear(uuid)', 'app.licence_ask_sweep(timestamptz)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- GUIDES 7426 START (generated by supabase/seed/gen-guides.mjs from docs/guides/content; do not edit by hand)
select app.guide_release_section('renter', 'find-a-car-and-send-a-request', 'chapter', 'start-here', 'Every booking starts as a request. A person checks the car and the price, then sends you an offer. Nothing is charged until you approve, sign and pay.

:::flow
Request | You pick a car and dates
Offer | We confirm the price
Sign | The rental agreement
Pay | Your card is authorized
Verify | Licence, selfie, coverage
Pick up | We hand over the keys
:::

## Find a car

Start on carmacars.ca. You do not need to sign in to look around.

1. Go to `carmacars.ca` and press **Find a car**.
2. Add your pickup and return dates. The list then shows the cars that are free and what the whole trip costs.
3. Narrow the list with Filters: type, seats, transmission and daily rate.
4. Open a car to see its photos, rates, what is included and its own calendar. Its car code (like CC-7F3A) is under the price: quote it when you call or chat with us, and we know the car at once.

![](/guides/img/public-02-cars-desktop-b6cd4fb8.jpg "desktop; size: 1440 880; address: carmacars.ca/cars; pins: 1 86.1 4.0, 2 11.1 56.8, 3 3.0 82.3, 4 34.0 87.5")

## Choose your dates on the car page

1. Under Dates and price, tap your pickup date, then your return date. Hatched days are already booked.
2. Choose the Pickup time and the Return time.
3. Want it brought to you? Tick **Deliver it to me** or **Pick it up from me at the end**. Open Add-ons to add a baby seat, flowers, a full tank and more.
4. Check Your estimate, then press **Request to book**. The add-ons you chose come with you. On the last step you can also complete your profile with all your details and your ID: once we verify it you can **Book instantly**, with no wait for an offer. It is optional: **Request to book** works as it always did.

![](/guides/img/public-03-car-page-desktop-73be4d63.jpg "desktop; size: 1120 760; address: carmacars.ca/cars/2015-cadillac-cts-luxury; pins: 1 24.4 39.7, 2 12.9 68.2, 3 3.0 76.2, 4 97.0 50.0")

> Watch out: A request is not a booking and does not hold the car. The price is an estimate and may go up or down. The car is booked only once you accept the salesperson''s offer, sign and pay.

## Send your request

The request has five short steps. Your answers are saved as you go, so you can come back.

1. Step 1, Dates and delivery: check the car and tap your dates in the calendar.
2. Set the Pickup time and Return time. Any time, day or night, with at least 2 hours of notice.
3. Your request, on the right, shows the estimated total as you go.

![](/guides/img/public-04-book-1-trip-desktop-63a3738b.jpg "desktop; size: 1440 1002; address: carmacars.ca/book/2015-cadillac-cts-luxury?from=2026-12-04&to=2026-12-07&tf=10:00&tt=10:00; pins: 1 9.2 67.1, 2 15.3 91.0, 3 91.1 54.7")

4. Choose where you get the car: **At our location**, **Deliver it to an address** or **At the airport**. Then choose where you return it.
5. Press **Continue to driver details**.

![](/guides/img/public-04-book-1-trip-desktop-befba4f6.jpg "desktop; size: 760 942; address: carmacars.ca/book/2015-cadillac-cts-luxury?from=2026-12-04&to=2026-12-07&tf=10:00&tt=10:00; pins: 4 5.3 26.2, 5 61.8 93.3")

6. Step 2, The driver: fill in your first and last name, email, mobile number and date of birth. Signed in? They are filled in from your profile, with your licence class and how we reach you: check them and change anything. A licence that has expired, or an address on file over a year old, is flagged for you to update in your profile.
7. Someone else will drive too? Add them under Additional drivers (drivers you named before are one tap away). Each needs a G2 or G licence and signs the agreement.
8. Press **Continue to licence**.

![](/guides/img/public-05-book-2-driver-desktop-7b572499.jpg "desktop; size: 980 1032; address: carmacars.ca/book/2015-cadillac-cts-luxury?from=2026-12-04&to=2026-12-07&tf=10:00&tt=10:00; pins: 6 30.6 21.1, 7 30.6 64.8, 8 55.6 88.0")

9. Step 3: choose your Licence class, for example Ontario G2.
10. Choose how the car is covered: Option 1 (OPCF 27 on your own auto policy), Option 2 (rental coverage on your credit card) or Option 3 (the CarmaCars Protection Plan). You can change this any time before pickup. If you had an accident and your insurer pays for the rental, choose **Insurance replacement: I had an accident** and type your insurance company, with the claim number and adjuster if you have them. You see no price: we confirm the rental with your insurer. You may also see a link to RentalCoverage, a separate company''s optional product. It is not issued or handled by CarmaCars and does not replace the option you choose here, and we may earn a commission if you buy it, at no extra cost to you.
11. Choose the Booking type: Standard, or Non-refundable for 10% off with no refund.
12. Add anything we should know in the notes, for example a flight number. If a body shop, a tow company or a friend sent you, type their name or the referral code from their card in Did someone refer you?.
13. Press **Continue to add-ons**. Step 4, Add-ons: tick what you want (see Add-ons below), then press **Review request**.

![](/guides/img/public-06-book-3-licence-desktop-22bb144e.jpg "desktop; size: 760 1452; address: carmacars.ca/book/2015-cadillac-cts-luxury?from=2026-12-04&to=2026-12-07&tf=10:00&tt=10:00; pins: 9 61.8 11.2, 10 92.1 32.2, 11 92.1 50.4, 12 92.1 66.9, 13 71.7 97.0")

14. Step 5, Check it and send: read every line. Use Edit beside a line to change it.
15. Tick the box to confirm you are 18 or older and agree to the Terms of use and Privacy policy.
16. Press **Send request**. A request is not a booking: nothing is charged, no card is needed, and the car is not held.

![](/guides/img/public-07-book-4-review-desktop-005f4c0b.jpg "desktop; size: 760 492; address: carmacars.ca/book/2015-cadillac-cts-luxury?from=2026-12-04&to=2026-12-07&tf=10:00&tt=10:00; pins: 14 92.1 24.8, 15 3.9 59.3, 16 73.7 89.0")

17. The confirmation shows your request number, for example CC-10021. Keep it for any question.
18. The price you saw is an estimate and may go up or down. A salesperson checks the calendar, your dates and your place, usually within 2 hours, day or night, then contacts you and sends your offer. It arrives by email and in Trips.

![](/guides/img/public-08-book-5-sent-phone-14a99ccf.jpg "phone; size: 390 755; pins: 17 32.8 12.3")

## Upload your licence

Right after you send your request: the front and back of your licence and a selfie holding it.

1. On the Request sent page, press **Upload your licence** (or open your booking and press **Your licence**).
2. Take each photo with your phone, or choose it. Add the licence number and expiry date if we ask: it must be valid after your return.
3. Rented with us before? A licence on file that is still valid is used again; nothing to upload.
4. The photo shows at once with a bar while it uploads (a few seconds on mobile data), and you can carry on. We read it in the background. Blurry or cut off? A message asks you to take it again: do it straight away. The licence details we read are filled in for you: check them and press **These are right**, or **Change them**.

> Tip: You need your licence on file to accept the offer.

## The main driver needs an Ontario licence

The main driver of a booking holds an Ontario licence. Drivers with a licence from elsewhere can drive as extra drivers.

1. If your licence is not from Ontario, your booking shows: "The main driver needs an Ontario licence. Add a driver with an Ontario licence as the main driver. You''ll stay on the booking as an extra driver."
2. Press **Add main driver**. Enter their name, email, mobile and date of birth, then press **Add main driver** again.
3. Upload the front and back of their licence on the same page. They get their own link to accept and sign the agreement, which names them as the main driver.
4. You have an Ontario licence after all? Press **I have an Ontario licence: upload it instead** and upload it.

> Tip: Pickup waits until the main driver has an Ontario licence on file. Your own licence photos stay on the booking: our team still checks them for you as an extra driver.

## Add-ons

Extras for your trip, such as a baby seat, a child or booster seat, flowers waiting in the car, a chauffeur, an umbrella, a phone charger or a full tank of gas.

1. On the car page (under Add-ons) or in step 4 of the request, tick an add-on or use + and − for seats. The estimate shows the price at once.
2. Each add-on shows its price: a trip, a day (with the most for a trip) or an hour. HST is added.
3. Some need notice, for example flowers need 24 hours. Seats and other items show how many are left for your dates.
4. A chauffeur is confirmed by our team in your offer.

With a full tank of gas (prepaid) you can return the car at any fuel level, with no fuel charge.

## A discount code

A code from a game on the site, an offer we sent you, or from our team.

- On the last step of your request, type it in the promo code box. The price shows the discount at once.
- Every code has a last day. You find it in the email or text that brought the code, and under Your discount codes on Your trips.
- If you have not used a code, we remind you 3 days before its last day and the day before, by email and text as you chose in Profile. A code you won in a game is always reminded; a reminder of an offer comes only if you agreed to get offers, and every email has an Unsubscribe link.
- A code that ended is refused with "This code has expired". You can still send the request without it.

## Ask in the chat

The chat button sits in the corner of every page.

1. Press it and write your question: a car, your dates, the price, how booking works. The CarmaCars assistant answers right away with prices from our booking system.
2. Want a person? Press **Talk to a person**. When our team is away, leave your name and email or phone with **Send my details** and tick "Email me a copy of this chat".
3. Press **End chat** when you are done. If you gave your email, a copy of the chat arrives by email.

A price in the chat is for the dates you asked. Nothing is booked until you approve an offer, sign and pay.

## Carry on later

- Your name, email and mobile number are saved as you type them, so nothing is lost if you stop. We open an account for you with that email.
- Every form that saves as you type says so under it: "Saved as you type so you can pick up where you left off.", with a link to the privacy policy.
- On the same phone or computer, open `carmacars.ca/account` (or the request page again) to carry on, no password needed.
- We send you one email, "Continue your request". One tap signs you in, confirms your email and opens your request on any device. You need it before you can accept an offer, sign or pay.
- Already have an account? The form says "You have an account: we sent you a sign-in link".

**Search:** the **Search** button at the top of every page finds cars, places, help and, once you are signed in, your own bookings by number or car.

## Book instantly or Request to book

On the car page and in the booking form you choose how to book. **Request to book** (the usual choice) charges nothing: we check the car and send you a pay link or an offer to approve. **Book instantly** is for every signed-in renter with a complete profile (name, date of birth, home address, mobile and email), a verified licence and nothing owing, whatever their Rewards tier: you pay now and the car is confirmed at the website price. The cars page has an **Instant booking** filter; sample cars and some partner cars are booked by request only. While card payments are paused you pay by Interac e-Transfer instead, and the page says so. If the car cannot be booked at once, your booking comes to us as a request with no charge.

## Book again instantly, and coverage (release 35)

- Rented with us before and verified? Book an available car instantly: sign and pay at once, with no wait for an offer. Your next request goes to the person who helped you last time.
- Pick your credit card from the list to see at once whether it covers the car. If it does not, use your own policy (OPCF 27: send the pink slip and the endorsement page) or the Protection Plan.
- Delivery is priced by distance, with the first kilometres included, shown in your estimate.

## Photos and filters (release 48)

- The first photos of a car are studio photos made from that car''s own photos, so every car is shown the same way. The page says so above the photos. Tap **See its real photos** to jump to the car''s own photos.
- The **Model** filter lists one model per family, for example **CLA-Class** or **3 Series**. The exact version (such as CLA250 4MATIC) is shown on each car.
- Moving parts of the site, such as cars driving off their cards, can be stopped: choose **Pause animations** at the bottom of any page.

## Who referred you, and notes on your request (release 50)

1. On the request form, under **Who referred you?**, type 3 letters of the person''s name, or of the business that sent you. Choose them from the list: they are credited for your booking. A code from their flyer or card still works typed as is.
2. Once the request is sent, open it from your account. Under **Notes to our team**, write a flight number, a question or a change of plan and press **Add the note**. Our team sees it on your request right away.
3. A car marked as an example on the site is not a real car. A request for it still reaches our team, who offer you a real car like it for the same dates.
', 'Find a car and send a request', 'Search the fleet, pick dates and add-ons, and send a request in five short steps.',
  'Every booking starts as a request. A person checks the car and the price, then sends you an offer. Nothing is charged until you approve, sign and pay.

:::flow
Request | You pick a car and dates
Offer | We confirm the price
Sign | The rental agreement
Pay | Your card is authorized
Verify | Licence, selfie, coverage
Pick up | We hand over the keys
:::

## Find a car

Start on carmacars.ca. You do not need to sign in to look around.

1. Go to `carmacars.ca` and press **Find a car**.
2. Add your pickup and return dates. The list then shows the cars that are free and what the whole trip costs.
3. Narrow the list with Filters: type, seats, transmission and daily rate.
4. Open a car to see its photos, rates, what is included and its own calendar. Its car code (like CC-7F3A) is under the price: quote it when you call or chat with us, and we know the car at once.

![](/guides/img/public-02-cars-desktop-b6cd4fb8.jpg "desktop; size: 1440 880; address: carmacars.ca/cars; pins: 1 86.1 4.0, 2 11.1 56.8, 3 3.0 82.3, 4 34.0 87.5")

## Choose your dates on the car page

1. Under Dates and price, tap your pickup date, then your return date. Hatched days are already booked.
2. Choose the Pickup time and the Return time.
3. Want it brought to you? Tick **Deliver it to me** or **Pick it up from me at the end**. Open Add-ons to add a baby seat, flowers, a full tank and more.
4. Check Your estimate, then press **Request to book**. The add-ons you chose come with you. On the last step you can also complete your profile with all your details and your ID: once we verify it you can **Book instantly**, with no wait for an offer. It is optional: **Request to book** works as it always did.

![](/guides/img/public-03-car-page-desktop-73be4d63.jpg "desktop; size: 1120 760; address: carmacars.ca/cars/2015-cadillac-cts-luxury; pins: 1 24.4 39.7, 2 12.9 68.2, 3 3.0 76.2, 4 97.0 50.0")

> Watch out: A request is not a booking and does not hold the car. The price is an estimate and may go up or down. The car is booked only once you accept the salesperson''s offer, sign and pay.

## Send your request

The request has five short steps. Your answers are saved as you go, so you can come back.

1. Step 1, Dates and delivery: check the car and tap your dates in the calendar.
2. Set the Pickup time and Return time. Any time, day or night, with at least 2 hours of notice.
3. Your request, on the right, shows the estimated total as you go.

![](/guides/img/public-04-book-1-trip-desktop-63a3738b.jpg "desktop; size: 1440 1002; address: carmacars.ca/book/2015-cadillac-cts-luxury?from=2026-12-04&to=2026-12-07&tf=10:00&tt=10:00; pins: 1 9.2 67.1, 2 15.3 91.0, 3 91.1 54.7")

4. Choose where you get the car: **At our location**, **Deliver it to an address** or **At the airport**. Then choose where you return it.
5. Press **Continue to driver details**.

![](/guides/img/public-04-book-1-trip-desktop-befba4f6.jpg "desktop; size: 760 942; address: carmacars.ca/book/2015-cadillac-cts-luxury?from=2026-12-04&to=2026-12-07&tf=10:00&tt=10:00; pins: 4 5.3 26.2, 5 61.8 93.3")

6. Step 2, The driver: fill in your first and last name, email, mobile number and date of birth. Signed in? They are filled in from your profile, with your licence class and how we reach you: check them and change anything. A licence that has expired, or an address on file over a year old, is flagged for you to update in your profile.
7. Someone else will drive too? Add them under Additional drivers (drivers you named before are one tap away). Each needs a G2 or G licence and signs the agreement.
8. Press **Continue to licence**.

![](/guides/img/public-05-book-2-driver-desktop-7b572499.jpg "desktop; size: 980 1032; address: carmacars.ca/book/2015-cadillac-cts-luxury?from=2026-12-04&to=2026-12-07&tf=10:00&tt=10:00; pins: 6 30.6 21.1, 7 30.6 64.8, 8 55.6 88.0")

9. Step 3: choose your Licence class, for example Ontario G2.
10. Choose how the car is covered: Option 1 (OPCF 27 on your own auto policy), Option 2 (rental coverage on your credit card) or Option 3 (the CarmaCars Protection Plan). You can change this any time before pickup. If you had an accident and your insurer pays for the rental, choose **Insurance replacement: I had an accident** and type your insurance company, with the claim number and adjuster if you have them. You see no price: we confirm the rental with your insurer. You may also see a link to RentalCoverage, a separate company''s optional product. It is not issued or handled by CarmaCars and does not replace the option you choose here, and we may earn a commission if you buy it, at no extra cost to you.
11. Choose the Booking type: Standard, or Non-refundable for 10% off with no refund.
12. Add anything we should know in the notes, for example a flight number. If a body shop, a tow company or a friend sent you, type their name or the referral code from their card in Did someone refer you?.
13. Press **Continue to add-ons**. Step 4, Add-ons: tick what you want (see Add-ons below), then press **Review request**.

![](/guides/img/public-06-book-3-licence-desktop-22bb144e.jpg "desktop; size: 760 1452; address: carmacars.ca/book/2015-cadillac-cts-luxury?from=2026-12-04&to=2026-12-07&tf=10:00&tt=10:00; pins: 9 61.8 11.2, 10 92.1 32.2, 11 92.1 50.4, 12 92.1 66.9, 13 71.7 97.0")

14. Step 5, Check it and send: read every line. Use Edit beside a line to change it.
15. Tick the box to confirm you are 18 or older and agree to the Terms of use and Privacy policy.
16. Press **Send request**. A request is not a booking: nothing is charged, no card is needed, and the car is not held.

![](/guides/img/public-07-book-4-review-desktop-005f4c0b.jpg "desktop; size: 760 492; address: carmacars.ca/book/2015-cadillac-cts-luxury?from=2026-12-04&to=2026-12-07&tf=10:00&tt=10:00; pins: 14 92.1 24.8, 15 3.9 59.3, 16 73.7 89.0")

17. The confirmation shows your request number, for example CC-10021. Keep it for any question.
18. The price you saw is an estimate and may go up or down. A salesperson checks the calendar, your dates and your place, usually within 2 hours, day or night, then contacts you and sends your offer. It arrives by email and in Trips.

![](/guides/img/public-08-book-5-sent-phone-14a99ccf.jpg "phone; size: 390 755; pins: 17 32.8 12.3")

## Upload your licence

Right after you send your request: the front and back of your licence and a selfie holding it.

1. On the Request sent page, press **Upload your licence** (or open your booking and press **Your licence**).
2. Take each photo with your phone, or choose it. Add the licence number and expiry date if we ask: it must be valid after your return.
3. Rented with us before? A licence on file that is still valid is used again; nothing to upload.
4. The photo shows at once with a bar while it uploads (a few seconds on mobile data), and you can carry on. We read it in the background. Blurry or cut off? A message asks you to take it again: do it straight away. The licence details we read are filled in for you: check them and press **These are right**, or **Change them**.

> Tip: You need your licence on file to accept the offer. If the licence cannot be used, for example a G1, an expired one or an unclear photo, we email you what to send instead, and the same page shows it.

## The main driver needs an Ontario licence

The main driver of a booking holds an Ontario licence. Drivers with a licence from elsewhere can drive as extra drivers.

1. If your licence is not from Ontario, your booking shows: "The main driver needs an Ontario licence. Add a driver with an Ontario licence as the main driver. You''ll stay on the booking as an extra driver."
2. Press **Add main driver**. Enter their name, email, mobile and date of birth, then press **Add main driver** again.
3. Upload the front and back of their licence on the same page. They get their own link to accept and sign the agreement, which names them as the main driver.
4. You have an Ontario licence after all? Press **I have an Ontario licence: upload it instead** and upload it.

> Tip: Pickup waits until the main driver has an Ontario licence on file. Your own licence photos stay on the booking: our team still checks them for you as an extra driver.

## Add-ons

Extras for your trip, such as a baby seat, a child or booster seat, flowers waiting in the car, a chauffeur, an umbrella, a phone charger or a full tank of gas.

1. On the car page (under Add-ons) or in step 4 of the request, tick an add-on or use + and − for seats. The estimate shows the price at once.
2. Each add-on shows its price: a trip, a day (with the most for a trip) or an hour. HST is added.
3. Some need notice, for example flowers need 24 hours. Seats and other items show how many are left for your dates.
4. A chauffeur is confirmed by our team in your offer.

With a full tank of gas (prepaid) you can return the car at any fuel level, with no fuel charge.

## A discount code

A code from a game on the site, an offer we sent you, or from our team.

- On the last step of your request, type it in the promo code box. The price shows the discount at once.
- Every code has a last day. You find it in the email or text that brought the code, and under Your discount codes on Your trips.
- If you have not used a code, we remind you 3 days before its last day and the day before, by email and text as you chose in Profile. A code you won in a game is always reminded; a reminder of an offer comes only if you agreed to get offers, and every email has an Unsubscribe link.
- A code that ended is refused with "This code has expired". You can still send the request without it.

## Ask in the chat

The chat button sits in the corner of every page.

1. Press it and write your question: a car, your dates, the price, how booking works. The CarmaCars assistant answers right away with prices from our booking system.
2. Want a person? Press **Talk to a person**. When our team is away, leave your name and email or phone with **Send my details** and tick "Email me a copy of this chat".
3. Press **End chat** when you are done. If you gave your email, a copy of the chat arrives by email.

A price in the chat is for the dates you asked. Nothing is booked until you approve an offer, sign and pay.

## Carry on later

- Your name, email and mobile number are saved as you type them, so nothing is lost if you stop. We open an account for you with that email.
- Every form that saves as you type says so under it: "Saved as you type so you can pick up where you left off.", with a link to the privacy policy.
- On the same phone or computer, open `carmacars.ca/account` (or the request page again) to carry on, no password needed.
- We send you one email, "Continue your request". One tap signs you in, confirms your email and opens your request on any device. You need it before you can accept an offer, sign or pay.
- Already have an account? The form says "You have an account: we sent you a sign-in link".

**Search:** the **Search** button at the top of every page finds cars, places, help and, once you are signed in, your own bookings by number or car.

## Book instantly or Request to book

On the car page and in the booking form you choose how to book. **Request to book** (the usual choice) charges nothing: we check the car and send you a pay link or an offer to approve. **Book instantly** is for every signed-in renter with a complete profile (name, date of birth, home address, mobile and email), a verified licence and nothing owing, whatever their Rewards tier: you pay now and the car is confirmed at the website price. The cars page has an **Instant booking** filter; sample cars and some partner cars are booked by request only. While card payments are paused you pay by Interac e-Transfer instead, and the page says so. If the car cannot be booked at once, your booking comes to us as a request with no charge.

## Book again instantly, and coverage (release 35)

- Rented with us before and verified? Book an available car instantly: sign and pay at once, with no wait for an offer. Your next request goes to the person who helped you last time.
- Pick your credit card from the list to see at once whether it covers the car. If it does not, use your own policy (OPCF 27: send the pink slip and the endorsement page) or the Protection Plan.
- Delivery is priced by distance, with the first kilometres included, shown in your estimate.

## Photos and filters (release 48)

- The first photos of a car are studio photos made from that car''s own photos, so every car is shown the same way. The page says so above the photos. Tap **See its real photos** to jump to the car''s own photos.
- The **Model** filter lists one model per family, for example **CLA-Class** or **3 Series**. The exact version (such as CLA250 4MATIC) is shown on each car.
- Moving parts of the site, such as cars driving off their cards, can be stopped: choose **Pause animations** at the bottom of any page.

## Who referred you, and notes on your request (release 50)

1. On the request form, under **Who referred you?**, type 3 letters of the person''s name, or of the business that sent you. Choose them from the list: they are credited for your booking. A code from their flyer or card still works typed as is.
2. Once the request is sent, open it from your account. Under **Notes to our team**, write a flight number, a question or a change of plan and press **Add the note**. Our team sees it on your request right away.
3. A car marked as an example on the site is not a real car. A request for it still reaches our team, who offer you a real car like it for the same dates.
',
  '<p class="gd-p">Every booking starts as a request. A person checks the car and the price, then sends you an offer. Nothing is charged until you approve, sign and pay.</p><ol class="gd-flow"><li><b>1</b><span>Request</span><em>You pick a car and dates</em></li><li><b>2</b><span>Offer</span><em>We confirm the price</em></li><li><b>3</b><span>Sign</span><em>The rental agreement</em></li><li><b>4</b><span>Pay</span><em>Your card is authorized</em></li><li><b>5</b><span>Verify</span><em>Licence, selfie, coverage</em></li><li><b>6</b><span>Pick up</span><em>We hand over the keys</em></li></ol><section class="gd-task" id="find-a-car-and-send-a-request-find-a-car" data-gd-task><h2 class="gd-h2">Find a car</h2><p class="gd-p">Start on carmacars.ca. You do not need to sign in to look around.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Go to <span class="gd-url">carmacars.ca</span> and press <b class="gd-ui">Find a car</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Add your pickup and return dates. The list then shows the cars that are free and what the whole trip costs.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Narrow the list with Filters: type, seats, transmission and daily rate.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Open a car to see its photos, rates, what is included and its own calendar. Its car code (like CC-7F3A) is under the price: quote it when you call or chat with us, and we know the car at once.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/cars</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/880"><img src="/guides/img/public-02-cars-desktop-b6cd4fb8.jpg" alt="" loading="lazy" decoding="async" width="1440" height="880"><span class="gd-pin" style="left:86.1%;top:4%" aria-hidden="true">1</span><span class="gd-pin" style="left:11.1%;top:56.8%" aria-hidden="true">2</span><span class="gd-pin" style="left:3%;top:82.3%" aria-hidden="true">3</span><span class="gd-pin" style="left:34%;top:87.5%" aria-hidden="true">4</span></div></div></figure></div></section><section class="gd-task" id="find-a-car-and-send-a-request-choose-your-dates-on-the-car-page" data-gd-task><h2 class="gd-h2">Choose your dates on the car page</h2><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Under Dates and price, tap your pickup date, then your return date. Hatched days are already booked.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Choose the Pickup time and the Return time.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Want it brought to you? Tick <b class="gd-ui">Deliver it to me</b> or <b class="gd-ui">Pick it up from me at the end</b>. Open Add-ons to add a baby seat, flowers, a full tank and more.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Check Your estimate, then press <b class="gd-ui">Request to book</b>. The add-ons you chose come with you. On the last step you can also complete your profile with all your details and your ID: once we verify it you can <b class="gd-ui">Book instantly</b>, with no wait for an offer. It is optional: <b class="gd-ui">Request to book</b> works as it always did.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/cars/2015-cadillac-cts-luxury</span></div><div class="gd-imgwrap" style="aspect-ratio:1120/760"><img src="/guides/img/public-03-car-page-desktop-73be4d63.jpg" alt="" loading="lazy" decoding="async" width="1120" height="760"><span class="gd-pin" style="left:24.4%;top:39.7%" aria-hidden="true">1</span><span class="gd-pin" style="left:12.9%;top:68.2%" aria-hidden="true">2</span><span class="gd-pin" style="left:3%;top:76.2%" aria-hidden="true">3</span><span class="gd-pin" style="left:97%;top:50%" aria-hidden="true">4</span></div></div></figure></div><aside class="gd-box gd-box--warn"><span class="gd-lbl">Watch out</span><div>A request is not a booking and does not hold the car. The price is an estimate and may go up or down. The car is booked only once you accept the salesperson&#39;s offer, sign and pay.</div></aside></section><section class="gd-task" id="find-a-car-and-send-a-request-send-your-request" data-gd-task><h2 class="gd-h2">Send your request</h2><p class="gd-p">The request has five short steps. Your answers are saved as you go, so you can come back.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Step 1, Dates and delivery: check the car and tap your dates in the calendar.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Set the Pickup time and Return time. Any time, day or night, with at least 2 hours of notice.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Your request, on the right, shows the estimated total as you go.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/book/2015-cadillac-cts-luxury?from=2026-12-04&amp;to=2026-12-07&amp;tf=10:00&amp;tt=10:00</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/1002"><img src="/guides/img/public-04-book-1-trip-desktop-63a3738b.jpg" alt="" loading="lazy" decoding="async" width="1440" height="1002"><span class="gd-pin" style="left:9.2%;top:67.1%" aria-hidden="true">1</span><span class="gd-pin" style="left:15.3%;top:91%" aria-hidden="true">2</span><span class="gd-pin" style="left:91.1%;top:54.7%" aria-hidden="true">3</span></div></div></figure></div><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol" start="4"><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Choose where you get the car: <b class="gd-ui">At our location</b>, <b class="gd-ui">Deliver it to an address</b> or <b class="gd-ui">At the airport</b>. Then choose where you return it.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Press <b class="gd-ui">Continue to driver details</b>.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/book/2015-cadillac-cts-luxury?from=2026-12-04&amp;to=2026-12-07&amp;tf=10:00&amp;tt=10:00</span></div><div class="gd-imgwrap" style="aspect-ratio:760/942"><img src="/guides/img/public-04-book-1-trip-desktop-befba4f6.jpg" alt="" loading="lazy" decoding="async" width="760" height="942"><span class="gd-pin" style="left:5.3%;top:26.2%" aria-hidden="true">4</span><span class="gd-pin" style="left:61.8%;top:93.3%" aria-hidden="true">5</span></div></div></figure></div><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol" start="6"><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">Step 2, The driver: fill in your first and last name, email, mobile number and date of birth. Signed in? They are filled in from your profile, with your licence class and how we reach you: check them and change anything. A licence that has expired, or an address on file over a year old, is flagged for you to update in your profile.</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">Someone else will drive too? Add them under Additional drivers (drivers you named before are one tap away). Each needs a G2 or G licence and signs the agreement.</div></li><li><span class="gd-n" aria-hidden="true">8</span><div class="gd-t">Press <b class="gd-ui">Continue to licence</b>.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/book/2015-cadillac-cts-luxury?from=2026-12-04&amp;to=2026-12-07&amp;tf=10:00&amp;tt=10:00</span></div><div class="gd-imgwrap" style="aspect-ratio:980/1032"><img src="/guides/img/public-05-book-2-driver-desktop-7b572499.jpg" alt="" loading="lazy" decoding="async" width="980" height="1032"><span class="gd-pin" style="left:30.6%;top:21.1%" aria-hidden="true">6</span><span class="gd-pin" style="left:30.6%;top:64.8%" aria-hidden="true">7</span><span class="gd-pin" style="left:55.6%;top:88%" aria-hidden="true">8</span></div></div></figure></div><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol" start="9"><li><span class="gd-n" aria-hidden="true">9</span><div class="gd-t">Step 3: choose your Licence class, for example Ontario G2.</div></li><li><span class="gd-n" aria-hidden="true">10</span><div class="gd-t">Choose how the car is covered: Option 1 (OPCF 27 on your own auto policy), Option 2 (rental coverage on your credit card) or Option 3 (the CarmaCars Protection Plan). You can change this any time before pickup. If you had an accident and your insurer pays for the rental, choose <b class="gd-ui">Insurance replacement: I had an accident</b> and type your insurance company, with the claim number and adjuster if you have them. You see no price: we confirm the rental with your insurer. You may also see a link to RentalCoverage, a separate company&#39;s optional product. It is not issued or handled by CarmaCars and does not replace the option you choose here, and we may earn a commission if you buy it, at no extra cost to you.</div></li><li><span class="gd-n" aria-hidden="true">11</span><div class="gd-t">Choose the Booking type: Standard, or Non-refundable for 10% off with no refund.</div></li><li><span class="gd-n" aria-hidden="true">12</span><div class="gd-t">Add anything we should know in the notes, for example a flight number. If a body shop, a tow company or a friend sent you, type their name or the referral code from their card in Did someone refer you?.</div></li><li><span class="gd-n" aria-hidden="true">13</span><div class="gd-t">Press <b class="gd-ui">Continue to add-ons</b>. Step 4, Add-ons: tick what you want (see Add-ons below), then press <b class="gd-ui">Review request</b>.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/book/2015-cadillac-cts-luxury?from=2026-12-04&amp;to=2026-12-07&amp;tf=10:00&amp;tt=10:00</span></div><div class="gd-imgwrap" style="aspect-ratio:760/1452"><img src="/guides/img/public-06-book-3-licence-desktop-22bb144e.jpg" alt="" loading="lazy" decoding="async" width="760" height="1452"><span class="gd-pin" style="left:61.8%;top:11.2%" aria-hidden="true">9</span><span class="gd-pin" style="left:92.1%;top:32.2%" aria-hidden="true">10</span><span class="gd-pin" style="left:92.1%;top:50.4%" aria-hidden="true">11</span><span class="gd-pin" style="left:92.1%;top:66.9%" aria-hidden="true">12</span><span class="gd-pin" style="left:71.7%;top:97%" aria-hidden="true">13</span></div></div></figure></div><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol" start="14"><li><span class="gd-n" aria-hidden="true">14</span><div class="gd-t">Step 5, Check it and send: read every line. Use Edit beside a line to change it.</div></li><li><span class="gd-n" aria-hidden="true">15</span><div class="gd-t">Tick the box to confirm you are 18 or older and agree to the Terms of use and Privacy policy.</div></li><li><span class="gd-n" aria-hidden="true">16</span><div class="gd-t">Press <b class="gd-ui">Send request</b>. A request is not a booking: nothing is charged, no card is needed, and the car is not held.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/book/2015-cadillac-cts-luxury?from=2026-12-04&amp;to=2026-12-07&amp;tf=10:00&amp;tt=10:00</span></div><div class="gd-imgwrap" style="aspect-ratio:760/492"><img src="/guides/img/public-07-book-4-review-desktop-005f4c0b.jpg" alt="" loading="lazy" decoding="async" width="760" height="492"><span class="gd-pin" style="left:92.1%;top:24.8%" aria-hidden="true">14</span><span class="gd-pin" style="left:3.9%;top:59.3%" aria-hidden="true">15</span><span class="gd-pin" style="left:73.7%;top:89%" aria-hidden="true">16</span></div></div></figure></div><div class="gd-stepblock gd-stepblock--side"><div class="gd-stepcol"><ol class="gd-ol" start="17"><li><span class="gd-n" aria-hidden="true">17</span><div class="gd-t">The confirmation shows your request number, for example CC-10021. Keep it for any question.</div></li><li><span class="gd-n" aria-hidden="true">18</span><div class="gd-t">The price you saw is an estimate and may go up or down. A salesperson checks the calendar, your dates and your place, usually within 2 hours, day or night, then contacts you and sends your offer. It arrives by email and in Trips.</div></li></ol></div><figure class="gd-fig gd-fig--phone"><div class="gd-phone"><div class="gd-imgwrap" style="aspect-ratio:390/755"><img src="/guides/img/public-08-book-5-sent-phone-14a99ccf.jpg" alt="" loading="lazy" decoding="async" width="390" height="755"><span class="gd-pin" style="left:32.8%;top:12.3%" aria-hidden="true">17</span></div></div></figure></div></section><section class="gd-task" id="find-a-car-and-send-a-request-upload-your-licence" data-gd-task><h2 class="gd-h2">Upload your licence</h2><p class="gd-p">Right after you send your request: the front and back of your licence and a selfie holding it.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On the Request sent page, press <b class="gd-ui">Upload your licence</b> (or open your booking and press <b class="gd-ui">Your licence</b>).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Take each photo with your phone, or choose it. Add the licence number and expiry date if we ask: it must be valid after your return.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Rented with us before? A licence on file that is still valid is used again; nothing to upload.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">The photo shows at once with a bar while it uploads (a few seconds on mobile data), and you can carry on. We read it in the background. Blurry or cut off? A message asks you to take it again: do it straight away. The licence details we read are filled in for you: check them and press <b class="gd-ui">These are right</b>, or <b class="gd-ui">Change them</b>.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>You need your licence on file to accept the offer. If the licence cannot be used, for example a G1, an expired one or an unclear photo, we email you what to send instead, and the same page shows it.</div></aside></section><section class="gd-task" id="find-a-car-and-send-a-request-the-main-driver-needs-an-ontario-licence" data-gd-task><h2 class="gd-h2">The main driver needs an Ontario licence</h2><p class="gd-p">The main driver of a booking holds an Ontario licence. Drivers with a licence from elsewhere can drive as extra drivers.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">If your licence is not from Ontario, your booking shows: &quot;The main driver needs an Ontario licence. Add a driver with an Ontario licence as the main driver. You&#39;ll stay on the booking as an extra driver.&quot;</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Add main driver</b>. Enter their name, email, mobile and date of birth, then press <b class="gd-ui">Add main driver</b> again.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Upload the front and back of their licence on the same page. They get their own link to accept and sign the agreement, which names them as the main driver.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">You have an Ontario licence after all? Press <b class="gd-ui">I have an Ontario licence: upload it instead</b> and upload it.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>Pickup waits until the main driver has an Ontario licence on file. Your own licence photos stay on the booking: our team still checks them for you as an extra driver.</div></aside></section><section class="gd-task" id="find-a-car-and-send-a-request-add-ons" data-gd-task><h2 class="gd-h2">Add-ons</h2><p class="gd-p">Extras for your trip, such as a baby seat, a child or booster seat, flowers waiting in the car, a chauffeur, an umbrella, a phone charger or a full tank of gas.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On the car page (under Add-ons) or in step 4 of the request, tick an add-on or use + and − for seats. The estimate shows the price at once.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Each add-on shows its price: a trip, a day (with the most for a trip) or an hour. HST is added.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Some need notice, for example flowers need 24 hours. Seats and other items show how many are left for your dates.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">A chauffeur is confirmed by our team in your offer.</div></li></ol></div><p class="gd-p">With a full tank of gas (prepaid) you can return the car at any fuel level, with no fuel charge.</p></section><section class="gd-task" id="find-a-car-and-send-a-request-a-discount-code" data-gd-task><h2 class="gd-h2">A discount code</h2><p class="gd-p">A code from a game on the site, an offer we sent you, or from our team.</p><ul class="gd-ul"><li>On the last step of your request, type it in the promo code box. The price shows the discount at once.</li><li>Every code has a last day. You find it in the email or text that brought the code, and under Your discount codes on Your trips.</li><li>If you have not used a code, we remind you 3 days before its last day and the day before, by email and text as you chose in Profile. A code you won in a game is always reminded; a reminder of an offer comes only if you agreed to get offers, and every email has an Unsubscribe link.</li><li>A code that ended is refused with &quot;This code has expired&quot;. You can still send the request without it.</li></ul></section><section class="gd-task" id="find-a-car-and-send-a-request-ask-in-the-chat" data-gd-task><h2 class="gd-h2">Ask in the chat</h2><p class="gd-p">The chat button sits in the corner of every page.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press it and write your question: a car, your dates, the price, how booking works. The CarmaCars assistant answers right away with prices from our booking system.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Want a person? Press <b class="gd-ui">Talk to a person</b>. When our team is away, leave your name and email or phone with <b class="gd-ui">Send my details</b> and tick &quot;Email me a copy of this chat&quot;.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">End chat</b> when you are done. If you gave your email, a copy of the chat arrives by email.</div></li></ol></div><p class="gd-p">A price in the chat is for the dates you asked. Nothing is booked until you approve an offer, sign and pay.</p></section><section class="gd-task" id="find-a-car-and-send-a-request-carry-on-later" data-gd-task><h2 class="gd-h2">Carry on later</h2><ul class="gd-ul"><li>Your name, email and mobile number are saved as you type them, so nothing is lost if you stop. We open an account for you with that email.</li><li>Every form that saves as you type says so under it: &quot;Saved as you type so you can pick up where you left off.&quot;, with a link to the privacy policy.</li><li>On the same phone or computer, open <span class="gd-url">carmacars.ca/account</span> (or the request page again) to carry on, no password needed.</li><li>We send you one email, &quot;Continue your request&quot;. One tap signs you in, confirms your email and opens your request on any device. You need it before you can accept an offer, sign or pay.</li><li>Already have an account? The form says &quot;You have an account: we sent you a sign-in link&quot;.</li></ul><p class="gd-p"><b class="gd-ui">Search:</b> the <b class="gd-ui">Search</b> button at the top of every page finds cars, places, help and, once you are signed in, your own bookings by number or car.</p></section><section class="gd-task" id="find-a-car-and-send-a-request-book-instantly-or-request-to-book" data-gd-task><h2 class="gd-h2">Book instantly or Request to book</h2><p class="gd-p">On the car page and in the booking form you choose how to book. <b class="gd-ui">Request to book</b> (the usual choice) charges nothing: we check the car and send you a pay link or an offer to approve. <b class="gd-ui">Book instantly</b> is for every signed-in renter with a complete profile (name, date of birth, home address, mobile and email), a verified licence and nothing owing, whatever their Rewards tier: you pay now and the car is confirmed at the website price. The cars page has an <b class="gd-ui">Instant booking</b> filter; sample cars and some partner cars are booked by request only. While card payments are paused you pay by Interac e-Transfer instead, and the page says so. If the car cannot be booked at once, your booking comes to us as a request with no charge.</p></section><section class="gd-task" id="find-a-car-and-send-a-request-book-again-instantly-and-coverage-release-35" data-gd-task><h2 class="gd-h2">Book again instantly, and coverage (release 35)</h2><ul class="gd-ul"><li>Rented with us before and verified? Book an available car instantly: sign and pay at once, with no wait for an offer. Your next request goes to the person who helped you last time.</li><li>Pick your credit card from the list to see at once whether it covers the car. If it does not, use your own policy (OPCF 27: send the pink slip and the endorsement page) or the Protection Plan.</li><li>Delivery is priced by distance, with the first kilometres included, shown in your estimate.</li></ul></section><section class="gd-task" id="find-a-car-and-send-a-request-photos-and-filters-release-48" data-gd-task><h2 class="gd-h2">Photos and filters (release 48)</h2><ul class="gd-ul"><li>The first photos of a car are studio photos made from that car&#39;s own photos, so every car is shown the same way. The page says so above the photos. Tap <b class="gd-ui">See its real photos</b> to jump to the car&#39;s own photos.</li><li>The <b class="gd-ui">Model</b> filter lists one model per family, for example <b class="gd-ui">CLA-Class</b> or <b class="gd-ui">3 Series</b>. The exact version (such as CLA250 4MATIC) is shown on each car.</li><li>Moving parts of the site, such as cars driving off their cards, can be stopped: choose <b class="gd-ui">Pause animations</b> at the bottom of any page.</li></ul></section><section class="gd-task" id="find-a-car-and-send-a-request-who-referred-you-and-notes-on-your-request-release-50" data-gd-task><h2 class="gd-h2">Who referred you, and notes on your request (release 50)</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On the request form, under <b class="gd-ui">Who referred you?</b>, type 3 letters of the person&#39;s name, or of the business that sent you. Choose them from the list: they are credited for your booking. A code from their flyer or card still works typed as is.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Once the request is sent, open it from your account. Under <b class="gd-ui">Notes to our team</b>, write a flight number, a question or a change of plan and press <b class="gd-ui">Add the note</b>. Our team sees it on your request right away.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A car marked as an example on the site is not a real car. A request for it still reaches our team, who offer you a real car like it for the same dates.</div></li></ol></div></section>');
select app.guide_release_section('admin', 'requests-offers-and-bookings', 'chapter', 'people-and-access', 'A booking starts as a request from the website, or as an offer you send yourself to a customer on the phone. You check it, adjust it and send the offer; an offer that is out is changed in place. After that, the booking page holds the money, documents, changes and history.

## Bookings now: what is out, coming back and owed

Open **Bookings**. It opens on **Now**, one screen that refreshes by itself every 30 seconds. Every time is Toronto time.

1. The numbers at the top: cars out now, due back today, overdue, going out in the next 72 hours, payments due in the next 7 days (with the total) and free cars. Tap one to jump to its list.
2. **Out now**: every car on rent, overdue returns first in red. Each shows the car (photo, code, plate), the renter with **Call** and **Text**, when it was picked up, when it is due back with a countdown, the payment plan and the next payment, the deposit held, and the km and fuel at pickup. Filter by Overdue, Due today or Payment due.
3. A confirmed booking whose pickup time has passed with no check-in recorded is listed as out, with **Out (pickup not recorded)**. The car most likely left. Press **Mark picked up**: it records the pickup at the booked time (change it if the car left at another time), the booking goes on rent, and Fleet gets a task to add the photos, km and fuel. The usual checks stay: the deposit taken (or an Admin waives it with the reason), the renter''s signature (or an Admin''s reason), the agreement''s details, every driver verified and the coverage confirmed. If one is missing, the reason is shown.
4. **Coming back**: overdue, today and tomorrow, by the time each is due.
5. **Going out**: confirmed pickups in the next 72 hours, delivery or pickup, with ticks and crosses for the licence, the signed agreement, the payment, the deposit (a clock until the morning of the pickup day, when the hold is placed on the card on file) and the check-in photos (done at the handover).
6. **Money due**: every rental payment due in the next 7 days or overdue, the amount, the plan and which payment it is (for example 3 of 4).
7. **Free now**: cars available and not out, the longest idle first, with the next pickup; then the cars in maintenance or cleaning. Partners'' cars are counted apart.

> Good to know: Placeholder bookings never show on Now.

### Payment plans

A rental is paid in full at pickup, weekly, every 2 weeks, or monthly. A rental longer than one period (30 days) pays each period by itself. To change it, open the booking, then the **Payment plan** card on Overview or Money, and press **Change the plan**. Each payment is its share of the total by its days, due on the day it starts. An insurer-billed rental shows **Insurer billed** and is never in Money due unless the renter owes a part. Admins, customer service and finance change the plan; fleet sees it.

## All bookings

The **All bookings** tab of Bookings has the search (booking number, name, email, phone, plate or car code), the status (All, Out now, Booked, Returned, Cancelled; closed bookings are found with the search, which also finds the insurer). **Out now** shows the bookings on rent and those whose pickup passed without a check-in, together. Each booking is one row: its number and status in plain words, the car with its photo, the renter with **Call** and **Text**, the dates, the money (paid up, to pay, overdue, insurer billed) and Bill to.

## The request queue

Open **Bookings** > **Requests and offers**. The oldest waiting request is at the top.

1. The numbers at the top: waiting for an offer, past the reply target (red), offers out, accepted but not paid, and offers expired. Each one is a filter: press it and the list shows just those, with the matching chip below marked as chosen.
2. One queue, the most urgent first: the longest wait, then offers accepted but not paid, then offers out by when they expire. Each row has the car with its photo, the dates, the price, the renter with **Call** and **Text**, the licence (verified, to review, or not uploaded yet), who is answering it, and one button: **Send offer**, **Follow up** or **Open**. **Decline** sits beside **Send offer**.
3. Waiting shows how long the renter has waited ("12 min", "3 h", "2 days"); red means past the first reply target (5 minutes, set in Program settings). **Promise** counts down the 2 hours the site promises the renter.
4. Filter by Active, New, Changes asked, Offer out, Accepted, not paid or Expired. The list remembers your last choice on that device; **Active** always shows the whole queue and replaces what it remembered. When the same renter asks for the same car for overlapping dates again and the earlier request or offer expired, only the newest is listed: the older ones are linked to it and leave Requests (they keep their history). An expired offer leaves the active queue 48 hours after it expired, or once its pickup time passed; Expired lists the ones from the last 7 days. After 7 days an expired offer leaves Requests and offers and becomes a renter lead, once, in Sales and marketing > Leads > Renter leads (Expired offers), with the car and the dates the renter wanted and a To do for Sales to win them back. An offer still out when its pickup time passes expires by itself.

![](/guides/img/admin-02-requests-desktop-6521282d.jpg "desktop; size: 1440 820; address: carmacars.ca/admin/requests; pins: 1 38.9 29.9, 2 22.2 43.3")

> Good to know: A request whose pickup time passes without an offer expires by itself, with a note in its history. The renter is not emailed unless "Email the renter when their request expires that way" is on in Program settings.

## Answer a request with an offer

1. The Review and offer tab shows the request as the renter sent it. The offer is already filled in from the request and the rate sheet: the price is on the right.
2. Nothing to change? Go to the message. To change the car, the dates, the rate type, the places, the rates and fees, the deposit or extras, open Change the car, dates, price or extras (only if needed). A place changed away from a delivery or a collection takes its fee box and its fee with it.
3. The price on the right updates as you change things. Above the button, one line says what the renter gets: the car, the dates, the total due at booking, and whether the car is free.
4. Add a message, then press **Send the offer**, the one main button at the bottom (Send the offer under Next step takes you there). How long it stays open, Email or Text and Book it now are under More options, inside the change section.

![](/guides/img/admin-03-booking-review-desktop-353f3707.jpg "desktop; size: 1200 1550; address: carmacars.ca/admin/bookings/CC-10069?tab=review; pins: 1 5.0 6.5, 2 7.5 45.8, 3 74.2 42.6, 4 76.7 98.1")

5. Changed fields but not ready to send? Press **Save without sending**. The panel "The offer as the renter sees it" shows the result.
6. Can''t do it? Press **Decline** and fill in Reason and any alternative.
7. Need an answer first? Press **Ask the renter** to send a question.

![](/guides/img/admin-03-booking-review-desktop-4dd4ed06.jpg "desktop; size: 500 80; address: carmacars.ca/admin/bookings/CC-10069?tab=review; pins: 6 41.2 52.5, 7 18.0 52.5")

Opening a request takes it for you: everyone else sees "Being answered by" your name and since when, with Send the offer and Decline off, until you send, decline or leave (20 minutes, renewed while you work; Program settings). Press **Take over** to answer one someone else holds; it is noted in the history. A second answer is refused with who answered and when. A request from the website opens to Sales after 15 minutes (Program settings); until then Admins, customer service and fleet answer it.

## Send an offer without a request

Press **Send an offer** at the top of Bookings, or **Send an offer without a request** on Requests and offers. For a customer on the phone, by text or at the counter: no request needed.

The screen is seven short steps, each with one line saying what to do, and the price beside it (on a phone the total sits at the bottom of the screen: press **See every line**). What most offers never need is under each step''s **More options**, which stays open while something in it is used.

1. **Who is renting and when**: find the renter by name, phone or email, or press **Not on file? Add a new customer** (full legal name, mobile, email for the offer link, date of birth). A customer already on file with the same email or phone is shown with Use: one person, one record. A renter picked from the file shows what is on their record under their name: the licence (class, number, expiry), the home address and the drivers named before, with a licence that has expired or an address over a year old flagged to ask them about. Then the pickup and the return.
2. **Which car**: search by car code, plate or name; each car says Free or Not free for the dates. More options: the rate card and the type and free-only filters.
3. **Where they pick up and return**: at our location, we deliver or collect (the address and distance), an airport or the owner''s location. The fee each one makes shows under it, Automatic or Set by hand.
4. **How damage is covered**: the renter''s own insurance, a credit card or the Protection Plan. Its price can be changed in the Fees table under The price.
5. **Extras**: add-ons, when the car has any.
6. **The price**: the rate sheet price is filled in. More options: another price (a total for the trip or a rate a day, with why), Amounts I type (before or after HST), the total the renter pays, kilometres, a promo code, the deposit and a discount (an Admin), and **Fees**: one table, every fee in the order a lower price cuts it (young driver, Protection Plan, then the rest). Type a new amount in its box to set it by hand; **Reset to automatic** undoes it. Below: how it is paid (card online and a card hold unless you change it under More options).
7. **Send it**: who found this client (sales and customer service), a message, and Text or Email. More options: how long the offer is open, the owner''s view, who found the client (an Admin) and the internal note. Above the button, **Ready to send** or **Missing:** with what is left; press Send and each missing field says what it needs. Press **Send the offer to** the renter, or **Save without sending** to keep it as a request for later. **The offer as the renter sees it** is under the price.

> Good to know: Choices drive the charges. Take off a delivery, a collection, the Protection Plan or an add-on and its fee goes with it, even a fee set by hand: there is nothing to remove in a second place. Choose it again and the fee starts from the automatic amount.

> Good to know: It makes the same request and offer the website makes: the renter approves, signs and pays (or you record the payment), and only then is the car on the calendar. No "request received" email goes to the renter for an offer you send. Staff commissions and statements count it like any other booking.

## Change an offer that is out

The renter has the offer (Offered), or approved it and has not paid (Signing and payment). Open **More actions** on the booking and press **Edit the offer**.

1. Change anything: the car, the dates, the places, the price, fees, the deposit, add-ons, how it is paid. Each changed field is highlighted and the before and after are listed. Amounts I type (Before tax or After tax) and the Total the renter pays (after tax) work as on Send an offer.
2. Write what changed in Message to the renter. How long the offer is open and Email or Text are under More options.
3. Press **Send the update**: the renter gets the new version by email or text (ticked), and the old version no longer counts. Or press **Save without sending** and tell them yourself. After you save, the screen shows the offer as saved.
4. A confirmed booking is changed with **Change the booking** (Propose a change, below).

> Tip: No need to withdraw first. **Withdraw the offer** is only for taking it back for good; **Send again, later expiry** gives the renter more time, and **Renter approved by phone** records a yes given on a call.

## Edit a booking that has started

On a confirmed, on-trip or returned booking (an Admin: a closed one too), press **Edit** at the top of the booking, or **Extend** for a new return only.

1. Change the pickup or the return (extend or shorten: the rental charge is worked out again at this booking''s rates), the car (on trip: the car it leaves goes to Out of service for Fleet to check), the rental charge for the trip, each fee, the kilometres a day, the deposit (an Admin) and the note.
2. Type why, if you like, and tick **Email the renter what changed**, or leave it off for a silent correction. Press **Show the effect**: the dates, rental, total and deposit before and after show, nothing saved yet. Then press **Save the changes**.
3. What is open now shows at once: **Email a pay link** or **Text a pay link** for exactly that amount, **Charge** the saved card (the renter agreed), or record cash or an e-Transfer on the Money tab.

> Good to know: Each edit is kept with who, when, why, before and after (Edits, under the form) and in the booking''s history. A closed booking''s owner split and the staff commission follow. To have the renter accept and sign first, use Propose a change instead.

In the form, type the **Daily rate** and the rental charge follows (the days of the booking times the rate); type one of the two, not both. A car that is not in the fleet is typed in under the car list with **The car is not in our fleet: add it**; it is not on our insurance until an Admin confirms it.

## Restore a version of a confirmed booking

Once a confirmed booking has been changed, Overview, in the folded **Edit the booking** section, shows **Versions of this booking**: the booking before its first change, then one version after each change (a fee changed on its own too), the newest marked current.

1. Find the version to go back to (its dates, days, car, rental charge and total are listed) and press **Restore this version**.
2. The preview shows what changes: the dates, the car, the rental charge, the total, and what the renter would owe or be owed. Nothing is changed yet.
3. Type why, tick **Tell the renter what changed** if they should know, and press **Restore version** with its number. The dates, the car, the rental charge and every fee go back exactly as they were in that version.
4. It is one more change in the history, with your name and the reason. Payments are never touched: a difference is a balance to collect or a credit to settle, as with any edit.

> Good to know: The same checks as Edit: the car must be free for those dates, and customer service and Sales restore only while Program settings let staff change bookings (and fees). A version kept before Release 45 has no fees with it: its dates, car and rental charge go back and the fees stay as they are; the preview says so.

## Fees, a forgotten fee and the balance

On the booking''s Money tab, Fees lists each fee. Press **Change or add a fee**.

1. Type a new amount (for the whole trip, before HST) beside any fee, or choose one not on the booking (the young driver fee shows its price for these dates), or add a charge of its own with or without HST.
2. Press **Save the fees**. The balance shows by part (rental, fees) with the pay link, the saved card and Record a payment beside it.
3. The renter sees the balance on their booking with a Pay button, and pays by card on the secure card form.

> Good to know: Every change is recorded (Changes to the fees): the amount before and after, who and why. Customer service and sales may change fees while Program settings, Staff may change fees, is on. To remove a fee, type 0 and the reason: an Admin removes a charge of its own or the short-notice upcharge even on a confirmed or on-trip booking, and the renter is not told.

> Good to know: Changing the amount of a line on the Money tab changes the booking''s total and balance with it, so no balance appears that nobody owes. An Admin can set the total directly with **Change the total**: the difference goes on the rental charge.

## A renter with only a debit or prepaid card

A credit card is required by default: the deposit must be on a credit card so the deductible can be charged. The pay page tells a renter with only a debit or prepaid card to contact us.

1. On the booking''s Money tab, press **Allow debit and prepaid cards for this booking** and type the reason. Who and when are kept, and the change is in the booking''s history.
2. The booking''s pay page, staff pay links and deposit hold then take a debit or prepaid card, and the renter is told the hold lowers the money available on the card until it is released, which can take several business days.
3. **Require a credit card again** turns it off.

The Money tab shows each card used and its type (credit, debit, prepaid). A booking on credit card rental coverage is always paid on the credit card that carries the coverage, and cannot be allowed. Program settings, **Card types accepted**, can open debit and prepaid cards to every booking.

## Correct a renter''s details

On the renter''s page (People, Renters) or on any of their bookings, **Edit renter**.

1. Correct the name, email, phone, date of birth, licence, home address (start typing to find it) or the staff note.
2. A new email also becomes their sign-in at once (no confirmation needed for a typo you correct); tick **Email the renter a link to set a password** to send one there. Unsigned agreements and offers go to the new address.
3. Press **Save the renter**. An email that another renter has is refused with their name; the same phone is a warning.
4. The same person entered twice? Possible duplicates (same email, same phone, or same name and date of birth) shows under the renter. **Merge into this record** moves the other record''s bookings, licences, cards, payments, documents and messages here and fills any detail missing here; the other record stays, blocked, with the merge in both histories.

## The Money tab: Rental charges and Security deposit

The booking''s Money tab opens on a strip with the three numbers that matter: **Rental due**, **Deposit** (one word: Not collected, Held, Charged, Released or Partly kept) and **Total paid**. Below are two panels, side by side on a computer and one above the other on a phone. Collecting one never touches the other, and every receipt says which one it is.

**Rental charges**: each line of the price and the total, Paid, then Balance due.

1. The one main button, Collect (the amount) rental: choose how. **The card on file** charges it now (Finance or an Admin); **A payment link by text** or **A payment link by email** sends the renter the secure card form; **On this device: hand it to the renter** opens it for the renter to type; **Cash, e-Transfer or another way (record it)** records money received (an e-Transfer, cheque or transfer needs its reference). For: the rental and fees together by default, or one of them. With the card on file, the rental and fees together are one charge with one receipt that lists both (the rental is paid first, then the fees; an insurer''s part and money already received another way are left out). The renter gets a receipt; **Print** prints one to hand over.
2. **A later charge** (before the return): on the card on file, by a link, on this device, or recorded. Choose the **Reason** from the list (Mileage overage, Fuel, Cleaning, Smoking, Late return, Tolls, Tickets/fines, Damage, Missing items, Other) and add a note; Other needs its note. The renter''s receipt shows the reason.
3. **Save a card** saves the renter''s card without charging it. The fees (**Change or add a fee**), failed card payments (**Paid another way**), payments received another way and **Refund** sit in this panel too. The history lists rental payments only.
4. An offer paid another way: once the renter approved and signed and the money is recorded, the booking is confirmed (or press **Confirm the booking**).

**Security deposit**: the amount, how it is taken (a credit card hold, a debit or prepaid card at the standard multiple, a charge, or cash), its status in one word and the next step.

1. Not collected: the one main button, Collect (the amount) deposit. **Hold on the card on file** places the hold now (Finance or an Admin); **A deposit hold link by text** or **A deposit hold link by email**, or **A hold on this device: hand it to the renter**; **Charge the card on file as the deposit** only when no hold can be placed; **Cash or e-Transfer (record it)**. The rental balance is not touched.
2. Before every pickup the deposit hold link is texted to the renter on its own: 24 hours before (at once when the pickup is sooner), for a confirmed booking whose deposit is a card hold with no hold yet. The panel says **Deposit link texted** and when it was opened. No mobile number, or the text not sent: a task **Deposit link not sent**. **Settings**, then Site settings, Deposit link by text: on or off, and the hours.
3. Held, while the car is out: **Release** (an Admin, with the reason), **Keep part (damage/fees)** with the amount and the reason from the list, or **Re-authorize the hold** on the saved card before it lapses (the panel shows when the hold expires). A job re-authorizes it by itself about 24 hours before it expires; if it cannot, Finance and the Admins get the alert **Deposit hold not re-authorized**.
4. **Hold expired**: a card hold lasts about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise. Once it has expired, nothing can be kept from it: the panel says Hold expired, Keep and Release are hidden, and **Charge the card on file instead** opens the later charge with the amount and the reason filled in.
4. After the return: **Settle the deposit** (below).
5. **Waive the deposit** (an Admin, before it is taken), **Change the debit deposit** (any amount of 0 or more, with a reason; 0 waives it, empty means the standard multiple), and **Allow debit and prepaid cards for this booking** sit in this panel. The history lists deposit payments only.
6. A deposit taken in cash or by e-Transfer is given back the same way after the return: Finance gets a task; press **Returned** with the reference or receipt number.

> Good to know: Statements, reconciliation and the deposit settlement read each payment with its method: a cash deposit is never refunded to a card.

## Settle the deposit

The deposit is never given back by itself. Finance or an Admin settles it after the return: on the booking''s Money tab, under Deposit, press **Settle the deposit**. Issue the Check-out statement first.

1. The form shows the deposit, what is still available, the charges owed from the statement and what is taken from the deposit for them. What the deposit does not cover is charged to the card on file; with no card (or a card declined), the renter gets a pay link by email and text, and Finance has a task until it is paid.
2. Tolls and tickets can take up to 7 days to come in. Inside that window the whole rest of the deposit is filled in as the hold-back, until the window ends. To give it back sooner, tick Release now anyway: a toll that comes in later is charged to the card on file.
3. Something still open keeps the whole deposit: an incident, a claim, new damage at the return not priced, damage found later not billed, a toll or ticket on the car during the rental not matched or not charged, a card dispute, or charges not on a statement yet. The form lists them. Only an Admin can release part of it, with the reason; it is recorded.
4. Damage: **Keep the whole deposit (damage)** turns what is left of the deposit into a damage charge, with what was damaged and the photos; the renter is told. **Bill damage** adds a damage charge up to the $2,500 deductible (more goes through a claim): the deposit pays first, then the card on file.
5. Press **Settle**. The money moves at Airwallex at once: the charges are collected and what is not owed is refunded or the hold released. A step Airwallex refuses is tried again by itself, and Finance gets a task if it keeps failing.

> Good to know: A card hold lapses after about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise. While the car is out, or returned and not settled, the hold is collected in full a day and a half before it lapses: that keeps the money, and the settlement refunds what is not owed. A hold that lapses anyway is charged to the saved card, and Finance is told at once.

## A booking

Open **Bookings** > **Bookings**, then a booking number. Or type the number in the search box.

1. Tabs: Overview, Money, Changes, History, and Drivers and documents.
2. At the top, one summary: the dates and places, the car, the renter, the days, the total and who pays. Overview shows it once; the price lines are folded (the Money tab has the payments). Edit the booking (with its versions), Renter details, the Billing schedule and the request with its offers are folded sections: open the one you need.
3. Open tasks for this booking show only when there are some. The Protection card says how damage to the car is covered: **Change protection** shows the three options side by side, each with its price change and the new total. Pick one, add what it needs and the reason, then press the Switch to button.
4. Top right: **Email the renter** and **More actions**, the menu with **Edit the offer**, **Stop blocking the calendar**, **Cancel for the renter**, **Cancel by CarmaCars** and the rest.
5. Under the booking number: **Next step**, what happens next and who does it, with one button for that step (for example **Send the offer**, **Sign on this device** or **Check in the car**); then where the booking is on its way, from Request to Closed, with the dates, the days, the total and who pays.

![](/guides/img/admin-04-booking-desktop-b56b668a.jpg "desktop; size: 1440 960; address: carmacars.ca/admin/bookings/CC-10065; pins: 2 50.0 46.6, 4 85.4 14.5, 5 22.9 26.8")

## Check a car out or in

From the booking, with your phone or a tablet: the same checklist field staff use.

1. A confirmed booking shows **Check in (pickup)** under Check-in, check-out and signing; a booking on rent shows **Check out (return)**. Today lists the check-ins and check-outs due, each with **Check in** or **Check out**.
2. The checklist opens: the ready check, the renter and their licence and card, the odometer (km) and fuel or charge, the keys, the photo set (every side, the wheels, the interior, the odometer and fuel gauge, the plate), damage marks with close-ups, then the renter and you sign.
3. Photos wait on the device without a connection and upload in the background. Each keeps its time, and the place when the device allows location.
4. A field job of the booking is taken over (the history says so); with no job, one is made for you. When done, press **See the photo report**.

> Tip: Fleet, Sales and Customer service check cars out and in the same way from their own booking page.

## The photo report, late returns and the return charges

Under Check-in, check-out and signing, press **Photo report**.

1. The report shows the due-back time, the actual check-in and check-out, Late by (or Overdue by while the car is out), the odometer and kilometres over the allowance, the fuel or charge out and in, every photo with its time and place, and the damage.
2. At check-out the mileage overage and the fuel or recharging are written to the return charges at once. A late return (after the grace period of the fee defaults) is not: it waits for a choice on the booking (see "A late return is a choice"). The fuel is a suggested line: the car''s tank x the fuel missing x the pump price of its grade (Program settings, updated weekly) x 1.25, plus the refuelling fee; an electric car the battery kWh x the charge missing x the price a kWh, plus the fee. A pump receipt entered later replaces it. Fleet and Finance confirm it on the deposit review; it is never charged to a card by itself.
3. Not charging one? Press **Waive** beside it and give the reason: it stays waived if the charges are worked out again.
4. The time was wrong? Press **Correct the check-out time** (or the check-in time) with the reason: lateness follows, a return that is no longer late loses its late charge, and the history keeps both times.
5. The renter gets the same report (without these buttons) by email and in their Documents. Late by shows on the booking and in the Bookings list.

### The renter says the car is back

Every overdue email, text and alert (at the return time, at 15 minutes and the final notice) has a one-tap **I''ve returned the car** link, and the renter''s booking page has the button. The renter can add photos, the odometer, the fuel level and the time they returned it. Sending it stops every overdue notice of the booking at once, the booking shows **Returned, waiting for confirmation**, and Fleet gets an urgent To do: "The renter says the car is back".

1. Open the booking. The card **The renter says the car is back** shows what the renter gave, marked renter-provided, with their photos.
2. Check the car: the return place, the tracker, the photos.
3. Press **Confirm** to complete the trip. Correct the odometer, fuel or return time first if they are wrong: the late charges follow the time you confirm. The renter''s photos join the check-out report.
4. Or press **Deny** and say why. The renter gets your reason by email and text, and the overdue notices start again.

Checking the car in the usual way also completes the trip and stops the notices. Admins, Fleet, Sales, Customer service and field staff can Confirm or Deny.

## Signatures on the spot, or by link

The renter or an additional driver signs the rental agreement on your device, or on their own phone.

1. While a signature is missing, the booking shows **Sign now on this device**, **Email the signing link** and **Text the signing link**.
2. No agreement made yet (the renter has not saved their details at home)? **Sign now on this device** still shows: press **Prepare the agreement to sign now** and it is made on the spot.
3. **Sign now on this device**: confirm the name matches their licence and that you saw the original licence (photograph it if none is on file), then press **Hand the device to** and their name.
4. They read both agreements (CarmaCars'' and Blind Spot''s), tick the statements and sign. Then **Back to the staff view** for the next signer.
5. The record is the same as signing online, and says it was signed in person, collected by you, on your device. It is printed on the signed copy''s signature record page.

## Rental agreements: every version, every field

The booking''s Rental agreements card: the current version of CarmaCars'' and Blind Spot''s agreements, every earlier one, and what is still blank.

1. Once the agreement is signed and countersigned, any change to what it prints makes a new version of both documents by itself: the dates, the price lines, the car, a driver added or corrected, the coverage, the deposit or how it was paid, an address.
2. A change to the dates, the price, the car, the drivers or the coverage option is signed again: the renter (and each driver it affects) gets their link by email and text, and the card shows "Agreement v3 waiting for signature". A correction (a typo in an address, a plate written differently) is filed without signing; the renter gets the corrected copy by email.
3. Check-in makes the "as picked up" copy (time out, km out, fuel out, the car''s plate and VIN, the check-in report), countersigned by whoever checked the car out; check-out makes the closing copy (time in, km in, driven and charged, fuel in, late hours, damage, the return charges, the final totals). Both go to the renter by email.
4. **Every version** lists each one with what changed and both PDFs. **Resend the signing links**, or press the button with their first name beside it to have them sign on your phone or tablet.
5. The card lists what the agreements still print blank (a licence expiry, the insurer''s policy number, the insured vehicle, a VIN). Type the values and press **Save the missing fields**: the agreements follow.
6. Check-in stops while a field a claim needs is blank. An Admin can let it go ahead: type the reason and press **Override**; the reason is in the booking''s history.
7. **Make the agreements again** checks both against the booking at once (they also follow every change by themselves).
8. **Edit the wording** (Admin only) changes CarmaCars'' agreement text for this booking: press **Change** beside a clause, edit its text, say why and press **Save the wording**; **Add** writes Additional terms at the end of Part 2. Only clauses not required by law or the insurer can be removed; the consents are fixed, and Blind Spot''s form (the insurer''s official form) is never changed. Before the renter signs, the agreement is made again; after, the change is a new version they sign, and **Every version** shows each clause before and after.

## Signing that holds up in a dispute

Every signature on the site is made the same way: rental agreements, amendments and new versions (remotely or on your device), and the owner agreements, schedules and forms, a co-owner''s link, the partner, investment and staff agreements.

1. The licence on file is shown. A 6-digit code to their phone or email on file is optional: the signer may press **Verify by code (optional)**, and Program settings, E-signing, **ask for a one-time code** makes it a required first step again (off by default). Without the code, the certificate says the identity was not confirmed by a code.
2. They say they read the documents, initial the key terms (each initials box is saved with **Save initials**; **Clear** takes it back to initial again) (damage and the deductible, the deposit and later charges, fuel, kilometres and late returns, their coverage, cancellation), give three consents (to sign electronically, to receive records electronically, to card charges under the agreement) and draw their signature.
3. Owners, partners, investors and staff do the same for their documents: the code, the reading, the key terms of their documents initialled (for example the Enrollment Agreement''s three confirmations, Form C''s acknowledgments, Schedule C, the staff agreement''s confidentiality), two consents and the drawn signature. Form C''s witness still types their name beside the owner.
4. Each step is recorded with its time, IP address and device, and the place when the device shares it. The signed PDFs end with a certificate of completion; anyone can check a signed file at `carmacars.ca/verify`.
5. Typed names are off. For a signer who cannot draw, an Admin can turn on the accessibility fallback: **Settings** > **Program**, Esign typed fallback.

## Card disputes: the evidence pack

Everything that proves the rental, in one PDF for the card dispute.

1. When a card payment is disputed, the evidence pack is built by itself from the card dispute notice: the signed agreements with their certificates, the check-in and check-out reports with time- and GPS-stamped photos, kilometres and fuel, the licence and the identity check (the selfie match), the IP address and device of each signature, the payments and charges, every message to the renter and their replies, staff notes, earlier trips by the same person or card, and the card checks when the processor gives them. To do gets an urgent task.
2. Every extra charge has its own page: the clause and the agreement version the renter signed, the notice sent before billing with its delivery (sent, delivered, the provider''s message id), the receipts and invoices, the photos, the Tracker readings (the speed series of a speeding charge, the route and the location at the return) and the evidence the registry found.
3. The cover letter is written for the dispute''s reason: fraud, not recognised, not received, credit not processed, duplicate, subscription cancelled or general.
4. Photos are made smaller to fit 4.5 MB, never left out.
5. Open the booking: the Rental agreements card shows the pack. Press **Download** to check it, then press **Send to Airwallex** on the Dispute evidence pack before the evidence date: the renter''s licence and selfie, the condition report photos and the rental facts go to Airwallex on the dispute itself, and the pack is marked submitted. For a pack that goes elsewhere (a bank, an insurer, small claims), send the PDF there and press **Mark submitted**. An alert reaches the Admins 5, 2 and 1 days before the date while it is not submitted.
6. **Build the dispute evidence pack** makes one at any time (an Admin or Finance). For a dispute without a card, the same menu builds **Dispute pack: e-Transfer or cash renter**, **Pack for insurer billing** or **Small claims court bundle** (download it).
7. To set the deadline: on the Rental agreements card open **Dispute evidence pack**, choose the **Evidence deadline** and press **Prepare the pack**. The checklist shows what it holds: the renter''s licence front and back, the selfie, other IDs, the signed agreement, built with all of it, submitted. The Admins get the To do titled Submit the dispute pack, due on the deadline, and the alerts 5, 2 and 1 days before.
8. Another person''s ID (the renter''s partner, a second driver): type **Whose ID** (for example "Partner: full name"), choose the **Photo of the ID** (JPEG or PNG) and press **Add the ID**. It is kept with the booking and the pack is built again with it, beside the renter''s licence and selfie.
9. **Download the pack** to check it, then press **Send to Airwallex** before the deadline (or send it where it goes and press **Mark submitted**). Only an Admin sends or marks it.

## Evidence for every fee

Every fee is charged only with its evidence. The evidence registry (one rule per fee) says what each fee needs and where it comes from by itself:

| Fee | Evidence |
| --- | --- |
| Late return | The return time, the Tracker location at the return, the late notices sent |
| Kilometres, fuel | The readings at pickup and return, and the pickup and return photos |
| Toll | The 407 statement line, and the Tracker route |
| Ticket | The ticket notice PDF |
| Speeding | The Tracker speed readings and map |
| Smoking, cleaning | The guided photos (3 or more) and a written description |
| Damage | The close-ups at the return, compared with the pickup photos |
| Non-return, improper return, theft | The Tracker, the notices, the tow, impound, police or repossession receipts |
| Tires and roadside | The provider''s invoice and photos |
| Add-ons, young driver, delivery | The booking record and the signed clause |

1. A fee whose evidence is missing shows **Needs evidence: not charged yet** on the booking''s Money tab (Evidence for every fee). To do gets a task for Field (in the Fleet queue, titled "Field:"), Fleet or Finance with exactly what to capture.
2. Press **Attach evidence** on the line: a receipt, an invoice, a photo or a notice (photo or PDF), or a note. The evidence is checked again at once.
3. Until it is complete the fee stays off the renter''s statement; the rest of the statement goes as usual. Once complete after the Check-out statement, Finance gets a To do to bill it.
4. An Admin may press **Charge without evidence** with the reason; it is kept on the line, in the booking''s history and in a dispute pack.
5. It applies to every way a fee is added: the return checklist, the deposit review, change_booking_fees in the connector, tolls charged at import and the charges written at the return.

## Return charges

On the Money tab, **Add a return charge** (an Admin, Finance or Fleet). Each amount is a Program setting (Return charges and fee evidence), plus HST, and it is CarmaCars'' revenue, not the owner''s:

- Non-return ($1,000): not back by the deadline of the final late notice. Add the tow, impound, storage or repossession costs as lines at cost. The daily rate, per-day fees and late fees keep running until the car is recovered.
- Improper return ($250 plus costs): left at the wrong place, keys not returned, left unlocked or unsecured, or a drop-off we did not agree to.
- Theft recovery ($1,500 plus costs): the deductible rules of the claim still apply.
- Flat tire, blowout or roadside call-out (tow, boost, lockout, fuel delivery): the actual cost plus $50. Not charged for a mechanical fault that is not the renter''s. "Roadside assistance included" on the site stays true: the line is included, the service costs are the renter''s.

A non-return or theft incident opens a Fleet To do to add the charge once the car is recovered. The agreement clauses (10.6 to 10.8, 11.6) apply to updated agreements without signing again.

## The licence before an offer is accepted

Front, back and a selfie, from the request on.

1. After sending a request the renter is asked for their licence. A licence already on file from an earlier booking is used again while it is valid after the return.
2. The offer cannot be accepted (by the renter, or by you on their word) and nothing is paid until the licence and its expiry date are on file.
3. Review the images as usual with **Review documents**: the card Renter documents is on Review and offer too.
4. The switch is in **Settings** > **Program**, Booking requests and offers: Booking licence required (on), with the selfie (on).

## The licence reader

Every licence photo is read on upload: the back''s barcode first, else the vision model.

1. The renter''s empty licence fields are filled from the read; the renter confirms them. A blurry or cut-off photo is taken again at once.
2. **Review documents** shows what was read and one line per check, Pass or Flag: photos, valid to the return, class accepted, age at pickup, name and date of birth, the Ontario number, front and back, and the main driver''s Ontario licence. Staff still approve.
3. **Settings** > **Program**, Driver''s licence reader: **Approve automatically when every check passes** (off). On: a driver whose front and back both read sharp and every check passes is approved in your name; anything flagged waits for a person.
4. **Primary driver must hold an Ontario licence** (on): a main driver with a licence from elsewhere becomes an additional driver, the booking needs "Primary driver: Ontario licence needed" and pickup is blocked. The renter adds a main driver, who signs on their own link. On the document review, **Let it go (staff) or undo (Admin)**: undo puts the first main driver back; let it go needs a reason.

> Tip: What was read is staff only and is deleted with the licence image. The licence number is never written to the logs.

## Renter documents: licence and proof of coverage

A renter''s licence photos, selfie and proof of coverage (OPCF 27 or a credit card''s rental coverage) are checked before the handover. You check them yourself; no task is needed.

1. A booking with documents waiting is a line on To do: "Check ''s documents for booking ", marked Now when the pickup is within two days. Press **Review documents**.
2. The pop-up shows each driver''s images and the coverage: the insurer, policy number and expiry, or the card, its type and whether the name matches.
3. What to check is written once at the top. One wrong? Open **Reject this one** under it, type the reason the renter reads and press **Reject**: they are asked for a new one.
4. Then press **Approve all**: every image, the proof of coverage and the Protection Plan still waiting are approved in one step. The number in the button is exactly what it approves (an image whose file was removed is not counted), and an image not tied to a driver of the booking is listed under **Other documents**. Anything the system refuses is named with the reason.
5. The same pop-up is on the booking: the card Renter documents (**Review documents**) on Overview and on Drivers and documents.
6. A document already approved or rejected, and each page of the proof of coverage (pink slip, OPCF 27 endorsement page), has **View**: it opens the image (or the PDF) again through a link that lasts one minute, and the view is written to the audit log. After the 90-day removal of identity images the line reads **Removed on** and the date, with nothing to open. Owners never see these documents.

> Tip: Each opening of a renter''s documents is logged. The links to the images last one minute. Field staff can also check a licence in person at the check-in (photos and four checks): the history says "checked in person". Field staff also review the licence images (not the coverage) of bookings on their own jobs in the next 7 days from My jobs, with the same Approve all or a reason to reject: the history says the reviewer''s role, field. Sales review the licence images (not the coverage) of any booking being arranged or under way from their To do or the booking, with the same Approve all or a reason to reject: the history says the role, sales.

## Payments by day

**Money** > **Payments**, the **By day** tab: every payment and refund of a day or a range, by method, the cash drawer and the refunds waiting. Finance has the same screen.

1. Choose From and To and the methods (card, e-Transfer, cash, cheque, platform payout, insurer, bank transfer, pre-authorized debit, other), then press **Show**.
2. Totals by method and for each day; cards read as the card and its last four digits, never a code.
3. The cash drawer: expected (cash in less cash given back) against the count Finance records with **Record the count**; a difference shows over or short.
4. Refunds waiting: every refund asked for anywhere with the policy maths. **Approve** or **Decline** with the reason in the row, then **Issue the refund**.
5. **Export CSV** for the bookkeeper.

## Propose a change to a confirmed booking

The renter gets an email and answers on their booking. The calendar moves only when they accept.

1. Open the booking''s Changes tab. Under Propose a change, set the new pickup, return or car.
2. Leave the price empty: a later return costs what a day of this booking costs (rental, fees and coverage, HST included; the preview shows the price a day). To price it by hand, type a New rental charge before tax, or the new total with HST.
3. Write the Reason, for the renter. They read it.
4. Press **Preview the price**, then **Send to the renter**.

![](/guides/img/admin-05-booking-changes-desktop-97008b21.jpg "desktop; size: 1200 520; address: carmacars.ca/admin/bookings/CC-10065?tab=changes; pins: 1 17.5 33.7, 2 9.2 50.0, 3 38.3 71.2, 4 12.9 91.9")

## Who a booking is credited to

Overview (and Review and offer) shows the Sales credit: the staff member the booking counts for in their sales.

1. A quote or a rental is credited to whoever created or added it. A request from the website is credited to whoever sent its first offer.
2. To give it to someone else, press **Reassign**, choose who (or Nobody), say whether they sourced the client and write the reason. The booking''s history and the audit log keep it, and the deal stays in the same week and month.
3. Sourced means the staff member chose I sourced this client when they entered it, it came with a field staff referral link, or you credited it. Only a sourced booking earns a staff commission. A website request earns none unless you credit someone.
4. Someone said they sourced a website request? The credit line shows the claim: press **Credit them** or **Not theirs**, with a reason.
5. A price typed by hand shows beside the rate-sheet price, with the reason. A price under the floor or past the discount limit is flagged: press **Mark reviewed** once you have looked at it.

> Good to know: A request keeps the lead-time adjustment of the moment it came in ("Short-notice pricing +10%" or "Booked ahead −5%"), through the offer and the payment. To change it, open the booking''s review screen, **More options**, **Lead-time pricing (%)**: a number (0 for none), or empty for the tier of the request. A price typed by hand replaces it.

> Good to know: The rental never goes below the car''s minimum daily rate or above its maximum (its price limits, set by the owner or on the car''s Rates tab), whatever the discount, promo code or lead-time pricing: a line "Minimum daily rate for this car" or "Maximum daily rate for this car" brings it back. Only an Admin allows a price outside them: **More options**, **Allow a price outside the car''s price limits (Admin only)**, with the reason.

> Tip: The renter has 48 hours to accept (and sign the amendment) or decline, with one reminder. Any extra is charged to their Card on File; a lower price raises a refund for your approval.

## Review requests

Every renter is asked for a review by email and text, as they chose, only from 9 am to 9 pm Toronto time. Nothing needs setting up.

| Message | When |
| --- | --- |
| Mid-trip check | Rentals of 2 days or more, 24 hours after the pickup: "How is the car? Reply or call if anything is off." No review ask. |
| Review request | 1 hour after the check-out. It links the review page: the renter taps what they liked, adds a sentence, and gets a short draft to copy and post on Google. |
| Reminder | 24 hours after the request. |
| Final follow-up | 7 days after the request. Nothing more after it. |

1. The booking page has the card Review requests: each message with when it went or when it will go, and why it stopped.
2. **Ask for a review** sends the request now (or at 9 am if it is later than 9 pm), on any booking on a trip, returned or closed. Not twice in 24 hours.
3. On hold: a return or later charge (late return, kilometres, fuel, cleaning, smoking, damage, tolls and tickets) is not settled or waived, or an incident or dispute is open. The request goes by itself once they are. Press **Send anyway** to send it now.
4. **Mark reviewed** stops the messages when the renter tells you they already reviewed.

The messages also stop by themselves when the renter presses "I already left a review", leaves a review on the site, unsubscribes, or a Google review is matched to them. **Bookings** > **Reviews** has the numbers (requests sent, on hold, reviews detected, the average rating), the hold list and the Google reviews to match.

> Tip: The draft is made only from what the renter picked and wrote, and from the booking (the car, how long, delivery or pickup). Everyone gets the Google link, whatever their stars; a renter who gives 3 stars or fewer also sees "Something wasn''t right? Tell us directly".

## What the owner sees, and owner deductions

Each booking on an owner''s or partner''s car shows the card What the owner sees at the top of its page.

1. **Hide from the owner** keeps the booking''s revenue from the owner until the car is returned, or until the owner statement covering it is approved. The owner sees the booking as Booked with its dates, and the calendar still shows the car busy. Add a reason if you like: it is kept in the history.
2. **Show to the owner** shows it now. Approving the statement shows every hidden booking on it by itself.
3. Not shown to the owner is for a booking with no owner revenue (an insurance placeholder, a shareholder''s or the owner''s own use at no charge): the owner sees only that the car is unavailable for those dates. A booking with revenue cannot be set this way.
4. Add a rental and Send an offer have What the owner sees. It starts from Settings > Program, Owners and fleet: Owners see a booking''s revenue (right away by default).
5. On the Money tab, Owner deductions on this booking: **Add a booking expense** (cleaning, repair, fuel, platform fee or other, the amount, the reason the owner reads, a receipt number) comes off before Owner Revenue.
6. **Set the Revenue Share for this booking** applies within the car''s signed terms. Above the terms only an Admin can, with Above the signed terms ticked and the reason. **Back to the car''s terms** undoes it.
7. Add a rental has the same under The car''s owner.

> Good to know: The owner''s statement carries each booking that counts toward the owner''s revenue, at its true amounts, and lists each deduction with its reason, so the payout is always right. A booking billed to the renter always counts. Left out: a booking billed to an insurer and hidden from the owner (while Program settings keep only insurance replacements hidden), an insurer-billed rental that does not block the calendar, and a rental with "Counts toward the owner''s revenue" off. The booking page says when a booking is not part of the owner''s revenue and why. When a booking that was left out starts counting (Blocks the calendar turned on, shown to the owner, or billed to the renter), the owner gets the new booking email once, at that moment. Customer service and sales add deductions only while Program settings let them change fees.

## Email the renter or the adjuster

Press **Email the renter** at the top of a booking, or open its **Messages & history** section.

1. Write a **Subject** and a **Message**, or pick a **Quick reply** to start from (Settings > Quick replies keeps them).
2. Press **Email the renter**. It goes from CarmaCars (bookings@carmacars.ca) and replies come back to the bookings inbox. The renter also sees it in their account and can answer there.
3. On a booking an insurer pays, choose **From**: CarmaCars, or Blind Spot Car Rental (insurance). **Email the adjuster** writes to the adjuster''s email on the booking (Insurance claim), always from Blind Spot Car Rental.

The **Messages & history** section is the booking''s Activity log (release 35): what you and the renter wrote, every email of the booking, the texts, chat, calls, notes, events, payments, documents and visits, newest first, with a chip for each type and a search. The email form is under the log; each email you send shows in the log with your name.

> Good to know: Emails go out through the same daily limit as every email (the line under the form shows today''s use). A message to a renter goes before digests and marketing; past the limit it waits until midnight. To write to a renter from **People** > **Renters**, open the renter: Email the renter is at the bottom, about their latest booking or the one you pick.

### Record the pickup or the return now (details later)
When the car went out or came back but the checklist could not be done (no photos, no time, the renter dropped the keys), the booking''s **Check-in, check-out and signing** card has **Record the pickup now (details later)** on a confirmed booking and **Record the return now (details later)** while the car is on rent. Give the actual time (now, or earlier), the odometer and fuel if you know them, and why. The booking moves on (on rent, or returned), late return charges follow the actual time, and Fleet gets the task **Add the photos and readings for CC-...**. A car overdue or due back today also has **Returned**: on the To do list (Check-ins and check-outs today), on Bookings > Now and at the top of the booking page, which the late return alert opens. It asks only the return time (now, or earlier) and the km and fuel if you know them, and records the return the same way. Once returned, the statement can be issued and the deposit settled; releasing the deposit before the photos are in needs an Admin and a reason. A pickup without the deposit taken needs an Admin to waive it with a reason, and without the renter''s signature on the check-in report an Admin''s reason too. Later, **Add the check-in (or check-out) photos and readings** opens the usual checklist (photos, readings, your signature): the task closes when it is saved.

The Agreement card says **Waiting for the renter''s details** when the renter still has blanks to fill (date of birth, address, mobile, licence, coverage): their account asks for them before signing and paying. No email or text is sent.

### Find a booking
**Bookings** has one search box: type the booking number (CC-1042, cc1042 or just 1042), the renter''s or a driver''s name, an email, a phone number in any format, a plate (spaces do not matter) or a car code, then press Enter. The status filters still apply to what is found.

### Record a card payment taken outside the site
A card taken in the Airwallex dashboard, outside the site, is recorded on the booking''s **Money** tab with **Record card payment**.

1. Choose what it paid: **Rental and fees**, **Rental**, **Fees**, **Later charges** or **Deposit hold**, and where it was taken.
2. Type the **Last 4 digits** and the amount. An Airwallex payment id (int_..., from the payment in the Airwallex dashboard) is optional for a payment: press **Look up** and the amount and last 4 digits are checked against Airwallex.
3. Press **Record it**. A payment confirms a booking waiting for payment, as any payment does.

> Good to know: A deposit hold needs its Airwallex payment id, so it can be captured or released from **Settle the deposit**. It is recorded as held, with the usual release reminders. A deposit hold lapses after about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise.

### Link a payment taken outside the platform
A charge or a card deposit taken in the Airwallex dashboard or through an Airwallex payment link is linked to its booking by an Admin, on the booking''s **Money** tab: **Link a payment taken outside the platform**, in the rental panel or the deposit panel.

1. Paste the Airwallex payment id (int_..., from the payment in the Airwallex dashboard). **Look up** shows what Airwallex says: the amount, paid or a hold, and the card.
2. Press **Link as a rental payment** or **Link as the deposit**.

> Good to know: It must be in Canadian dollars and not already linked. A rental payment may not be more than is open for the rental and fees. A deposit must be the whole deposit: a hold waiting to be captured is kept as held (settle it as any hold), a charged deposit is kept as captured.

### Credit card coverage: the same card
When the renter''s coverage is their credit card, the whole rental (rental and fees) is paid on that same card. The Money tab says which card. Another card on the pay page is refused and refunded at once; a payment by e-Transfer, cash or the like is refused; a card typed by hand needs its last 4 digits and the box **This is the same card**. Deposits and later charges can go on any card. If the renter truly has to use another card or method, press **Allow another card** and give the reason (an Admin).

## Booked as soon as the renter accepts (release 28)

A booking is booked the moment the renter approves the offer. It takes the car on every calendar, the fleet board, the car''s availability and the counts, even before the payment or the pickup is recorded. Payment and the handover show as their own badges: **Booked, payment due** and **Pickup not recorded**. The first renter to approve gets the car: any other open offer on the same car and dates goes back to Requests with a Re-offer To do.

- **Booked, payment due** To do: a booked rental still unpaid within 48 hours of its pickup. Send the pay link, charge the saved card or record the payment.
- Record the pickup To do: a pickup time that passed with nothing recorded, as before.

When you send an offer, **The offer as the renter sees it** sits right under **Send the offer**: check it before you press it.

## Changes after signing: an amended agreement, no new signature

The rental terms (section 15.4) let CarmaCars update a booking after signing: an extension, new dates or times, a price adjustment, a fee, a car swap. The signed agreement keeps applying. Each change makes a new version of the agreement marked **Amended** with the date, carrying the renter''s original signature, and the renter is sent it. Nobody is asked to sign again, except an additional driver who never signed (they sign before driving).

## Check-in and check-out on one screen

On the booking page, **Check in (pickup)** and **Check out (return)** are one screen: the time (now unless you change it), the odometer, the fuel, the photos and a note. Pick many photos at once from the camera roll or take them; tag an angle on any photo if you like. The suggested angles (front, each corner and side, rear, odometer, fuel gauge, interior front and rear, trunk, wheels, any damage) are shown as a plain list to guide you: nothing to tick. Nothing is required but the time; the renter''s own photos are added to the same report, each marked with who took it (the renter or staff) and its angle. The one-screen checklist is the button above it.

## Type into the Blind Spot agreement

On the **Rental agreements** card, **Type into the Blind Spot agreement** shows each box as the form prints it. Change a value and **Save the corrections**: it is drawn in that box, and the insured vehicle, the claim number, the adjuster and missing km or fuel go back onto the booking. **Preview the filled form** opens it with your corrections. The charges can be typed too: the amount and the rate a day of winter tires, the underage fee, CDW, VLF, LDW, T&LDW and PAP/PEC. A box you typed shows the **Original** the form printed, and **Edit log** lists every change with who made it and when. Typed charges do not change the totals: change the booking''s fees to change what is billed.

## Reopen an expired offer (release 28)

An expired offer reopens in one click: **Reopen offer** on the booking or on the **Expired** filter of Requests. The renter gets the usual offer email and text; the offer stays open 12 hours, and never past 1 hour before the pickup, unless you type other hours. Once the renter accepts, the car is held 2 hours for the payment; then the hold ends and, while the car is still free, the renter gets a fresh offer and a text to pay. When the pickup time has passed, the dialog asks for the new pickup and return first. A renter can also press **Ask to reopen this offer**: you get the To do "Renter wants expired offer reopened" and an alert, as for a new request.

An offer sent after its pickup time no longer expires by itself: it expires at its own expiry time (the pickup only counts when the offer was sent before it and the pickup is 2 hours past). The offer screens say **Pickup time has passed: update it** and do not send until you move the pickup.

## One booking page, six sections (release 31)

A booking has six sections: **Overview** (the next step; the review and offer while it is being arranged), **Money**, **Drivers & documents** (with the agreement), **Car & handovers** (the check-in and check-out, the photo report, signing on this device, what the owner sees), **Messages & history** (with the review request) and **Claims & extras** (changes, extensions, add-ons). Customer service, Sales, Fleet and Finance see the sections their work needs. An old link to a tab opens the section that holds it now.

Admin and staff open the same booking page, the same car page and the same listing review: you see every section and button, each staff function sees the parts it works with (Fleet has no Money section; only customer service and you have **Claims & extras**; refunds are asked for by you or Finance). A staff link to a booking opens the same page in the staff portal.

Every list has one search box (it finds names, numbers, plates, phones, emails and VINs) and one row of at most five chips. **Clear** removes every filter; the last one you used comes back next time on this device.

## Charge the renter after the return

Once the car is back, the Money tab has one action for everything owed after the trip: **Charge the renter**.

1. Press **Charge the renter**.
2. Choose the **Reason** from the list and add a note if it helps (Other needs its note). Enter the **Amount**.
3. Read the line under it: it says where the money comes from before anything moves. The deposit hold while it is still valid and covers the amount (the rest of the hold is released at the same time); otherwise the card on file; otherwise a pay link to the renter by text or email.
4. Press **Charge $...**. If the hold expired meanwhile, the card on file is charged instead, with the same amount and reason.

**Release** stays its own button. The renter''s receipt shows the reason.

## A deposit charged to a debit or prepaid card

When the deposit is charged instead of held on a debit or prepaid card (Charge the card on file as the deposit), the renter also pays the **Card processing fee for a debit deposit** (Program settings, 2.9% and $0.30 by default): a separate, non-refundable amount on the same charge. The Money tab''s history and the receipt show it; the deposit refund returns the deposit only.

## What the renter sees still to do

While a booking waits to be signed and paid, the Next step quotes the renter''s own Sign and pay card, for example: The renter sees: "Two steps left: sign the rental agreement, then pay $...". Signed for an older version of the offer counts as not signed: the renter signs the updated agreement on their Sign and pay page.

## Override a pickup or a return that must go ahead (release 33)
Sometimes the trip has to start (or end) even though a check still stops it. On the booking page, a confirmed booking (or one waiting for payment) and a car on rent show **What stops the pickup now** (or the return) with each check in plain words: the deposit not taken, the rental agreement not signed, no renter signature on the check-in report, a licence or identity not verified, the coverage not confirmed, an additional driver who has not accepted, the payment still due, the calendar switch off, the car not marked available, maintenance overdue, the Ontario licence, the fleet insurance policy (when that rule is on in Program settings), the agreement''s claim details, the tracker; at a return, an odometer lower than at pickup.

1. Press **Override and record the pickup** (or the return).
2. Give the actual time (now, or earlier), the km and fuel if you know them, and why the trip must go ahead. The reason is required.
3. Press the button. The pickup (or the return) is recorded at that time, only the checks listed are passed, for this booking and this once. The booking''s history and the audit log say who, when, why and which checks; every Admin gets the alert Override used. A payment still due is not waived: the booking is confirmed with the balance open, and the deposit is still to collect (it is not waived). The photos and readings come later, as with Record now.

When staff (Fleet, customer service, Sales, field staff) need it, they press **Ask an Admin to override the pickup** (or the return) on the same card with the time they recorded. You get the alert Override asked for and a line on the To do: press **Approve** (one tap) and it is recorded with the time they entered, or **Decline** with a note. The request also shows on the booking page, with Approve and Decline.

## Record a past trip (release 33)
A trip that happened but was never recorded (the pickup and the return both passed): on the booking page press **Record a past trip**. Give the actual pickup and return times, the km and fuel at each if you know them, and the reason. Every check that would stop it is overridden as above, in one step: the booking lands in **Returned**, the late return charges follow the actual return time, and the deposit can be settled. The car''s status today is left as it is, and the renter is not sent a "your rental started" email for a trip long over. Fleet gets the task to add the photos and readings. Staff ask for it the same way; you approve in one tap.

## Book it now: an offer that is a booking at once (release 33)
When you send an offer (answering a request, or **Send an offer** without one), tick **Book it now (no renter approval)** above Send. The offer becomes the approved version at once: the booking waits for payment, the car is held for its dates as for any approved offer, and the renter gets one link to the **Sign and pay** page to sign and pay (the "approve your offer" email is not sent). To have them sign and pay with you, open the booking: **Sign now on this device**, then take the card on this device. When customer service or Sales tick it, the offer goes out and you get the alert Override asked for and a To do line: **Approve** in one tap books it the same way. The booking''s history says who booked it and that the renter did not approve it.

Already sent the offer? Tell Claude or the assistant: "Book the offer of CC-10482 now, the renter agreed by phone". Claude''s connector has the tool **Book an offer now**, and **Send an offer** and **Make an offer** take Book it now too; the assistant (Assistant at the top of the menu) takes it in the same sentence as the offer. Each is two steps: you see what will change (nothing is changed yet), then you confirm, and the booking waits for the renter to sign and pay as above. As an Admin it is done at once; when customer service or Sales ask the assistant, it waits for your one-tap Approve.

## A request replaced by a newer one
When a request or offer expired and the renter made a newer one for the same car and dates, the old one is hidden from Requests and keeps its number and history. Both booking pages say so under the title: **Replaced by #CC-10483** on the old one and **Replaces #CC-10482** on the new one, each a link to the other. Customer service, Sales and the other staff pages show the same note.

## Change protection (release 41)

How damage to the car is covered is one control on the booking page: the **Protection** card at the top (Overview and the Money tab). An Admin, customer service and fleet use it on any booking; sales on a request or an offer.

1. Press **Change protection**. A small window lists the three options: **Own insurance (OPCF 27)**, **Credit card coverage** and **Protection Plan**, each with the price difference (the plan shows its price a day times the days, plus HST), the deposit (no coverage rule changes it) and what the renter provides.
2. The rule is the same as on the renter''s page: credit card coverage needs the renter''s card picked from the coverage list, a card that covers this car, and the renter''s confirmation that they pay with it; OPCF 27 needs the renter''s confirmation that they upload their policy; otherwise the Protection Plan. An Admin can tick Admin override: the reason is recorded on the change and in the booking history.
3. Write the reason (required; the renter reads it) and press **Change protection**.

What happens: the booking is repriced at once. More to pay is a balance to collect on the Money tab; less, when the plan was paid, is a refund for an Admin to approve. No money moves by itself. An offer is sent again as a new version; a confirmed booking or a rental in progress gets the amended agreement (the renter signs the new version when the rules ask) and one email. Proof tasks follow the new option. Changes are refused after damage is reported on the booking.

A renter''s request to leave the Protection Plan shows on the same card with their proof (**Open the proof**). Customer service or an Admin presses **Approve** (the change is made and the coverage confirmed) or **Decline** with a note the renter reads. The task "The renter asks to leave the Protection Plan" opens the booking.

## Change the car before pickup

On a request, an offer or a confirmed booking that is not picked up yet, press **Change the car** at the top of the booking.

1. Choose the new car. Only cars free for the whole booking are listed, each with its new total and the difference.
2. Say why the car changes, then press **Change the car**.
3. The price comes from the new car''s rate sheet (its rates, the km included and the rate per km). The coverage, the drivers and the add-ons stay as they are.
4. An offer is sent again with the new car: that offer is the renter''s one email.
5. On a confirmed booking, more to pay is left open: the renter sees **Pay the balance** on their booking, or you send a pay link or charge the saved card from Money. Less to pay becomes a refund that waits for approval, with a To do for Finance. The renter gets one email, **Booking updated**, with the new car and the money.
6. The open handover and return jobs move to the new car. The agreement gets a new version for the renter to sign; its link goes by text.
7. The booking''s history and the audit log keep who changed it, from which car, to which car and why.

Customer service and Admins change any of them; Sales changes a request or an offer; Fleet changes a confirmed booking. Once the car is out, use **Swap car** instead. A booking that changed cars shows **Cars on this booking** on Overview: each car with its dates, its days and its share of the rental, and the one deposit for all of them. The rental and each owner''s share are split by those days.

## The accident card of a booking

Every booking from confirmation to the return shows its **Accident card**: the steps after an accident and the coverage this booking uses.

- OPCF 27: the renter''s own insurer and policy number, from the proof they uploaded.
- Credit card coverage: the card and its coverage provider, from their proof.
- Protection Plan: the provider, the policy number and the claims phone from Settings > Program (Tolls and damage), with the renter''s plan reference.

Press **Print the card** for the printable card. The renter has the same card on their booking. It never shows the fleet policy.

## Close ended trips

A back-dated close sends the renter no email or text. Fleet gets a To do when a trip is still open 2 hours after its return time, and the morning digest lists how many are open.

**Bookings** shows a banner when trips have ended and are not closed; **Close ended trips** lists each one: never picked up in the system, on rent after the return, or returned and never closed. Fleet and Finance have the same page.

1. Tick one or several, then **Mark them**: returned on time, returned late (give the time it came back), or a no-show (an Admin or customer service).
2. Choose the deposit: **Deduct the balance owed**, **Deduct the late fee**, or **Release in full**. A card hold that has expired is marked settled at once (released by expiry: no money moves).
3. If no deposit was taken, an Admin fills **Admin: deposit not taken, waive it because** (the same field is in Record a past trip).
4. Nothing is released by itself: the decision waits under **Deposit decisions waiting for an Admin**, and an Admin presses **Release** (or **Release now (tolls window)**).

## Return charges

A late return is charged per started extra day at the booking''s full daily cost (the rental per day after discounts, plus per-day and per-trip fees such as the Protection Plan, never delivery), and only the started hours after the whole days get the hourly late fee. On the booking''s **Money** tab, each renter line not on a statement yet has **Change amount** (lower) and **Waive**, with the reason; it is in the booking history and the next assessment keeps it. An expired card hold after the return has **Mark settled (released by expiry)**.

## Switching a booking to the Protection Plan (release 43)

**Change protection** > **Protection Plan** uses the car''s own plan price, the same amount the window quotes. It is no longer refused when Fees has no flat Protection Plan amount.

## The Protection Plan priced from RentalCover (release 35)

The Protection Plan stays our product: renters never see the RentalCover name. Without the RentalCover partner key it is priced from the Protection Plan table, as before. Once the key is set, its price comes from a real RentalCover quote for the renter (their dates, their age at pickup, their name and email) plus our markup (20% unless **Settings** > **Program** changes it). The request form asks for the quote once the renter''s details are in, and an offer as you choose option 3; a quote is reused for 15 minutes. A price you type for the plan wins. If RentalCover does not answer, the table price applies.

The plan is offered for a car worth up to $90,000. RentalCover pays up to $50,000 an incident. An exotic car needs a Black Book value or your value. The value used: your override under **Value for the Protection Plan** on the car''s page when set, else the car''s Canadian Black Book value, else an AI estimate from typical listing prices that the site makes by itself (**Refresh the AI estimate** asks again). A car with no value counts as over the limit: the request form, the offer screen and the database then offer only OPCF 27 or credit card coverage.

## Extensions at the all-in price a day (release 35)

An extension costs what the renter already pays, averaged per day: the booking''s total for the booked period (the rental after discounts, every fee, one-time fees like delivery included, and HST) divided by its days, for each added day. A booking of $729.36 for 7 days costs $104.19 for each added day. Added hours under a day cost the hourly late fee with HST, never more than a day. There is no extension discount.

| Where | What happens |
| --- | --- |
| The renter''s **Extend** page | Each option shows the total and the price a day before paying |
| **Edit** on a confirmed or on-trip booking, made longer | The booking''s new total is the all-in price of the longer stay; the per-trip fees stay as booked and the rental charge takes the difference |
| The next period of a long rental | Keeps the rate of the booked period (the rental a day, per-trip fees scaled) |
| An insurer-billed booking | Priced as before |

The extension is one line on the booking, "Extension: 3 days at $104.19/day (all-in)", HST included. Its HST is the booking''s own share of HST, so invoices and the books never add HST on top. Type a rental charge in **Edit** to set another price. Late returns are unchanged: the daily cost of each extra day and the hourly late fee.

## A fixed amount per payment (release 35)

On a weekly, every 2 weeks or monthly plan, an Admin can set **Fixed amount per payment** in **Change the plan**. Each payment is that amount and the last one takes the remainder. The total and the payments already made never change. Leave it empty to split the payments by the days again. A payment of $0 is never shown: when the fixed amount covers the total early, the last period joins the payment before it ($1,850 at $925 every 2 weeks is 2 payments).

## A payment plan''s first payment confirms the booking (release 48)

On a weekly, every 2 weeks or monthly plan, the booking is confirmed once the first payment is paid, by a pay link, the saved card or a payment you record. The rest is collected by the plan, as on a confirmed booking.

## Change the car of a booking partly paid (release 48)

A booking waiting for payment that already has a payment can be changed with **Edit** on its Overview, as a confirmed booking is: another car, the dates, the places. The car changes with the price as it is, new dates are priced at the booking''s own rates, and every payment stays recorded. The new car and dates must be free. Edit the offer is for a booking with nothing paid yet.

> Good to know: Claude''s connector does the same with `change_booking`, and lets a main driver keep a licence from outside Ontario on one booking with `licence_let_go` (your **Let it go**, with the reason). Both show a preview first.

## The request as sent and every offer (release 35)

On a request or a booking, **Original request, as the renter sent it** shows the car, dates, places, coverage, add-ons, note and the price the renter saw, exactly as sent; staff changes never touch it. **Offer history** lists every offer version, newest first: its status, who sent it and when, the car and dates, the message, how the total moved, and the price breakdown.

1. To go back to an old version, press **Revert to this offer** on it. Its car, dates, price, deposit, discount and fees load into the review as a new offer, highlighted.
2. Check the price, then send it in step 3. Nothing changes until you send.

The **Coverage** line at the top says what the renter chose (own insurance OPCF 27, credit card, Protection Plan) and its proof: not sent yet, waiting for review, confirmed, or rejected with the reason.

## Send an offer in three steps (release 35)

1. **Car and dates**: the renter, the dates, the car and where they pick it up and return it.
2. **Price**: filled in from the rate sheet with the checkout''s fees and discounts. Change it only if you agreed another price.
3. **Review and send**: what changed, the message and how the link goes.

Rarely used options (billing an insurer, how it is paid, the calendar) are under **More options**. Send waits while the price is being worked out again after a date change, and one tap sends once.

## Book instantly or Request to book (release 50)

Renters choose on the car page and in the booking form. **Request to book** lands in your requests as always. **Book instantly** (Rewards Gold renters: a complete profile and a verified ID make a renter Gold at once) books and goes to Sign and pay; when the database cannot book it at once it lands in your requests with the chip **Asked to book instantly** and the reason on hover: answer it first, with a pay link or an offer.

## The owner''s own trip, instant bookings and Book it now (release 35)

- **Owner booking ($0)**: the owner booked their own car. There is nothing to price or send; get the car ready.
- **Instant (repeat renter)**: a Gold renter or above (Rewards, release 40) with a verified licence and nothing owing booked an available car at once and went straight to sign and pay. A renter with a complete profile (legal name, date of birth, home address, mobile) and a verified ID is Gold at once, whatever their points. An Admin can take a renter''s instant booking away with **Take instant booking away**, on the booking page or on the renter''s page.
- **Any car, any time** (release 40): a Platinum renter asked for dates the car shows as taken. Fleet gets an urgent task due within 4 hours: confirm it, offer an equivalent car or an upgrade, or decline with a reason. Never cancel or move another renter''s confirmed booking for it. The task closes when the request is answered.
- **Book it now** pressed by staff waits for an Admin''s one-tap approval.

## Emergency contact, files and rideshare documents (release 35)

The booking shows the renter''s **Emergency contact** when they gave one: call them when the renter cannot be reached. The **Documents** tab of the booking has **Photos and files**: what the renter added (insurance slip or policy, receipts, tickets, tolls, damage photos) next to the check-in and check-out photos, labelled by stage. You see who added each file and when, and every view is logged. A receipt with an amount raises an Admin To do, a ticket or toll a Finance To do, anything else a customer service To do; pick **Attach to** to tie a file to the toll, claim or cost line it belongs to. You can remove a file. Rideshare and delivery driving are welcome (rental agreement, section 10.3): never tell a renter it is not allowed. When a renter makes **rideshare documents** (Uber, Lyft, DoorDash and others), you get an alert and the booking shows the letters they made.

## Offers, coverage, delivery and fuel (releases 35 and 36)

- Sending an offer is three steps: car and dates, price, review and send. Every request shows the renter''s original request as sent and every offer version, with who sent it and when; reverting loads an old version as a new offer to send.
- Instant booking: a verified Gold renter or above books an available car at once, signs and pays; the booking is marked Instant (repeat renter), and an Admin can take instant booking away from a renter.
- Card coverage is checked against the car: the card, the car''s value, its type and the rental length. A card that does not cover it cannot be approved. OPCF 27 needs both the pink slip and the endorsement page.
- Delivery is priced by distance from the company''s address (1571 The Queensway, Unit D, Toronto): a base, the kilometres included and a rate per km, all in Program settings; a car''s own fee stays as an override.
- The fuel line at the return is suggested from the car''s tank, the weekly pump price and a multiplier, plus the refuelling fee, and checked on the deposit review before any charge.
- Owner price limits: the daily minimum and maximum of a car or an owner hold every price, discount and offer; only an Admin can allow one request outside them, with a reason.
- Rideshare and delivery work is allowed with the documents the renter makes on their booking page (rental agreement copy, coverage letter, vehicle letter); staff get an alert when they are made. The secondary contact shows on the booking.
- Mid-trip review ask: halfway through a trip of several days, the renter gets one short message asking how it is going; a problem they report becomes a To do for customer service.
- A car that has only test bookings can be deleted by an Admin; the test bookings go with it. A car with a real booking cannot be deleted.

## Check-in and check-out on one screen (release 42)

**Start the check-in (pickup)** and **Start the check-out (return)** on the booking, and **Check in** or **Check out** on the To do list, open the same screen field staff use, made for a phone held in one hand:

1. Every part is on one page in the order you do it, with a green tick once it is complete: the ready check, the renter, licence and card (one tap each), the odometer, fuel and keys, the photos, damage, the tracker, then the signatures.
2. What is known is filled in: the odometer and fuel from the Tracker when it reported in the last 30 minutes (else from the car''s last report), the keys, and Standard for the cleanliness of a return. Check each against the car and change what differs.
3. Photos are one tap each: **Take this photo** always shows the next angle.
4. What is optional is folded away: new damage, a note, belongings, a renter who is not there or will not sign.
5. The button at the bottom says what is still needed (for example "Next: Odometer") and takes you to it. When everything is in, press **Hand over the keys** or **Complete the return**.

Nothing was dropped: the condition report still needs every photo, the readings and the signatures, and the database refuses a handover with anything missing. Leave the page and come back: your answers and photos are still there.

**Check in with photos already taken (from the gallery)** is still under the button, for a car that was photographed earlier.

## A late return is a choice (release 42)

A car that comes back after the grace period is never charged by itself. The booking shows **Late return** with how late the car was and five choices, each with what it costs:

1. **Charge as an extension**: every started day late at the booking''s daily rate, as an extension would have cost.
2. **Charge extra days**: you choose the days, from 1 up to the started days, at the daily rate.
3. **Charge the late return fee**: the fee of the rental terms (whole days at the daily rate, the started hours after them at the hourly fee, capped a day).
4. **Charge a custom amount**: type the amount before tax and what it is for. The renter sees the reason.
5. **Waive it**: no charge, with the reason.

Press **Save the late return charge**. The charge goes on the return statement and is taken as every return charge is: from the deposit, then the card on file, then a pay link. The renter gets a message on the booking that says what was chosen, and the booking history keeps who chose and why.

Until someone chooses, nothing is charged for the late return and Fleet has the To do "Late return: choose the charge". Field staff can choose on the return screen as they complete the return.

> Good to know: A custom amount above your single limit, and a waiver by anyone other than an Admin, Finance or Fleet, waits for an Admin: they get the To do "Late return: approve the charge" and press **Approve as asked**, or choose another way. Only an Admin changes a late return that is already decided, and not once it is on a statement or paid.

On **Close ended trips**, marking a trip returned late and choosing **Deduct the late fee** is the same choice of the late return fee, made there. The other deposit choices leave the late return to be chosen on the booking.

## Picked up, deposit pending (release 48)
Staff who record handovers, and you, can let a car go with the deposit still owed, with the reason (Record the pickup now, the one-screen check-in, the field job, or **Deposit not taken: let the car go owing it** before the full check-in). The booking goes on rent and shows **Deposit pending $X** beside its status for every role, with who let it go and why. Each morning from the deposit hold hour the saved card is tried for the hold once; if it fails or there is no card, the deposit link goes to the renter. After 48 hours still unpaid you get the To do **Deposit still owed** and an urgent alert, both opening the booking''s Money tab. Taken, waived or the car back: it ends by itself. Program settings, **A car out with the deposit owed: try the saved card each morning, then send the deposit link**, turns the morning tries off. From Claude''s connector: record_handover with `deposit_pending: true` and `deposit_pending_reason`, previewed then confirmed.

## Long-term rentals paid weekly

For a renter who keeps the car week after week and pays each week:

1. Open the booking (confirmed, or the car already out). On the Overview or Money tab, the **Long-term, paid weekly** card: press **Turn on**. If the car has another booking or a block after the return, the card names it: move that first.
2. From now on the car stays out on the calendar and on the site until the renter gives notice. You never extend the return by hand.
3. Each week, when the renter pays cash or e-Transfer, use **Record a payment** for the rental as usual: the amount is the next week''s price, and the return moves 7 days.
4. 48 hours before the return (Program settings, **Long-term weekly rentals: hours before the return**), if the next week is not paid, the renter gets a pay link by text (else email) and you get a To do. Paying the link moves the return too, and the To do closes by itself.
5. When the renter gives notice, press **End rental on** and pick the last day. The last week stops on that day and the car shows free after it. Leave the date empty to go back to until notice.
6. **Turn off** makes it a normal booking again: the car shows free after the current return.

Claude''s connector does the same: `change_booking` with `changes.rolling_weekly` true or false, and `changes.rolling_end_on` for the last day; `record_payment` records the week.

## Payments by e-Transfer or cash, deposits and tips

1. **Record a payment**: a payment of the whole total pays every line of the booking (the rental, short notice, the young driver fee, the Protection Plan), whichever part you record it for. When nothing is open, a booking waiting for payment is confirmed by itself.
2. **The deposit by e-Transfer or cash is doubled**: twice the car''s deposit by default (Program settings). The Security deposit card shows both amounts ("Credit card hold $300.00; e-Transfer or cash $600.00 (2x)"), and the renter sees them on the offer and the pay page before paying.
3. **Collect the deposit** > Cash or e-Transfer: leave the amount empty to take what is owed. Less is recorded as a part (the card says **under, still owed $X** and **Collect the $X still owed** takes the rest); more is held and given back with the deposit (**over, to return $X**).
4. **Change the deposit** on Edit booking (an Admin, with the reason), even while the booking waits for payment: the Money tab, the deposit link and Collect $X deposit follow at once.
5. **Voided a deposit by mistake?** After the void the deposit is **Not collected** again everywhere (the header too): record it again.
6. **Tips**: the renter can add one when paying, on the receipt and from the after-trip email. A tip in cash or by e-Transfer: **Tips** > **Record a tip**. Half goes to the booking''s salesperson and half to the staff member at the handover; with no staff salesperson (a direct booking) CarmaCars keeps that half; one person who did both gets it all. An Admin can give one tip another split (**All to ...**, **Back to the usual split**). A tip is never part of the rental or the owner''s share.
7. A greyed-out button says under it what to do first.
8. **Documents** > **Approve** names what it approves ("Approve the proof of coverage", "Approve all 3: licence front, licence back and selfie"). A booking with one driver reads **No additional drivers** in the checklist, and **Licence and selfie verified** ticks as soon as Documents shows every image approved.
9. Every tip, who got what and CarmaCars'' share: **Money** > **Tips**.

## Possible wrong person at pickup

At a pickup, staff (and a renter checking in alone) can take a photo of the licence the person is holding. It is compared with the licence and selfie on file (name, licence number, expiry and face), and the card shown is compared with the card on file by its last four digits and its name. The card is never photographed.

1. A mismatch raises an urgent To do, **Possible wrong person at pickup**, for Fleet and for Admin, with what did not match, and a staff alert. The booking page shows the same mark at the top, with each line of the check.
2. Open **Review the licence** on the booking: the photos taken at the pickup are listed with the licence and selfie on file. Press **View** on each to compare them side by side.
3. Call the staff member at the car if the keys have not been handed over. Finish the To do once you have looked: the mark on the booking goes with it.
4. On a rental covered by the renter''s credit card, a card that is not in the renter''s own name is also raised as **Coverage problem at pickup**.

> Good to know: The check is optional and never stops a handover by itself. Every check, matched or not, is kept as evidence and goes into the dispute pack.

## Check e-Transfer (release 49)

Sales cannot record payments. When a renter says they sent an e-Transfer, the rep uses **Renter sent an e-Transfer** on the booking''s Money tab with the amount, what it covers and a screenshot. Finance and the Admins get the alert and a To do; on Today, **Confirm received** records it (as Record a payment does, method e-Transfer) and confirms a booking waiting for payment, and **Not received** sends it back to the rep with the reason. **See the screenshot** opens the booking''s Money tab. The connector''s etransfer_check does the same, previewed then confirmed.

## Sample-car requests and renter notes (release 50)

1. A request for a sample car (an example car on the site, not a real one) is in **Requests and offers** with the other requests, marked **Sample car: not a real car**, with up to three real cars free for the dates, the same class first. Press a car or **Send an offer** to offer it with the renter''s dates; **Open the enquiry** opens the lead, where an outcome takes it off the queue.
2. Renters add notes to an open request from their account. The latest shows on the request''s row; every note is on the booking under The request as sent, as **Notes added**. You get an alert for each one.
3. **Who referred you?** on the request form: the renter chooses a salesperson, a field staff member or a referral partner. A salesperson is credited with the sale (sourced, by referral) when nobody is credited yet; field staff and partners get their referral as with their code. The booking''s history says who the renter named.
4. **Give to** on an extension and **Reassign** list every salesperson, field staff with Sales included.
5. An extension or a weekly payment is handled by whoever started it: a salesperson who started it earns on it; one the renter asked for, the weekly job made or you handled goes to Admin with no commission. Use **Give to** to give one to a salesperson.

## No card processor: confirm pay later, or a car already out

While card payments are off (Settings: **Card payments**), renters pay by Interac e-Transfer, direct deposit or cash; the pay pages, pay links, invoices and the renter portal show the e-Transfer address and the direct deposit details from Settings (**Invoices: how to pay CarmaCars**), and no card button.

- **Confirm, pay later** (on a booking waiting for payment, Admins): type why. The booking is confirmed with the rental and the deposit still owed, the reason goes in its history, and Finance gets a To do to collect them. The pickup can then be recorded with the deposit owed.
- **Car already out: record the pickup** (an offer, a booking waiting for payment or a confirmed one, Admins): give when the car went out (a time in the past), why, and the km and fuel if known. In one step the offer is booked, the booking is confirmed pay later and the pickup is recorded at that time; the booking is on rent and the renter''s incident card works at once.
- Set the coverage as usual on the booking (**Protection**): with **Own insurance (OPCF 27)** the renter is asked to upload the policy and the OPCF 27.
- A booking that ended without its pickup recorded no longer blocks its car: the conflict list names it as a note, and Fleet''s To do asks to record the handover and the return, or a no-show.
', 'Requests, offers and bookings', 'See what is out, coming back and owed now; send an offer with or without a request, change it in place, take payments by part, run a booking.',
  'A booking starts as a request from the website, or as an offer you send yourself to a customer on the phone. You check it, adjust it and send the offer; an offer that is out is changed in place. After that, the booking page holds the money, documents, changes and history.

## Bookings now: what is out, coming back and owed

Open **Bookings**. It opens on **Now**, one screen that refreshes by itself every 30 seconds. Every time is Toronto time.

1. The numbers at the top: cars out now, due back today, overdue, going out in the next 72 hours, payments due in the next 7 days (with the total) and free cars. Tap one to jump to its list.
2. **Out now**: every car on rent, overdue returns first in red. Each shows the car (photo, code, plate), the renter with **Call** and **Text**, when it was picked up, when it is due back with a countdown, the payment plan and the next payment, the deposit held, and the km and fuel at pickup. Filter by Overdue, Due today or Payment due.
3. A confirmed booking whose pickup time has passed with no check-in recorded is listed as out, with **Out (pickup not recorded)**. The car most likely left. Press **Mark picked up**: it records the pickup at the booked time (change it if the car left at another time), the booking goes on rent, and Fleet gets a task to add the photos, km and fuel. The usual checks stay: the deposit taken (or an Admin waives it with the reason), the renter''s signature (or an Admin''s reason), the agreement''s details, every driver verified and the coverage confirmed. If one is missing, the reason is shown.
4. **Coming back**: overdue, today and tomorrow, by the time each is due.
5. **Going out**: confirmed pickups in the next 72 hours, delivery or pickup, with ticks and crosses for the licence, the signed agreement, the payment, the deposit (a clock until the morning of the pickup day, when the hold is placed on the card on file) and the check-in photos (done at the handover).
6. **Money due**: every rental payment due in the next 7 days or overdue, the amount, the plan and which payment it is (for example 3 of 4).
7. **Free now**: cars available and not out, the longest idle first, with the next pickup; then the cars in maintenance or cleaning. Partners'' cars are counted apart.

> Good to know: Placeholder bookings never show on Now.

### Payment plans

A rental is paid in full at pickup, weekly, every 2 weeks, or monthly. A rental longer than one period (30 days) pays each period by itself. To change it, open the booking, then the **Payment plan** card on Overview or Money, and press **Change the plan**. Each payment is its share of the total by its days, due on the day it starts. An insurer-billed rental shows **Insurer billed** and is never in Money due unless the renter owes a part. Admins, customer service and finance change the plan; fleet sees it.

## All bookings

The **All bookings** tab of Bookings has the search (booking number, name, email, phone, plate or car code), the status (All, Out now, Booked, Returned, Cancelled; closed bookings are found with the search, which also finds the insurer). **Out now** shows the bookings on rent and those whose pickup passed without a check-in, together. Each booking is one row: its number and status in plain words, the car with its photo, the renter with **Call** and **Text**, the dates, the money (paid up, to pay, overdue, insurer billed) and Bill to.

## The request queue

Open **Bookings** > **Requests and offers**. The oldest waiting request is at the top.

1. The numbers at the top: waiting for an offer, past the reply target (red), offers out, accepted but not paid, and offers expired. Each one is a filter: press it and the list shows just those, with the matching chip below marked as chosen.
2. One queue, the most urgent first: the longest wait, then offers accepted but not paid, then offers out by when they expire. Each row has the car with its photo, the dates, the price, the renter with **Call** and **Text**, the licence (verified, to review, or not uploaded yet), who is answering it, and one button: **Send offer**, **Follow up** or **Open**. **Decline** sits beside **Send offer**.
3. Waiting shows how long the renter has waited ("12 min", "3 h", "2 days"); red means past the first reply target (5 minutes, set in Program settings). **Promise** counts down the 2 hours the site promises the renter.
4. Filter by Active, New, Changes asked, Offer out, Accepted, not paid or Expired. The list remembers your last choice on that device; **Active** always shows the whole queue and replaces what it remembered. When the same renter asks for the same car for overlapping dates again and the earlier request or offer expired, only the newest is listed: the older ones are linked to it and leave Requests (they keep their history). An expired offer leaves the active queue 48 hours after it expired, or once its pickup time passed; Expired lists the ones from the last 7 days. After 7 days an expired offer leaves Requests and offers and becomes a renter lead, once, in Sales and marketing > Leads > Renter leads (Expired offers), with the car and the dates the renter wanted and a To do for Sales to win them back. An offer still out when its pickup time passes expires by itself.

![](/guides/img/admin-02-requests-desktop-6521282d.jpg "desktop; size: 1440 820; address: carmacars.ca/admin/requests; pins: 1 38.9 29.9, 2 22.2 43.3")

> Good to know: A request whose pickup time passes without an offer expires by itself, with a note in its history. The renter is not emailed unless "Email the renter when their request expires that way" is on in Program settings.

## Answer a request with an offer

1. The Review and offer tab shows the request as the renter sent it. The offer is already filled in from the request and the rate sheet: the price is on the right.
2. Nothing to change? Go to the message. To change the car, the dates, the rate type, the places, the rates and fees, the deposit or extras, open Change the car, dates, price or extras (only if needed). A place changed away from a delivery or a collection takes its fee box and its fee with it.
3. The price on the right updates as you change things. Above the button, one line says what the renter gets: the car, the dates, the total due at booking, and whether the car is free.
4. Add a message, then press **Send the offer**, the one main button at the bottom (Send the offer under Next step takes you there). How long it stays open, Email or Text and Book it now are under More options, inside the change section.

![](/guides/img/admin-03-booking-review-desktop-353f3707.jpg "desktop; size: 1200 1550; address: carmacars.ca/admin/bookings/CC-10069?tab=review; pins: 1 5.0 6.5, 2 7.5 45.8, 3 74.2 42.6, 4 76.7 98.1")

5. Changed fields but not ready to send? Press **Save without sending**. The panel "The offer as the renter sees it" shows the result.
6. Can''t do it? Press **Decline** and fill in Reason and any alternative.
7. Need an answer first? Press **Ask the renter** to send a question.

![](/guides/img/admin-03-booking-review-desktop-4dd4ed06.jpg "desktop; size: 500 80; address: carmacars.ca/admin/bookings/CC-10069?tab=review; pins: 6 41.2 52.5, 7 18.0 52.5")

Opening a request takes it for you: everyone else sees "Being answered by" your name and since when, with Send the offer and Decline off, until you send, decline or leave (20 minutes, renewed while you work; Program settings). Press **Take over** to answer one someone else holds; it is noted in the history. A second answer is refused with who answered and when. A request from the website opens to Sales after 15 minutes (Program settings); until then Admins, customer service and fleet answer it.

## Send an offer without a request

Press **Send an offer** at the top of Bookings, or **Send an offer without a request** on Requests and offers. For a customer on the phone, by text or at the counter: no request needed.

The screen is seven short steps, each with one line saying what to do, and the price beside it (on a phone the total sits at the bottom of the screen: press **See every line**). What most offers never need is under each step''s **More options**, which stays open while something in it is used.

1. **Who is renting and when**: find the renter by name, phone or email, or press **Not on file? Add a new customer** (full legal name, mobile, email for the offer link, date of birth). A customer already on file with the same email or phone is shown with Use: one person, one record. A renter picked from the file shows what is on their record under their name: the licence (class, number, expiry), the home address and the drivers named before, with a licence that has expired or an address over a year old flagged to ask them about. Then the pickup and the return.
2. **Which car**: search by car code, plate or name; each car says Free or Not free for the dates. More options: the rate card and the type and free-only filters.
3. **Where they pick up and return**: at our location, we deliver or collect (the address and distance), an airport or the owner''s location. The fee each one makes shows under it, Automatic or Set by hand.
4. **How damage is covered**: the renter''s own insurance, a credit card or the Protection Plan. Its price can be changed in the Fees table under The price.
5. **Extras**: add-ons, when the car has any.
6. **The price**: the rate sheet price is filled in. More options: another price (a total for the trip or a rate a day, with why), Amounts I type (before or after HST), the total the renter pays, kilometres, a promo code, the deposit and a discount (an Admin), and **Fees**: one table, every fee in the order a lower price cuts it (young driver, Protection Plan, then the rest). Type a new amount in its box to set it by hand; **Reset to automatic** undoes it. Below: how it is paid (card online and a card hold unless you change it under More options).
7. **Send it**: who found this client (sales and customer service), a message, and Text or Email. More options: how long the offer is open, the owner''s view, who found the client (an Admin) and the internal note. Above the button, **Ready to send** or **Missing:** with what is left; press Send and each missing field says what it needs. Press **Send the offer to** the renter, or **Save without sending** to keep it as a request for later. **The offer as the renter sees it** is under the price.

> Good to know: Choices drive the charges. Take off a delivery, a collection, the Protection Plan or an add-on and its fee goes with it, even a fee set by hand: there is nothing to remove in a second place. Choose it again and the fee starts from the automatic amount.

> Good to know: It makes the same request and offer the website makes: the renter approves, signs and pays (or you record the payment), and only then is the car on the calendar. No "request received" email goes to the renter for an offer you send. Staff commissions and statements count it like any other booking.

## Change an offer that is out

The renter has the offer (Offered), or approved it and has not paid (Signing and payment). Open **More actions** on the booking and press **Edit the offer**.

1. Change anything: the car, the dates, the places, the price, fees, the deposit, add-ons, how it is paid. Each changed field is highlighted and the before and after are listed. Amounts I type (Before tax or After tax) and the Total the renter pays (after tax) work as on Send an offer.
2. Write what changed in Message to the renter. How long the offer is open and Email or Text are under More options.
3. Press **Send the update**: the renter gets the new version by email or text (ticked), and the old version no longer counts. Or press **Save without sending** and tell them yourself. After you save, the screen shows the offer as saved.
4. A confirmed booking is changed with **Change the booking** (Propose a change, below).

> Tip: No need to withdraw first. **Withdraw the offer** is only for taking it back for good; **Send again, later expiry** gives the renter more time, and **Renter approved by phone** records a yes given on a call.

## Edit a booking that has started

On a confirmed, on-trip or returned booking (an Admin: a closed one too), press **Edit** at the top of the booking, or **Extend** for a new return only.

1. Change the pickup or the return (extend or shorten: the rental charge is worked out again at this booking''s rates), the car (on trip: the car it leaves goes to Out of service for Fleet to check), the rental charge for the trip, each fee, the kilometres a day, the deposit (an Admin) and the note.
2. Type why, if you like, and tick **Email the renter what changed**, or leave it off for a silent correction. Press **Show the effect**: the dates, rental, total and deposit before and after show, nothing saved yet. Then press **Save the changes**.
3. What is open now shows at once: **Email a pay link** or **Text a pay link** for exactly that amount, **Charge** the saved card (the renter agreed), or record cash or an e-Transfer on the Money tab.

> Good to know: Each edit is kept with who, when, why, before and after (Edits, under the form) and in the booking''s history. A closed booking''s owner split and the staff commission follow. To have the renter accept and sign first, use Propose a change instead.

In the form, type the **Daily rate** and the rental charge follows (the days of the booking times the rate); type one of the two, not both. A car that is not in the fleet is typed in under the car list with **The car is not in our fleet: add it**; it is not on our insurance until an Admin confirms it.

## Restore a version of a confirmed booking

Once a confirmed booking has been changed, Overview, in the folded **Edit the booking** section, shows **Versions of this booking**: the booking before its first change, then one version after each change (a fee changed on its own too), the newest marked current.

1. Find the version to go back to (its dates, days, car, rental charge and total are listed) and press **Restore this version**.
2. The preview shows what changes: the dates, the car, the rental charge, the total, and what the renter would owe or be owed. Nothing is changed yet.
3. Type why, tick **Tell the renter what changed** if they should know, and press **Restore version** with its number. The dates, the car, the rental charge and every fee go back exactly as they were in that version.
4. It is one more change in the history, with your name and the reason. Payments are never touched: a difference is a balance to collect or a credit to settle, as with any edit.

> Good to know: The same checks as Edit: the car must be free for those dates, and customer service and Sales restore only while Program settings let staff change bookings (and fees). A version kept before Release 45 has no fees with it: its dates, car and rental charge go back and the fees stay as they are; the preview says so.

## Fees, a forgotten fee and the balance

On the booking''s Money tab, Fees lists each fee. Press **Change or add a fee**.

1. Type a new amount (for the whole trip, before HST) beside any fee, or choose one not on the booking (the young driver fee shows its price for these dates), or add a charge of its own with or without HST.
2. Press **Save the fees**. The balance shows by part (rental, fees) with the pay link, the saved card and Record a payment beside it.
3. The renter sees the balance on their booking with a Pay button, and pays by card on the secure card form.

> Good to know: Every change is recorded (Changes to the fees): the amount before and after, who and why. Customer service and sales may change fees while Program settings, Staff may change fees, is on. To remove a fee, type 0 and the reason: an Admin removes a charge of its own or the short-notice upcharge even on a confirmed or on-trip booking, and the renter is not told.

> Good to know: Changing the amount of a line on the Money tab changes the booking''s total and balance with it, so no balance appears that nobody owes. An Admin can set the total directly with **Change the total**: the difference goes on the rental charge.

## A renter with only a debit or prepaid card

A credit card is required by default: the deposit must be on a credit card so the deductible can be charged. The pay page tells a renter with only a debit or prepaid card to contact us.

1. On the booking''s Money tab, press **Allow debit and prepaid cards for this booking** and type the reason. Who and when are kept, and the change is in the booking''s history.
2. The booking''s pay page, staff pay links and deposit hold then take a debit or prepaid card, and the renter is told the hold lowers the money available on the card until it is released, which can take several business days.
3. **Require a credit card again** turns it off.

The Money tab shows each card used and its type (credit, debit, prepaid). A booking on credit card rental coverage is always paid on the credit card that carries the coverage, and cannot be allowed. Program settings, **Card types accepted**, can open debit and prepaid cards to every booking.

## Correct a renter''s details

On the renter''s page (People, Renters) or on any of their bookings, **Edit renter**.

1. Correct the name, email, phone, date of birth, licence, home address (start typing to find it) or the staff note.
2. A new email also becomes their sign-in at once (no confirmation needed for a typo you correct); tick **Email the renter a link to set a password** to send one there. Unsigned agreements and offers go to the new address.
3. Press **Save the renter**. An email that another renter has is refused with their name; the same phone is a warning.
4. The same person entered twice? Possible duplicates (same email, same phone, or same name and date of birth) shows under the renter. **Merge into this record** moves the other record''s bookings, licences, cards, payments, documents and messages here and fills any detail missing here; the other record stays, blocked, with the merge in both histories.

## The Money tab: Rental charges and Security deposit

The booking''s Money tab opens on a strip with the three numbers that matter: **Rental due**, **Deposit** (one word: Not collected, Held, Charged, Released or Partly kept) and **Total paid**. Below are two panels, side by side on a computer and one above the other on a phone. Collecting one never touches the other, and every receipt says which one it is.

**Rental charges**: each line of the price and the total, Paid, then Balance due.

1. The one main button, Collect (the amount) rental: choose how. **The card on file** charges it now (Finance or an Admin); **A payment link by text** or **A payment link by email** sends the renter the secure card form; **On this device: hand it to the renter** opens it for the renter to type; **Cash, e-Transfer or another way (record it)** records money received (an e-Transfer, cheque or transfer needs its reference). For: the rental and fees together by default, or one of them. With the card on file, the rental and fees together are one charge with one receipt that lists both (the rental is paid first, then the fees; an insurer''s part and money already received another way are left out). The renter gets a receipt; **Print** prints one to hand over.
2. **A later charge** (before the return): on the card on file, by a link, on this device, or recorded. Choose the **Reason** from the list (Mileage overage, Fuel, Cleaning, Smoking, Late return, Tolls, Tickets/fines, Damage, Missing items, Other) and add a note; Other needs its note. The renter''s receipt shows the reason.
3. **Save a card** saves the renter''s card without charging it. The fees (**Change or add a fee**), failed card payments (**Paid another way**), payments received another way and **Refund** sit in this panel too. The history lists rental payments only.
4. An offer paid another way: once the renter approved and signed and the money is recorded, the booking is confirmed (or press **Confirm the booking**).

**Security deposit**: the amount, how it is taken (a credit card hold, a debit or prepaid card at the standard multiple, a charge, or cash), its status in one word and the next step.

1. Not collected: the one main button, Collect (the amount) deposit. **Hold on the card on file** places the hold now (Finance or an Admin); **A deposit hold link by text** or **A deposit hold link by email**, or **A hold on this device: hand it to the renter**; **Charge the card on file as the deposit** only when no hold can be placed; **Cash or e-Transfer (record it)**. The rental balance is not touched.
2. Before every pickup the deposit hold link is texted to the renter on its own: 24 hours before (at once when the pickup is sooner), for a confirmed booking whose deposit is a card hold with no hold yet. The panel says **Deposit link texted** and when it was opened. No mobile number, or the text not sent: a task **Deposit link not sent**. **Settings**, then Site settings, Deposit link by text: on or off, and the hours.
3. Held, while the car is out: **Release** (an Admin, with the reason), **Keep part (damage/fees)** with the amount and the reason from the list, or **Re-authorize the hold** on the saved card before it lapses (the panel shows when the hold expires). A job re-authorizes it by itself about 24 hours before it expires; if it cannot, Finance and the Admins get the alert **Deposit hold not re-authorized**.
4. **Hold expired**: a card hold lasts about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise. Once it has expired, nothing can be kept from it: the panel says Hold expired, Keep and Release are hidden, and **Charge the card on file instead** opens the later charge with the amount and the reason filled in.
4. After the return: **Settle the deposit** (below).
5. **Waive the deposit** (an Admin, before it is taken), **Change the debit deposit** (any amount of 0 or more, with a reason; 0 waives it, empty means the standard multiple), and **Allow debit and prepaid cards for this booking** sit in this panel. The history lists deposit payments only.
6. A deposit taken in cash or by e-Transfer is given back the same way after the return: Finance gets a task; press **Returned** with the reference or receipt number.

> Good to know: Statements, reconciliation and the deposit settlement read each payment with its method: a cash deposit is never refunded to a card.

## Settle the deposit

The deposit is never given back by itself. Finance or an Admin settles it after the return: on the booking''s Money tab, under Deposit, press **Settle the deposit**. Issue the Check-out statement first.

1. The form shows the deposit, what is still available, the charges owed from the statement and what is taken from the deposit for them. What the deposit does not cover is charged to the card on file; with no card (or a card declined), the renter gets a pay link by email and text, and Finance has a task until it is paid.
2. Tolls and tickets can take up to 7 days to come in. Inside that window the whole rest of the deposit is filled in as the hold-back, until the window ends. To give it back sooner, tick Release now anyway: a toll that comes in later is charged to the card on file.
3. Something still open keeps the whole deposit: an incident, a claim, new damage at the return not priced, damage found later not billed, a toll or ticket on the car during the rental not matched or not charged, a card dispute, or charges not on a statement yet. The form lists them. Only an Admin can release part of it, with the reason; it is recorded.
4. Damage: **Keep the whole deposit (damage)** turns what is left of the deposit into a damage charge, with what was damaged and the photos; the renter is told. **Bill damage** adds a damage charge up to the $2,500 deductible (more goes through a claim): the deposit pays first, then the card on file.
5. Press **Settle**. The money moves at Airwallex at once: the charges are collected and what is not owed is refunded or the hold released. A step Airwallex refuses is tried again by itself, and Finance gets a task if it keeps failing.

> Good to know: A card hold lapses after about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise. While the car is out, or returned and not settled, the hold is collected in full a day and a half before it lapses: that keeps the money, and the settlement refunds what is not owed. A hold that lapses anyway is charged to the saved card, and Finance is told at once.

## A booking

Open **Bookings** > **Bookings**, then a booking number. Or type the number in the search box.

1. Tabs: Overview, Money, Changes, History, and Drivers and documents.
2. At the top, one summary: the dates and places, the car, the renter, the days, the total and who pays. Overview shows it once; the price lines are folded (the Money tab has the payments). Edit the booking (with its versions), Renter details, the Billing schedule and the request with its offers are folded sections: open the one you need.
3. Open tasks for this booking show only when there are some. The Protection card says how damage to the car is covered: **Change protection** shows the three options side by side, each with its price change and the new total. Pick one, add what it needs and the reason, then press the Switch to button.
4. Top right: **Email the renter** and **More actions**, the menu with **Edit the offer**, **Stop blocking the calendar**, **Cancel for the renter**, **Cancel by CarmaCars** and the rest.
5. Under the booking number: **Next step**, what happens next and who does it, with one button for that step (for example **Send the offer**, **Sign on this device** or **Check in the car**); then where the booking is on its way, from Request to Closed, with the dates, the days, the total and who pays.

![](/guides/img/admin-04-booking-desktop-b56b668a.jpg "desktop; size: 1440 960; address: carmacars.ca/admin/bookings/CC-10065; pins: 2 50.0 46.6, 4 85.4 14.5, 5 22.9 26.8")

## Check a car out or in

From the booking, with your phone or a tablet: the same checklist field staff use.

1. A confirmed booking shows **Check in (pickup)** under Check-in, check-out and signing; a booking on rent shows **Check out (return)**. Today lists the check-ins and check-outs due, each with **Check in** or **Check out**.
2. The checklist opens: the ready check, the renter and their licence and card, the odometer (km) and fuel or charge, the keys, the photo set (every side, the wheels, the interior, the odometer and fuel gauge, the plate), damage marks with close-ups, then the renter and you sign.
3. Photos wait on the device without a connection and upload in the background. Each keeps its time, and the place when the device allows location.
4. A field job of the booking is taken over (the history says so); with no job, one is made for you. When done, press **See the photo report**.

> Tip: Fleet, Sales and Customer service check cars out and in the same way from their own booking page.

## The photo report, late returns and the return charges

Under Check-in, check-out and signing, press **Photo report**.

1. The report shows the due-back time, the actual check-in and check-out, Late by (or Overdue by while the car is out), the odometer and kilometres over the allowance, the fuel or charge out and in, every photo with its time and place, and the damage.
2. At check-out the mileage overage and the fuel or recharging are written to the return charges at once. A late return (after the grace period of the fee defaults) is not: it waits for a choice on the booking (see "A late return is a choice"). The fuel is a suggested line: the car''s tank x the fuel missing x the pump price of its grade (Program settings, updated weekly) x 1.25, plus the refuelling fee; an electric car the battery kWh x the charge missing x the price a kWh, plus the fee. A pump receipt entered later replaces it. Fleet and Finance confirm it on the deposit review; it is never charged to a card by itself.
3. Not charging one? Press **Waive** beside it and give the reason: it stays waived if the charges are worked out again.
4. The time was wrong? Press **Correct the check-out time** (or the check-in time) with the reason: lateness follows, a return that is no longer late loses its late charge, and the history keeps both times.
5. The renter gets the same report (without these buttons) by email and in their Documents. Late by shows on the booking and in the Bookings list.

### The renter says the car is back

Every overdue email, text and alert (at the return time, at 15 minutes and the final notice) has a one-tap **I''ve returned the car** link, and the renter''s booking page has the button. The renter can add photos, the odometer, the fuel level and the time they returned it. Sending it stops every overdue notice of the booking at once, the booking shows **Returned, waiting for confirmation**, and Fleet gets an urgent To do: "The renter says the car is back".

1. Open the booking. The card **The renter says the car is back** shows what the renter gave, marked renter-provided, with their photos.
2. Check the car: the return place, the tracker, the photos.
3. Press **Confirm** to complete the trip. Correct the odometer, fuel or return time first if they are wrong: the late charges follow the time you confirm. The renter''s photos join the check-out report.
4. Or press **Deny** and say why. The renter gets your reason by email and text, and the overdue notices start again.

Checking the car in the usual way also completes the trip and stops the notices. Admins, Fleet, Sales, Customer service and field staff can Confirm or Deny.

## Signatures on the spot, or by link

The renter or an additional driver signs the rental agreement on your device, or on their own phone.

1. While a signature is missing, the booking shows **Sign now on this device**, **Email the signing link** and **Text the signing link**.
2. No agreement made yet (the renter has not saved their details at home)? **Sign now on this device** still shows: press **Prepare the agreement to sign now** and it is made on the spot.
3. **Sign now on this device**: confirm the name matches their licence and that you saw the original licence (photograph it if none is on file), then press **Hand the device to** and their name.
4. They read both agreements (CarmaCars'' and Blind Spot''s), tick the statements and sign. Then **Back to the staff view** for the next signer.
5. The record is the same as signing online, and says it was signed in person, collected by you, on your device. It is printed on the signed copy''s signature record page.

## Rental agreements: every version, every field

The booking''s Rental agreements card: the current version of CarmaCars'' and Blind Spot''s agreements, every earlier one, and what is still blank.

1. Once the agreement is signed and countersigned, any change to what it prints makes a new version of both documents by itself: the dates, the price lines, the car, a driver added or corrected, the coverage, the deposit or how it was paid, an address.
2. A change to the dates, the price, the car, the drivers or the coverage option is signed again: the renter (and each driver it affects) gets their link by email and text, and the card shows "Agreement v3 waiting for signature". A correction (a typo in an address, a plate written differently) is filed without signing; the renter gets the corrected copy by email.
3. Check-in makes the "as picked up" copy (time out, km out, fuel out, the car''s plate and VIN, the check-in report), countersigned by whoever checked the car out; check-out makes the closing copy (time in, km in, driven and charged, fuel in, late hours, damage, the return charges, the final totals). Both go to the renter by email.
4. **Every version** lists each one with what changed and both PDFs. **Resend the signing links**, or press the button with their first name beside it to have them sign on your phone or tablet.
5. The card lists what the agreements still print blank (a licence expiry, the insurer''s policy number, the insured vehicle, a VIN). Type the values and press **Save the missing fields**: the agreements follow.
6. Check-in stops while a field a claim needs is blank. An Admin can let it go ahead: type the reason and press **Override**; the reason is in the booking''s history.
7. **Make the agreements again** checks both against the booking at once (they also follow every change by themselves).
8. **Edit the wording** (Admin only) changes CarmaCars'' agreement text for this booking: press **Change** beside a clause, edit its text, say why and press **Save the wording**; **Add** writes Additional terms at the end of Part 2. Only clauses not required by law or the insurer can be removed; the consents are fixed, and Blind Spot''s form (the insurer''s official form) is never changed. Before the renter signs, the agreement is made again; after, the change is a new version they sign, and **Every version** shows each clause before and after.

## Signing that holds up in a dispute

Every signature on the site is made the same way: rental agreements, amendments and new versions (remotely or on your device), and the owner agreements, schedules and forms, a co-owner''s link, the partner, investment and staff agreements.

1. The licence on file is shown. A 6-digit code to their phone or email on file is optional: the signer may press **Verify by code (optional)**, and Program settings, E-signing, **ask for a one-time code** makes it a required first step again (off by default). Without the code, the certificate says the identity was not confirmed by a code.
2. They say they read the documents, initial the key terms (each initials box is saved with **Save initials**; **Clear** takes it back to initial again) (damage and the deductible, the deposit and later charges, fuel, kilometres and late returns, their coverage, cancellation), give three consents (to sign electronically, to receive records electronically, to card charges under the agreement) and draw their signature.
3. Owners, partners, investors and staff do the same for their documents: the code, the reading, the key terms of their documents initialled (for example the Enrollment Agreement''s three confirmations, Form C''s acknowledgments, Schedule C, the staff agreement''s confidentiality), two consents and the drawn signature. Form C''s witness still types their name beside the owner.
4. Each step is recorded with its time, IP address and device, and the place when the device shares it. The signed PDFs end with a certificate of completion; anyone can check a signed file at `carmacars.ca/verify`.
5. Typed names are off. For a signer who cannot draw, an Admin can turn on the accessibility fallback: **Settings** > **Program**, Esign typed fallback.

## Card disputes: the evidence pack

Everything that proves the rental, in one PDF for the card dispute.

1. When a card payment is disputed, the evidence pack is built by itself from the card dispute notice: the signed agreements with their certificates, the check-in and check-out reports with time- and GPS-stamped photos, kilometres and fuel, the licence and the identity check (the selfie match), the IP address and device of each signature, the payments and charges, every message to the renter and their replies, staff notes, earlier trips by the same person or card, and the card checks when the processor gives them. To do gets an urgent task.
2. Every extra charge has its own page: the clause and the agreement version the renter signed, the notice sent before billing with its delivery (sent, delivered, the provider''s message id), the receipts and invoices, the photos, the Tracker readings (the speed series of a speeding charge, the route and the location at the return) and the evidence the registry found.
3. The cover letter is written for the dispute''s reason: fraud, not recognised, not received, credit not processed, duplicate, subscription cancelled or general.
4. Photos are made smaller to fit 4.5 MB, never left out.
5. Open the booking: the Rental agreements card shows the pack. Press **Download** to check it, then press **Send to Airwallex** on the Dispute evidence pack before the evidence date: the renter''s licence and selfie, the condition report photos and the rental facts go to Airwallex on the dispute itself, and the pack is marked submitted. For a pack that goes elsewhere (a bank, an insurer, small claims), send the PDF there and press **Mark submitted**. An alert reaches the Admins 5, 2 and 1 days before the date while it is not submitted.
6. **Build the dispute evidence pack** makes one at any time (an Admin or Finance). For a dispute without a card, the same menu builds **Dispute pack: e-Transfer or cash renter**, **Pack for insurer billing** or **Small claims court bundle** (download it).
7. To set the deadline: on the Rental agreements card open **Dispute evidence pack**, choose the **Evidence deadline** and press **Prepare the pack**. The checklist shows what it holds: the renter''s licence front and back, the selfie, other IDs, the signed agreement, built with all of it, submitted. The Admins get the To do titled Submit the dispute pack, due on the deadline, and the alerts 5, 2 and 1 days before.
8. Another person''s ID (the renter''s partner, a second driver): type **Whose ID** (for example "Partner: full name"), choose the **Photo of the ID** (JPEG or PNG) and press **Add the ID**. It is kept with the booking and the pack is built again with it, beside the renter''s licence and selfie.
9. **Download the pack** to check it, then press **Send to Airwallex** before the deadline (or send it where it goes and press **Mark submitted**). Only an Admin sends or marks it.

## Evidence for every fee

Every fee is charged only with its evidence. The evidence registry (one rule per fee) says what each fee needs and where it comes from by itself:

| Fee | Evidence |
| --- | --- |
| Late return | The return time, the Tracker location at the return, the late notices sent |
| Kilometres, fuel | The readings at pickup and return, and the pickup and return photos |
| Toll | The 407 statement line, and the Tracker route |
| Ticket | The ticket notice PDF |
| Speeding | The Tracker speed readings and map |
| Smoking, cleaning | The guided photos (3 or more) and a written description |
| Damage | The close-ups at the return, compared with the pickup photos |
| Non-return, improper return, theft | The Tracker, the notices, the tow, impound, police or repossession receipts |
| Tires and roadside | The provider''s invoice and photos |
| Add-ons, young driver, delivery | The booking record and the signed clause |

1. A fee whose evidence is missing shows **Needs evidence: not charged yet** on the booking''s Money tab (Evidence for every fee). To do gets a task for Field (in the Fleet queue, titled "Field:"), Fleet or Finance with exactly what to capture.
2. Press **Attach evidence** on the line: a receipt, an invoice, a photo or a notice (photo or PDF), or a note. The evidence is checked again at once.
3. Until it is complete the fee stays off the renter''s statement; the rest of the statement goes as usual. Once complete after the Check-out statement, Finance gets a To do to bill it.
4. An Admin may press **Charge without evidence** with the reason; it is kept on the line, in the booking''s history and in a dispute pack.
5. It applies to every way a fee is added: the return checklist, the deposit review, change_booking_fees in the connector, tolls charged at import and the charges written at the return.

## Return charges

On the Money tab, **Add a return charge** (an Admin, Finance or Fleet). Each amount is a Program setting (Return charges and fee evidence), plus HST, and it is CarmaCars'' revenue, not the owner''s:

- Non-return ($1,000): not back by the deadline of the final late notice. Add the tow, impound, storage or repossession costs as lines at cost. The daily rate, per-day fees and late fees keep running until the car is recovered.
- Improper return ($250 plus costs): left at the wrong place, keys not returned, left unlocked or unsecured, or a drop-off we did not agree to.
- Theft recovery ($1,500 plus costs): the deductible rules of the claim still apply.
- Flat tire, blowout or roadside call-out (tow, boost, lockout, fuel delivery): the actual cost plus $50. Not charged for a mechanical fault that is not the renter''s. "Roadside assistance included" on the site stays true: the line is included, the service costs are the renter''s.

A non-return or theft incident opens a Fleet To do to add the charge once the car is recovered. The agreement clauses (10.6 to 10.8, 11.6) apply to updated agreements without signing again.

## The licence before an offer is accepted

Front, back and a selfie, from the request on.

1. After sending a request the renter is asked for their licence. A licence already on file from an earlier booking is used again while it is valid after the return.
2. The offer cannot be accepted (by the renter, or by you on their word) and nothing is paid until the licence and its expiry date are on file.
3. Review the images as usual with **Review documents**: the card Renter documents is on Review and offer too.
4. The switch is in **Settings** > **Program**, Booking requests and offers: Booking licence required (on), with the selfie (on).

## The licence reader

Every licence photo is read on upload: the back''s barcode first, else the vision model.

1. The renter''s empty licence fields are filled from the read; the renter confirms them. A blurry or cut-off photo is taken again at once.
2. **Review documents** shows what was read and one line per check, Pass or Flag: photos, valid to the return, class accepted, age at pickup, name and date of birth, the Ontario number, front and back, and the main driver''s Ontario licence. Staff still approve.
3. **Settings** > **Program**, Driver''s licence reader: **Approve automatically when every check passes** (off). On: a driver whose front and back both read sharp and every check passes is approved in your name; anything flagged waits for a person.
4. **Primary driver must hold an Ontario licence** (on): a main driver with a licence from elsewhere becomes an additional driver, the booking needs "Primary driver: Ontario licence needed" and pickup is blocked. The renter adds a main driver, who signs on their own link. On the document review, **Let it go (staff) or undo (Admin)**: undo puts the first main driver back; let it go needs a reason.

> Tip: What was read is staff only and is deleted with the licence image. The licence number is never written to the logs.

## Renter documents: licence and proof of coverage

A renter''s licence photos, selfie and proof of coverage (OPCF 27 or a credit card''s rental coverage) are checked before the handover. You check them yourself; no task is needed.

1. A booking with documents waiting is a line on To do: "Check ''s documents for booking ", marked Now when the pickup is within two days. Press **Review documents**.
2. The pop-up shows each driver''s images and the coverage: the insurer, policy number and expiry, or the card, its type and whether the name matches.
3. What to check is written once at the top. One wrong? Open **Reject this one** under it, type the reason the renter reads and press **Reject**: they are asked for a new one.
4. Then press **Approve all**: every image, the proof of coverage and the Protection Plan still waiting are approved in one step. The number in the button is exactly what it approves (an image whose file was removed is not counted), and an image not tied to a driver of the booking is listed under **Other documents**. Anything the system refuses is named with the reason.
5. The same pop-up is on the booking: the card Renter documents (**Review documents**) on Overview and on Drivers and documents.
6. A document already approved or rejected, and each page of the proof of coverage (pink slip, OPCF 27 endorsement page), has **View**: it opens the image (or the PDF) again through a link that lasts one minute, and the view is written to the audit log. After the 90-day removal of identity images the line reads **Removed on** and the date, with nothing to open. Owners never see these documents.

> Good to know: The site checks each licence by itself: the photos, the name, the date of birth, the expiry, the class and the province. It asks the renter for what is missing, and the person at the handover compares the face. You get a To do, "allow this licence or not?", only when the renter was asked and the licence still may not drive within a day of the pickup, or when the face does not match.

> Tip: Each opening of a renter''s documents is logged. The links to the images last one minute. Field staff can also check a licence in person at the check-in (photos and four checks): the history says "checked in person". Field staff also review the licence images (not the coverage) of bookings on their own jobs in the next 7 days from My jobs, with the same Approve all or a reason to reject: the history says the reviewer''s role, field. Sales review the licence images (not the coverage) of any booking being arranged or under way from their To do or the booking, with the same Approve all or a reason to reject: the history says the role, sales.

## Payments by day

**Money** > **Payments**, the **By day** tab: every payment and refund of a day or a range, by method, the cash drawer and the refunds waiting. Finance has the same screen.

1. Choose From and To and the methods (card, e-Transfer, cash, cheque, platform payout, insurer, bank transfer, pre-authorized debit, other), then press **Show**.
2. Totals by method and for each day; cards read as the card and its last four digits, never a code.
3. The cash drawer: expected (cash in less cash given back) against the count Finance records with **Record the count**; a difference shows over or short.
4. Refunds waiting: every refund asked for anywhere with the policy maths. **Approve** or **Decline** with the reason in the row, then **Issue the refund**.
5. **Export CSV** for the bookkeeper.

## Propose a change to a confirmed booking

The renter gets an email and answers on their booking. The calendar moves only when they accept.

1. Open the booking''s Changes tab. Under Propose a change, set the new pickup, return or car.
2. Leave the price empty: a later return costs what a day of this booking costs (rental, fees and coverage, HST included; the preview shows the price a day). To price it by hand, type a New rental charge before tax, or the new total with HST.
3. Write the Reason, for the renter. They read it.
4. Press **Preview the price**, then **Send to the renter**.

![](/guides/img/admin-05-booking-changes-desktop-97008b21.jpg "desktop; size: 1200 520; address: carmacars.ca/admin/bookings/CC-10065?tab=changes; pins: 1 17.5 33.7, 2 9.2 50.0, 3 38.3 71.2, 4 12.9 91.9")

## Who a booking is credited to

Overview (and Review and offer) shows the Sales credit: the staff member the booking counts for in their sales.

1. A quote or a rental is credited to whoever created or added it. A request from the website is credited to whoever sent its first offer.
2. To give it to someone else, press **Reassign**, choose who (or Nobody), say whether they sourced the client and write the reason. The booking''s history and the audit log keep it, and the deal stays in the same week and month.
3. Sourced means the staff member chose I sourced this client when they entered it, it came with a field staff referral link, or you credited it. Only a sourced booking earns a staff commission. A website request earns none unless you credit someone.
4. Someone said they sourced a website request? The credit line shows the claim: press **Credit them** or **Not theirs**, with a reason.
5. A price typed by hand shows beside the rate-sheet price, with the reason. A price under the floor or past the discount limit is flagged: press **Mark reviewed** once you have looked at it.

> Good to know: A request keeps the lead-time adjustment of the moment it came in ("Short-notice pricing +10%" or "Booked ahead −5%"), through the offer and the payment. To change it, open the booking''s review screen, **More options**, **Lead-time pricing (%)**: a number (0 for none), or empty for the tier of the request. A price typed by hand replaces it.

> Good to know: The rental never goes below the car''s minimum daily rate or above its maximum (its price limits, set by the owner or on the car''s Rates tab), whatever the discount, promo code or lead-time pricing: a line "Minimum daily rate for this car" or "Maximum daily rate for this car" brings it back. Only an Admin allows a price outside them: **More options**, **Allow a price outside the car''s price limits (Admin only)**, with the reason.

> Tip: The renter has 48 hours to accept (and sign the amendment) or decline, with one reminder. Any extra is charged to their Card on File; a lower price raises a refund for your approval.

## Review requests

Every renter is asked for a review by email and text, as they chose, only from 9 am to 9 pm Toronto time. Nothing needs setting up.

| Message | When |
| --- | --- |
| Mid-trip check | Rentals of 2 days or more, 24 hours after the pickup: "How is the car? Reply or call if anything is off." No review ask. |
| Review request | 1 hour after the check-out. It links the review page: the renter taps what they liked, adds a sentence, and gets a short draft to copy and post on Google. |
| Reminder | 24 hours after the request. |
| Final follow-up | 7 days after the request. Nothing more after it. |

1. The booking page has the card Review requests: each message with when it went or when it will go, and why it stopped.
2. **Ask for a review** sends the request now (or at 9 am if it is later than 9 pm), on any booking on a trip, returned or closed. Not twice in 24 hours.
3. On hold: a return or later charge (late return, kilometres, fuel, cleaning, smoking, damage, tolls and tickets) is not settled or waived, or an incident or dispute is open. The request goes by itself once they are. Press **Send anyway** to send it now.
4. **Mark reviewed** stops the messages when the renter tells you they already reviewed.

The messages also stop by themselves when the renter presses "I already left a review", leaves a review on the site, unsubscribes, or a Google review is matched to them. **Bookings** > **Reviews** has the numbers (requests sent, on hold, reviews detected, the average rating), the hold list and the Google reviews to match.

> Tip: The draft is made only from what the renter picked and wrote, and from the booking (the car, how long, delivery or pickup). Everyone gets the Google link, whatever their stars; a renter who gives 3 stars or fewer also sees "Something wasn''t right? Tell us directly".

## What the owner sees, and owner deductions

Each booking on an owner''s or partner''s car shows the card What the owner sees at the top of its page.

1. **Hide from the owner** keeps the booking''s revenue from the owner until the car is returned, or until the owner statement covering it is approved. The owner sees the booking as Booked with its dates, and the calendar still shows the car busy. Add a reason if you like: it is kept in the history.
2. **Show to the owner** shows it now. Approving the statement shows every hidden booking on it by itself.
3. Not shown to the owner is for a booking with no owner revenue (an insurance placeholder, a shareholder''s or the owner''s own use at no charge): the owner sees only that the car is unavailable for those dates. A booking with revenue cannot be set this way.
4. Add a rental and Send an offer have What the owner sees. It starts from Settings > Program, Owners and fleet: Owners see a booking''s revenue (right away by default).
5. On the Money tab, Owner deductions on this booking: **Add a booking expense** (cleaning, repair, fuel, platform fee or other, the amount, the reason the owner reads, a receipt number) comes off before Owner Revenue.
6. **Set the Revenue Share for this booking** applies within the car''s signed terms. Above the terms only an Admin can, with Above the signed terms ticked and the reason. **Back to the car''s terms** undoes it.
7. Add a rental has the same under The car''s owner.

> Good to know: The owner''s statement carries each booking that counts toward the owner''s revenue, at its true amounts, and lists each deduction with its reason, so the payout is always right. A booking billed to the renter always counts. Left out: a booking billed to an insurer and hidden from the owner (while Program settings keep only insurance replacements hidden), an insurer-billed rental that does not block the calendar, and a rental with "Counts toward the owner''s revenue" off. The booking page says when a booking is not part of the owner''s revenue and why. When a booking that was left out starts counting (Blocks the calendar turned on, shown to the owner, or billed to the renter), the owner gets the new booking email once, at that moment. Customer service and sales add deductions only while Program settings let them change fees.

## Email the renter or the adjuster

Press **Email the renter** at the top of a booking, or open its **Messages & history** section.

1. Write a **Subject** and a **Message**, or pick a **Quick reply** to start from (Settings > Quick replies keeps them).
2. Press **Email the renter**. It goes from CarmaCars (bookings@carmacars.ca) and replies come back to the bookings inbox. The renter also sees it in their account and can answer there.
3. On a booking an insurer pays, choose **From**: CarmaCars, or Blind Spot Car Rental (insurance). **Email the adjuster** writes to the adjuster''s email on the booking (Insurance claim), always from Blind Spot Car Rental.

The **Messages & history** section is the booking''s Activity log (release 35): what you and the renter wrote, every email of the booking, the texts, chat, calls, notes, events, payments, documents and visits, newest first, with a chip for each type and a search. The email form is under the log; each email you send shows in the log with your name.

> Good to know: Emails go out through the same daily limit as every email (the line under the form shows today''s use). A message to a renter goes before digests and marketing; past the limit it waits until midnight. To write to a renter from **People** > **Renters**, open the renter: Email the renter is at the bottom, about their latest booking or the one you pick.

### Record the pickup or the return now (details later)
When the car went out or came back but the checklist could not be done (no photos, no time, the renter dropped the keys), the booking''s **Check-in, check-out and signing** card has **Record the pickup now (details later)** on a confirmed booking and **Record the return now (details later)** while the car is on rent. Give the actual time (now, or earlier), the odometer and fuel if you know them, and why. The booking moves on (on rent, or returned), late return charges follow the actual time, and Fleet gets the task **Add the photos and readings for CC-...**. A car overdue or due back today also has **Returned**: on the To do list (Check-ins and check-outs today), on Bookings > Now and at the top of the booking page, which the late return alert opens. It asks only the return time (now, or earlier) and the km and fuel if you know them, and records the return the same way. Once returned, the statement can be issued and the deposit settled; releasing the deposit before the photos are in needs an Admin and a reason. A pickup without the deposit taken needs an Admin to waive it with a reason, and without the renter''s signature on the check-in report an Admin''s reason too. Later, **Add the check-in (or check-out) photos and readings** opens the usual checklist (photos, readings, your signature): the task closes when it is saved.

The Agreement card says **Waiting for the renter''s details** when the renter still has blanks to fill (date of birth, address, mobile, licence, coverage): their account asks for them before signing and paying. No email or text is sent.

### Find a booking
**Bookings** has one search box: type the booking number (CC-1042, cc1042 or just 1042), the renter''s or a driver''s name, an email, a phone number in any format, a plate (spaces do not matter) or a car code, then press Enter. The status filters still apply to what is found.

### Record a card payment taken outside the site
A card taken in the Airwallex dashboard, outside the site, is recorded on the booking''s **Money** tab with **Record card payment**.

1. Choose what it paid: **Rental and fees**, **Rental**, **Fees**, **Later charges** or **Deposit hold**, and where it was taken.
2. Type the **Last 4 digits** and the amount. An Airwallex payment id (int_..., from the payment in the Airwallex dashboard) is optional for a payment: press **Look up** and the amount and last 4 digits are checked against Airwallex.
3. Press **Record it**. A payment confirms a booking waiting for payment, as any payment does.

> Good to know: A deposit hold needs its Airwallex payment id, so it can be captured or released from **Settle the deposit**. It is recorded as held, with the usual release reminders. A deposit hold lapses after about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise.

### Link a payment taken outside the platform
A charge or a card deposit taken in the Airwallex dashboard or through an Airwallex payment link is linked to its booking by an Admin, on the booking''s **Money** tab: **Link a payment taken outside the platform**, in the rental panel or the deposit panel.

1. Paste the Airwallex payment id (int_..., from the payment in the Airwallex dashboard). **Look up** shows what Airwallex says: the amount, paid or a hold, and the card.
2. Press **Link as a rental payment** or **Link as the deposit**.

> Good to know: It must be in Canadian dollars and not already linked. A rental payment may not be more than is open for the rental and fees. A deposit must be the whole deposit: a hold waiting to be captured is kept as held (settle it as any hold), a charged deposit is kept as captured.

### Credit card coverage: the same card
When the renter''s coverage is their credit card, the whole rental (rental and fees) is paid on that same card. The Money tab says which card. Another card on the pay page is refused and refunded at once; a payment by e-Transfer, cash or the like is refused; a card typed by hand needs its last 4 digits and the box **This is the same card**. Deposits and later charges can go on any card. If the renter truly has to use another card or method, press **Allow another card** and give the reason (an Admin).

## Booked as soon as the renter accepts (release 28)

A booking is booked the moment the renter approves the offer. It takes the car on every calendar, the fleet board, the car''s availability and the counts, even before the payment or the pickup is recorded. Payment and the handover show as their own badges: **Booked, payment due** and **Pickup not recorded**. The first renter to approve gets the car: any other open offer on the same car and dates goes back to Requests with a Re-offer To do.

- **Booked, payment due** To do: a booked rental still unpaid within 48 hours of its pickup. Send the pay link, charge the saved card or record the payment.
- Record the pickup To do: a pickup time that passed with nothing recorded, as before.

When you send an offer, **The offer as the renter sees it** sits right under **Send the offer**: check it before you press it.

## Changes after signing: an amended agreement, no new signature

The rental terms (section 15.4) let CarmaCars update a booking after signing: an extension, new dates or times, a price adjustment, a fee, a car swap. The signed agreement keeps applying. Each change makes a new version of the agreement marked **Amended** with the date, carrying the renter''s original signature, and the renter is sent it. Nobody is asked to sign again, except an additional driver who never signed (they sign before driving).

## Check-in and check-out on one screen

On the booking page, **Check in (pickup)** and **Check out (return)** are one screen: the time (now unless you change it), the odometer, the fuel, the photos and a note. Pick many photos at once from the camera roll or take them; tag an angle on any photo if you like. The suggested angles (front, each corner and side, rear, odometer, fuel gauge, interior front and rear, trunk, wheels, any damage) are shown as a plain list to guide you: nothing to tick. Nothing is required but the time; the renter''s own photos are added to the same report, each marked with who took it (the renter or staff) and its angle. The one-screen checklist is the button above it.

## Type into the Blind Spot agreement

On the **Rental agreements** card, **Type into the Blind Spot agreement** shows each box as the form prints it. Change a value and **Save the corrections**: it is drawn in that box, and the insured vehicle, the claim number, the adjuster and missing km or fuel go back onto the booking. **Preview the filled form** opens it with your corrections. The charges can be typed too: the amount and the rate a day of winter tires, the underage fee, CDW, VLF, LDW, T&LDW and PAP/PEC. A box you typed shows the **Original** the form printed, and **Edit log** lists every change with who made it and when. Typed charges do not change the totals: change the booking''s fees to change what is billed.

## Reopen an expired offer (release 28)

An expired offer reopens in one click: **Reopen offer** on the booking or on the **Expired** filter of Requests. The renter gets the usual offer email and text; the offer stays open 12 hours, and never past 1 hour before the pickup, unless you type other hours. Once the renter accepts, the car is held 2 hours for the payment; then the hold ends and, while the car is still free, the renter gets a fresh offer and a text to pay. When the pickup time has passed, the dialog asks for the new pickup and return first. A renter can also press **Ask to reopen this offer**: you get the To do "Renter wants expired offer reopened" and an alert, as for a new request.

An offer sent after its pickup time no longer expires by itself: it expires at its own expiry time (the pickup only counts when the offer was sent before it and the pickup is 2 hours past). The offer screens say **Pickup time has passed: update it** and do not send until you move the pickup.

## One booking page, six sections (release 31)

A booking has six sections: **Overview** (the next step; the review and offer while it is being arranged), **Money**, **Drivers & documents** (with the agreement), **Car & handovers** (the check-in and check-out, the photo report, signing on this device, what the owner sees), **Messages & history** (with the review request) and **Claims & extras** (changes, extensions, add-ons). Customer service, Sales, Fleet and Finance see the sections their work needs. An old link to a tab opens the section that holds it now.

Admin and staff open the same booking page, the same car page and the same listing review: you see every section and button, each staff function sees the parts it works with (Fleet has no Money section; only customer service and you have **Claims & extras**; refunds are asked for by you or Finance). A staff link to a booking opens the same page in the staff portal.

Every list has one search box (it finds names, numbers, plates, phones, emails and VINs) and one row of at most five chips. **Clear** removes every filter; the last one you used comes back next time on this device.

## Charge the renter after the return

Once the car is back, the Money tab has one action for everything owed after the trip: **Charge the renter**.

1. Press **Charge the renter**.
2. Choose the **Reason** from the list and add a note if it helps (Other needs its note). Enter the **Amount**.
3. Read the line under it: it says where the money comes from before anything moves. The deposit hold while it is still valid and covers the amount (the rest of the hold is released at the same time); otherwise the card on file; otherwise a pay link to the renter by text or email.
4. Press **Charge $...**. If the hold expired meanwhile, the card on file is charged instead, with the same amount and reason.

**Release** stays its own button. The renter''s receipt shows the reason.

## A deposit charged to a debit or prepaid card

When the deposit is charged instead of held on a debit or prepaid card (Charge the card on file as the deposit), the renter also pays the **Card processing fee for a debit deposit** (Program settings, 2.9% and $0.30 by default): a separate, non-refundable amount on the same charge. The Money tab''s history and the receipt show it; the deposit refund returns the deposit only.

## What the renter sees still to do

While a booking waits to be signed and paid, the Next step quotes the renter''s own Sign and pay card, for example: The renter sees: "Two steps left: sign the rental agreement, then pay $...". Signed for an older version of the offer counts as not signed: the renter signs the updated agreement on their Sign and pay page.

## Override a pickup or a return that must go ahead (release 33)
Sometimes the trip has to start (or end) even though a check still stops it. On the booking page, a confirmed booking (or one waiting for payment) and a car on rent show **What stops the pickup now** (or the return) with each check in plain words: the deposit not taken, the rental agreement not signed, no renter signature on the check-in report, a licence or identity not verified, the coverage not confirmed, an additional driver who has not accepted, the payment still due, the calendar switch off, the car not marked available, maintenance overdue, the Ontario licence, the fleet insurance policy (when that rule is on in Program settings), the agreement''s claim details, the tracker; at a return, an odometer lower than at pickup.

1. Press **Override and record the pickup** (or the return).
2. Give the actual time (now, or earlier), the km and fuel if you know them, and why the trip must go ahead. The reason is required.
3. Press the button. The pickup (or the return) is recorded at that time, only the checks listed are passed, for this booking and this once. The booking''s history and the audit log say who, when, why and which checks; every Admin gets the alert Override used. A payment still due is not waived: the booking is confirmed with the balance open, and the deposit is still to collect (it is not waived). The photos and readings come later, as with Record now.

When staff (Fleet, customer service, Sales, field staff) need it, they press **Ask an Admin to override the pickup** (or the return) on the same card with the time they recorded. You get the alert Override asked for and a line on the To do: press **Approve** (one tap) and it is recorded with the time they entered, or **Decline** with a note. The request also shows on the booking page, with Approve and Decline.

## Record a past trip (release 33)
A trip that happened but was never recorded (the pickup and the return both passed): on the booking page press **Record a past trip**. Give the actual pickup and return times, the km and fuel at each if you know them, and the reason. Every check that would stop it is overridden as above, in one step: the booking lands in **Returned**, the late return charges follow the actual return time, and the deposit can be settled. The car''s status today is left as it is, and the renter is not sent a "your rental started" email for a trip long over. Fleet gets the task to add the photos and readings. Staff ask for it the same way; you approve in one tap.

## Book it now: an offer that is a booking at once (release 33)
When you send an offer (answering a request, or **Send an offer** without one), tick **Book it now (no renter approval)** above Send. The offer becomes the approved version at once: the booking waits for payment, the car is held for its dates as for any approved offer, and the renter gets one link to the **Sign and pay** page to sign and pay (the "approve your offer" email is not sent). To have them sign and pay with you, open the booking: **Sign now on this device**, then take the card on this device. When customer service or Sales tick it, the offer goes out and you get the alert Override asked for and a To do line: **Approve** in one tap books it the same way. The booking''s history says who booked it and that the renter did not approve it.

Already sent the offer? Tell Claude or the assistant: "Book the offer of CC-10482 now, the renter agreed by phone". Claude''s connector has the tool **Book an offer now**, and **Send an offer** and **Make an offer** take Book it now too; the assistant (Assistant at the top of the menu) takes it in the same sentence as the offer. Each is two steps: you see what will change (nothing is changed yet), then you confirm, and the booking waits for the renter to sign and pay as above. As an Admin it is done at once; when customer service or Sales ask the assistant, it waits for your one-tap Approve.

## A request replaced by a newer one
When a request or offer expired and the renter made a newer one for the same car and dates, the old one is hidden from Requests and keeps its number and history. Both booking pages say so under the title: **Replaced by #CC-10483** on the old one and **Replaces #CC-10482** on the new one, each a link to the other. Customer service, Sales and the other staff pages show the same note.

## Change protection (release 41)

How damage to the car is covered is one control on the booking page: the **Protection** card at the top (Overview and the Money tab). An Admin, customer service and fleet use it on any booking; sales on a request or an offer.

1. Press **Change protection**. A small window lists the three options: **Own insurance (OPCF 27)**, **Credit card coverage** and **Protection Plan**, each with the price difference (the plan shows its price a day times the days, plus HST), the deposit (no coverage rule changes it) and what the renter provides.
2. The rule is the same as on the renter''s page: credit card coverage needs the renter''s card picked from the coverage list, a card that covers this car, and the renter''s confirmation that they pay with it; OPCF 27 needs the renter''s confirmation that they upload their policy; otherwise the Protection Plan. An Admin can tick Admin override: the reason is recorded on the change and in the booking history.
3. Write the reason (required; the renter reads it) and press **Change protection**.

What happens: the booking is repriced at once. More to pay is a balance to collect on the Money tab; less, when the plan was paid, is a refund for an Admin to approve. No money moves by itself. An offer is sent again as a new version; a confirmed booking or a rental in progress gets the amended agreement (the renter signs the new version when the rules ask) and one email. Proof tasks follow the new option. Changes are refused after damage is reported on the booking.

A renter''s request to leave the Protection Plan shows on the same card with their proof (**Open the proof**). Customer service or an Admin presses **Approve** (the change is made and the coverage confirmed) or **Decline** with a note the renter reads. The task "The renter asks to leave the Protection Plan" opens the booking.

## Change the car before pickup

On a request, an offer or a confirmed booking that is not picked up yet, press **Change the car** at the top of the booking.

1. Choose the new car. Only cars free for the whole booking are listed, each with its new total and the difference.
2. Say why the car changes, then press **Change the car**.
3. The price comes from the new car''s rate sheet (its rates, the km included and the rate per km). The coverage, the drivers and the add-ons stay as they are.
4. An offer is sent again with the new car: that offer is the renter''s one email.
5. On a confirmed booking, more to pay is left open: the renter sees **Pay the balance** on their booking, or you send a pay link or charge the saved card from Money. Less to pay becomes a refund that waits for approval, with a To do for Finance. The renter gets one email, **Booking updated**, with the new car and the money.
6. The open handover and return jobs move to the new car. The agreement gets a new version for the renter to sign; its link goes by text.
7. The booking''s history and the audit log keep who changed it, from which car, to which car and why.

Customer service and Admins change any of them; Sales changes a request or an offer; Fleet changes a confirmed booking. Once the car is out, use **Swap car** instead. A booking that changed cars shows **Cars on this booking** on Overview: each car with its dates, its days and its share of the rental, and the one deposit for all of them. The rental and each owner''s share are split by those days.

## The accident card of a booking

Every booking from confirmation to the return shows its **Accident card**: the steps after an accident and the coverage this booking uses.

- OPCF 27: the renter''s own insurer and policy number, from the proof they uploaded.
- Credit card coverage: the card and its coverage provider, from their proof.
- Protection Plan: the provider, the policy number and the claims phone from Settings > Program (Tolls and damage), with the renter''s plan reference.

Press **Print the card** for the printable card. The renter has the same card on their booking. It never shows the fleet policy.

## Close ended trips

A back-dated close sends the renter no email or text. Fleet gets a To do when a trip is still open 2 hours after its return time, and the morning digest lists how many are open.

**Bookings** shows a banner when trips have ended and are not closed; **Close ended trips** lists each one: never picked up in the system, on rent after the return, or returned and never closed. Fleet and Finance have the same page.

1. Tick one or several, then **Mark them**: returned on time, returned late (give the time it came back), or a no-show (an Admin or customer service).
2. Choose the deposit: **Deduct the balance owed**, **Deduct the late fee**, or **Release in full**. A card hold that has expired is marked settled at once (released by expiry: no money moves).
3. If no deposit was taken, an Admin fills **Admin: deposit not taken, waive it because** (the same field is in Record a past trip).
4. Nothing is released by itself: the decision waits under **Deposit decisions waiting for an Admin**, and an Admin presses **Release** (or **Release now (tolls window)**).

## Return charges

A late return is charged per started extra day at the booking''s full daily cost (the rental per day after discounts, plus per-day and per-trip fees such as the Protection Plan, never delivery), and only the started hours after the whole days get the hourly late fee. On the booking''s **Money** tab, each renter line not on a statement yet has **Change amount** (lower) and **Waive**, with the reason; it is in the booking history and the next assessment keeps it. An expired card hold after the return has **Mark settled (released by expiry)**.

## Switching a booking to the Protection Plan (release 43)

**Change protection** > **Protection Plan** uses the car''s own plan price, the same amount the window quotes. It is no longer refused when Fees has no flat Protection Plan amount.

## The Protection Plan priced from RentalCover (release 35)

The Protection Plan stays our product: renters never see the RentalCover name. Without the RentalCover partner key it is priced from the Protection Plan table, as before. Once the key is set, its price comes from a real RentalCover quote for the renter (their dates, their age at pickup, their name and email) plus our markup (20% unless **Settings** > **Program** changes it). The request form asks for the quote once the renter''s details are in, and an offer as you choose option 3; a quote is reused for 15 minutes. A price you type for the plan wins. If RentalCover does not answer, the table price applies.

The plan is offered for a car worth up to $90,000. RentalCover pays up to $50,000 an incident. An exotic car needs a Black Book value or your value. The value used: your override under **Value for the Protection Plan** on the car''s page when set, else the car''s Canadian Black Book value, else an AI estimate from typical listing prices that the site makes by itself (**Refresh the AI estimate** asks again). A car with no value counts as over the limit: the request form, the offer screen and the database then offer only OPCF 27 or credit card coverage.

## Extensions at the all-in price a day (release 35)

An extension costs what the renter already pays, averaged per day: the booking''s total for the booked period (the rental after discounts, every fee, one-time fees like delivery included, and HST) divided by its days, for each added day. A booking of $729.36 for 7 days costs $104.19 for each added day. Added hours under a day cost the hourly late fee with HST, never more than a day. There is no extension discount.

| Where | What happens |
| --- | --- |
| The renter''s **Extend** page | Each option shows the total and the price a day before paying |
| **Edit** on a confirmed or on-trip booking, made longer | The booking''s new total is the all-in price of the longer stay; the per-trip fees stay as booked and the rental charge takes the difference |
| The next period of a long rental | Keeps the rate of the booked period (the rental a day, per-trip fees scaled) |
| An insurer-billed booking | Priced as before |

The extension is one line on the booking, "Extension: 3 days at $104.19/day (all-in)", HST included. Its HST is the booking''s own share of HST, so invoices and the books never add HST on top. Type a rental charge in **Edit** to set another price. Late returns are unchanged: the daily cost of each extra day and the hourly late fee.

## A fixed amount per payment (release 35)

On a weekly, every 2 weeks or monthly plan, an Admin can set **Fixed amount per payment** in **Change the plan**. Each payment is that amount and the last one takes the remainder. The total and the payments already made never change. Leave it empty to split the payments by the days again. A payment of $0 is never shown: when the fixed amount covers the total early, the last period joins the payment before it ($1,850 at $925 every 2 weeks is 2 payments).

## A payment plan''s first payment confirms the booking (release 48)

On a weekly, every 2 weeks or monthly plan, the booking is confirmed once the first payment is paid, by a pay link, the saved card or a payment you record. The rest is collected by the plan, as on a confirmed booking.

## Change the car of a booking partly paid (release 48)

A booking waiting for payment that already has a payment can be changed with **Edit** on its Overview, as a confirmed booking is: another car, the dates, the places. The car changes with the price as it is, new dates are priced at the booking''s own rates, and every payment stays recorded. The new car and dates must be free. Edit the offer is for a booking with nothing paid yet.

> Good to know: Claude''s connector does the same with `change_booking`, and lets a main driver keep a licence from outside Ontario on one booking with `licence_let_go` (your **Let it go**, with the reason). Both show a preview first.

## The request as sent and every offer (release 35)

On a request or a booking, **Original request, as the renter sent it** shows the car, dates, places, coverage, add-ons, note and the price the renter saw, exactly as sent; staff changes never touch it. **Offer history** lists every offer version, newest first: its status, who sent it and when, the car and dates, the message, how the total moved, and the price breakdown.

1. To go back to an old version, press **Revert to this offer** on it. Its car, dates, price, deposit, discount and fees load into the review as a new offer, highlighted.
2. Check the price, then send it in step 3. Nothing changes until you send.

The **Coverage** line at the top says what the renter chose (own insurance OPCF 27, credit card, Protection Plan) and its proof: not sent yet, waiting for review, confirmed, or rejected with the reason.

## Send an offer in three steps (release 35)

1. **Car and dates**: the renter, the dates, the car and where they pick it up and return it.
2. **Price**: filled in from the rate sheet with the checkout''s fees and discounts. Change it only if you agreed another price.
3. **Review and send**: what changed, the message and how the link goes.

Rarely used options (billing an insurer, how it is paid, the calendar) are under **More options**. Send waits while the price is being worked out again after a date change, and one tap sends once.

## Book instantly or Request to book (release 50)

Renters choose on the car page and in the booking form. **Request to book** lands in your requests as always. **Book instantly** (Rewards Gold renters: a complete profile and a verified ID make a renter Gold at once) books and goes to Sign and pay; when the database cannot book it at once it lands in your requests with the chip **Asked to book instantly** and the reason on hover: answer it first, with a pay link or an offer.

## The owner''s own trip, instant bookings and Book it now (release 35)

- **Owner booking ($0)**: the owner booked their own car. There is nothing to price or send; get the car ready.
- **Instant (repeat renter)**: a Gold renter or above (Rewards, release 40) with a verified licence and nothing owing booked an available car at once and went straight to sign and pay. A renter with a complete profile (legal name, date of birth, home address, mobile) and a verified ID is Gold at once, whatever their points. An Admin can take a renter''s instant booking away with **Take instant booking away**, on the booking page or on the renter''s page.
- **Any car, any time** (release 40): a Platinum renter asked for dates the car shows as taken. Fleet gets an urgent task due within 4 hours: confirm it, offer an equivalent car or an upgrade, or decline with a reason. Never cancel or move another renter''s confirmed booking for it. The task closes when the request is answered.
- **Book it now** pressed by staff waits for an Admin''s one-tap approval.

## Emergency contact, files and rideshare documents (release 35)

The booking shows the renter''s **Emergency contact** when they gave one: call them when the renter cannot be reached. The **Documents** tab of the booking has **Photos and files**: what the renter added (insurance slip or policy, receipts, tickets, tolls, damage photos) next to the check-in and check-out photos, labelled by stage. You see who added each file and when, and every view is logged. A receipt with an amount raises an Admin To do, a ticket or toll a Finance To do, anything else a customer service To do; pick **Attach to** to tie a file to the toll, claim or cost line it belongs to. You can remove a file. Rideshare and delivery driving are welcome (rental agreement, section 10.3): never tell a renter it is not allowed. When a renter makes **rideshare documents** (Uber, Lyft, DoorDash and others), you get an alert and the booking shows the letters they made.

## Offers, coverage, delivery and fuel (releases 35 and 36)

- Sending an offer is three steps: car and dates, price, review and send. Every request shows the renter''s original request as sent and every offer version, with who sent it and when; reverting loads an old version as a new offer to send.
- Instant booking: a verified Gold renter or above books an available car at once, signs and pays; the booking is marked Instant (repeat renter), and an Admin can take instant booking away from a renter.
- Card coverage is checked against the car: the card, the car''s value, its type and the rental length. A card that does not cover it cannot be approved. OPCF 27 needs both the pink slip and the endorsement page.
- Delivery is priced by distance from the company''s address (1571 The Queensway, Unit D, Toronto): a base, the kilometres included and a rate per km, all in Program settings; a car''s own fee stays as an override.
- The fuel line at the return is suggested from the car''s tank, the weekly pump price and a multiplier, plus the refuelling fee, and checked on the deposit review before any charge.
- Owner price limits: the daily minimum and maximum of a car or an owner hold every price, discount and offer; only an Admin can allow one request outside them, with a reason.
- Rideshare and delivery work is allowed with the documents the renter makes on their booking page (rental agreement copy, coverage letter, vehicle letter); staff get an alert when they are made. The secondary contact shows on the booking.
- Mid-trip review ask: halfway through a trip of several days, the renter gets one short message asking how it is going; a problem they report becomes a To do for customer service.
- A car that has only test bookings can be deleted by an Admin; the test bookings go with it. A car with a real booking cannot be deleted.

## Check-in and check-out on one screen (release 42)

**Start the check-in (pickup)** and **Start the check-out (return)** on the booking, and **Check in** or **Check out** on the To do list, open the same screen field staff use, made for a phone held in one hand:

1. Every part is on one page in the order you do it, with a green tick once it is complete: the ready check, the renter, licence and card (one tap each), the odometer, fuel and keys, the photos, damage, the tracker, then the signatures.
2. What is known is filled in: the odometer and fuel from the Tracker when it reported in the last 30 minutes (else from the car''s last report), the keys, and Standard for the cleanliness of a return. Check each against the car and change what differs.
3. Photos are one tap each: **Take this photo** always shows the next angle.
4. What is optional is folded away: new damage, a note, belongings, a renter who is not there or will not sign.
5. The button at the bottom says what is still needed (for example "Next: Odometer") and takes you to it. When everything is in, press **Hand over the keys** or **Complete the return**.

Nothing was dropped: the condition report still needs every photo, the readings and the signatures, and the database refuses a handover with anything missing. Leave the page and come back: your answers and photos are still there.

**Check in with photos already taken (from the gallery)** is still under the button, for a car that was photographed earlier.

## A late return is a choice (release 42)

A car that comes back after the grace period is never charged by itself. The booking shows **Late return** with how late the car was and five choices, each with what it costs:

1. **Charge as an extension**: every started day late at the booking''s daily rate, as an extension would have cost.
2. **Charge extra days**: you choose the days, from 1 up to the started days, at the daily rate.
3. **Charge the late return fee**: the fee of the rental terms (whole days at the daily rate, the started hours after them at the hourly fee, capped a day).
4. **Charge a custom amount**: type the amount before tax and what it is for. The renter sees the reason.
5. **Waive it**: no charge, with the reason.

Press **Save the late return charge**. The charge goes on the return statement and is taken as every return charge is: from the deposit, then the card on file, then a pay link. The renter gets a message on the booking that says what was chosen, and the booking history keeps who chose and why.

Until someone chooses, nothing is charged for the late return and Fleet has the To do "Late return: choose the charge". Field staff can choose on the return screen as they complete the return.

> Good to know: A custom amount above your single limit, and a waiver by anyone other than an Admin, Finance or Fleet, waits for an Admin: they get the To do "Late return: approve the charge" and press **Approve as asked**, or choose another way. Only an Admin changes a late return that is already decided, and not once it is on a statement or paid.

On **Close ended trips**, marking a trip returned late and choosing **Deduct the late fee** is the same choice of the late return fee, made there. The other deposit choices leave the late return to be chosen on the booking.

## Picked up, deposit pending (release 48)
Staff who record handovers, and you, can let a car go with the deposit still owed, with the reason (Record the pickup now, the one-screen check-in, the field job, or **Deposit not taken: let the car go owing it** before the full check-in). The booking goes on rent and shows **Deposit pending $X** beside its status for every role, with who let it go and why. Each morning from the deposit hold hour the saved card is tried for the hold once; if it fails or there is no card, the deposit link goes to the renter. After 48 hours still unpaid you get the To do **Deposit still owed** and an urgent alert, both opening the booking''s Money tab. Taken, waived or the car back: it ends by itself. Program settings, **A car out with the deposit owed: try the saved card each morning, then send the deposit link**, turns the morning tries off. From Claude''s connector: record_handover with `deposit_pending: true` and `deposit_pending_reason`, previewed then confirmed.

## Long-term rentals paid weekly

For a renter who keeps the car week after week and pays each week:

1. Open the booking (confirmed, or the car already out). On the Overview or Money tab, the **Long-term, paid weekly** card: press **Turn on**. If the car has another booking or a block after the return, the card names it: move that first.
2. From now on the car stays out on the calendar and on the site until the renter gives notice. You never extend the return by hand.
3. Each week, when the renter pays cash or e-Transfer, use **Record a payment** for the rental as usual: the amount is the next week''s price, and the return moves 7 days.
4. 48 hours before the return (Program settings, **Long-term weekly rentals: hours before the return**), if the next week is not paid, the renter gets a pay link by text (else email) and you get a To do. Paying the link moves the return too, and the To do closes by itself.
5. When the renter gives notice, press **End rental on** and pick the last day. The last week stops on that day and the car shows free after it. Leave the date empty to go back to until notice.
6. **Turn off** makes it a normal booking again: the car shows free after the current return.

Claude''s connector does the same: `change_booking` with `changes.rolling_weekly` true or false, and `changes.rolling_end_on` for the last day; `record_payment` records the week.

## Payments by e-Transfer or cash, deposits and tips

1. **Record a payment**: a payment of the whole total pays every line of the booking (the rental, short notice, the young driver fee, the Protection Plan), whichever part you record it for. When nothing is open, a booking waiting for payment is confirmed by itself.
2. **The deposit by e-Transfer or cash is doubled**: twice the car''s deposit by default (Program settings). The Security deposit card shows both amounts ("Credit card hold $300.00; e-Transfer or cash $600.00 (2x)"), and the renter sees them on the offer and the pay page before paying.
3. **Collect the deposit** > Cash or e-Transfer: leave the amount empty to take what is owed. Less is recorded as a part (the card says **under, still owed $X** and **Collect the $X still owed** takes the rest); more is held and given back with the deposit (**over, to return $X**).
4. **Change the deposit** on Edit booking (an Admin, with the reason), even while the booking waits for payment: the Money tab, the deposit link and Collect $X deposit follow at once.
5. **Voided a deposit by mistake?** After the void the deposit is **Not collected** again everywhere (the header too): record it again.
6. **Tips**: the renter can add one when paying, on the receipt and from the after-trip email. A tip in cash or by e-Transfer: **Tips** > **Record a tip**. Half goes to the booking''s salesperson and half to the staff member at the handover; with no staff salesperson (a direct booking) CarmaCars keeps that half; one person who did both gets it all. An Admin can give one tip another split (**All to ...**, **Back to the usual split**). A tip is never part of the rental or the owner''s share.
7. A greyed-out button says under it what to do first.
8. **Documents** > **Approve** names what it approves ("Approve the proof of coverage", "Approve all 3: licence front, licence back and selfie"). A booking with one driver reads **No additional drivers** in the checklist, and **Licence and selfie verified** ticks as soon as Documents shows every image approved.
9. Every tip, who got what and CarmaCars'' share: **Money** > **Tips**.

## Possible wrong person at pickup

At a pickup, staff (and a renter checking in alone) can take a photo of the licence the person is holding. It is compared with the licence and selfie on file (name, licence number, expiry and face), and the card shown is compared with the card on file by its last four digits and its name. The card is never photographed.

1. A mismatch raises an urgent To do, **Possible wrong person at pickup**, for Fleet and for Admin, with what did not match, and a staff alert. The booking page shows the same mark at the top, with each line of the check.
2. Open **Review the licence** on the booking: the photos taken at the pickup are listed with the licence and selfie on file. Press **View** on each to compare them side by side.
3. Call the staff member at the car if the keys have not been handed over. Finish the To do once you have looked: the mark on the booking goes with it.
4. On a rental covered by the renter''s credit card, a card that is not in the renter''s own name is also raised as **Coverage problem at pickup**.

> Good to know: The check is optional and never stops a handover by itself. Every check, matched or not, is kept as evidence and goes into the dispute pack.

## Check e-Transfer (release 49)

Sales cannot record payments. When a renter says they sent an e-Transfer, the rep uses **Renter sent an e-Transfer** on the booking''s Money tab with the amount, what it covers and a screenshot. Finance and the Admins get the alert and a To do; on Today, **Confirm received** records it (as Record a payment does, method e-Transfer) and confirms a booking waiting for payment, and **Not received** sends it back to the rep with the reason. **See the screenshot** opens the booking''s Money tab. The connector''s etransfer_check does the same, previewed then confirmed.

## Sample-car requests and renter notes (release 50)

1. A request for a sample car (an example car on the site, not a real one) is in **Requests and offers** with the other requests, marked **Sample car: not a real car**, with up to three real cars free for the dates, the same class first. Press a car or **Send an offer** to offer it with the renter''s dates; **Open the enquiry** opens the lead, where an outcome takes it off the queue.
2. Renters add notes to an open request from their account. The latest shows on the request''s row; every note is on the booking under The request as sent, as **Notes added**. You get an alert for each one.
3. **Who referred you?** on the request form: the renter chooses a salesperson, a field staff member or a referral partner. A salesperson is credited with the sale (sourced, by referral) when nobody is credited yet; field staff and partners get their referral as with their code. The booking''s history says who the renter named.
4. **Give to** on an extension and **Reassign** list every salesperson, field staff with Sales included.
5. An extension or a weekly payment is handled by whoever started it: a salesperson who started it earns on it; one the renter asked for, the weekly job made or you handled goes to Admin with no commission. Use **Give to** to give one to a salesperson.

## No card processor: confirm pay later, or a car already out

While card payments are off (Settings: **Card payments**), renters pay by Interac e-Transfer, direct deposit or cash; the pay pages, pay links, invoices and the renter portal show the e-Transfer address and the direct deposit details from Settings (**Invoices: how to pay CarmaCars**), and no card button.

- **Confirm, pay later** (on a booking waiting for payment, Admins): type why. The booking is confirmed with the rental and the deposit still owed, the reason goes in its history, and Finance gets a To do to collect them. The pickup can then be recorded with the deposit owed.
- **Car already out: record the pickup** (an offer, a booking waiting for payment or a confirmed one, Admins): give when the car went out (a time in the past), why, and the km and fuel if known. In one step the offer is booked, the booking is confirmed pay later and the pickup is recorded at that time; the booking is on rent and the renter''s incident card works at once.
- Set the coverage as usual on the booking (**Protection**): with **Own insurance (OPCF 27)** the renter is asked to upload the policy and the OPCF 27.
- A booking that ended without its pickup recorded no longer blocks its car: the conflict list names it as a note, and Fleet''s To do asks to record the handover and the return, or a no-show.
',
  '<p class="gd-p">A booking starts as a request from the website, or as an offer you send yourself to a customer on the phone. You check it, adjust it and send the offer; an offer that is out is changed in place. After that, the booking page holds the money, documents, changes and history.</p><section class="gd-task" id="requests-offers-and-bookings-bookings-now-what-is-out-coming-back-and-owed" data-gd-task><h2 class="gd-h2">Bookings now: what is out, coming back and owed</h2><p class="gd-p">Open <b class="gd-ui">Bookings</b>. It opens on <b class="gd-ui">Now</b>, one screen that refreshes by itself every 30 seconds. Every time is Toronto time.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The numbers at the top: cars out now, due back today, overdue, going out in the next 72 hours, payments due in the next 7 days (with the total) and free cars. Tap one to jump to its list.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Out now</b>: every car on rent, overdue returns first in red. Each shows the car (photo, code, plate), the renter with <b class="gd-ui">Call</b> and <b class="gd-ui">Text</b>, when it was picked up, when it is due back with a countdown, the payment plan and the next payment, the deposit held, and the km and fuel at pickup. Filter by Overdue, Due today or Payment due.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A confirmed booking whose pickup time has passed with no check-in recorded is listed as out, with <b class="gd-ui">Out (pickup not recorded)</b>. The car most likely left. Press <b class="gd-ui">Mark picked up</b>: it records the pickup at the booked time (change it if the car left at another time), the booking goes on rent, and Fleet gets a task to add the photos, km and fuel. The usual checks stay: the deposit taken (or an Admin waives it with the reason), the renter&#39;s signature (or an Admin&#39;s reason), the agreement&#39;s details, every driver verified and the coverage confirmed. If one is missing, the reason is shown.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Coming back</b>: overdue, today and tomorrow, by the time each is due.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Going out</b>: confirmed pickups in the next 72 hours, delivery or pickup, with ticks and crosses for the licence, the signed agreement, the payment, the deposit (a clock until the morning of the pickup day, when the hold is placed on the card on file) and the check-in photos (done at the handover).</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Money due</b>: every rental payment due in the next 7 days or overdue, the amount, the plan and which payment it is (for example 3 of 4).</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t"><b class="gd-ui">Free now</b>: cars available and not out, the longest idle first, with the next pickup; then the cars in maintenance or cleaning. Partners&#39; cars are counted apart.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Placeholder bookings never show on Now.</div></aside><h3 class="gd-h3">Payment plans</h3><p class="gd-p">A rental is paid in full at pickup, weekly, every 2 weeks, or monthly. A rental longer than one period (30 days) pays each period by itself. To change it, open the booking, then the <b class="gd-ui">Payment plan</b> card on Overview or Money, and press <b class="gd-ui">Change the plan</b>. Each payment is its share of the total by its days, due on the day it starts. An insurer-billed rental shows <b class="gd-ui">Insurer billed</b> and is never in Money due unless the renter owes a part. Admins, customer service and finance change the plan; fleet sees it.</p></section><section class="gd-task" id="requests-offers-and-bookings-all-bookings" data-gd-task><h2 class="gd-h2">All bookings</h2><p class="gd-p">The <b class="gd-ui">All bookings</b> tab of Bookings has the search (booking number, name, email, phone, plate or car code), the status (All, Out now, Booked, Returned, Cancelled; closed bookings are found with the search, which also finds the insurer). <b class="gd-ui">Out now</b> shows the bookings on rent and those whose pickup passed without a check-in, together. Each booking is one row: its number and status in plain words, the car with its photo, the renter with <b class="gd-ui">Call</b> and <b class="gd-ui">Text</b>, the dates, the money (paid up, to pay, overdue, insurer billed) and Bill to.</p></section><section class="gd-task" id="requests-offers-and-bookings-the-request-queue" data-gd-task><h2 class="gd-h2">The request queue</h2><p class="gd-p">Open <b class="gd-ui">Bookings</b> &gt; <b class="gd-ui">Requests and offers</b>. The oldest waiting request is at the top.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The numbers at the top: waiting for an offer, past the reply target (red), offers out, accepted but not paid, and offers expired. Each one is a filter: press it and the list shows just those, with the matching chip below marked as chosen.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">One queue, the most urgent first: the longest wait, then offers accepted but not paid, then offers out by when they expire. Each row has the car with its photo, the dates, the price, the renter with <b class="gd-ui">Call</b> and <b class="gd-ui">Text</b>, the licence (verified, to review, or not uploaded yet), who is answering it, and one button: <b class="gd-ui">Send offer</b>, <b class="gd-ui">Follow up</b> or <b class="gd-ui">Open</b>. <b class="gd-ui">Decline</b> sits beside <b class="gd-ui">Send offer</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Waiting shows how long the renter has waited (&quot;12 min&quot;, &quot;3 h&quot;, &quot;2 days&quot;); red means past the first reply target (5 minutes, set in Program settings). <b class="gd-ui">Promise</b> counts down the 2 hours the site promises the renter.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Filter by Active, New, Changes asked, Offer out, Accepted, not paid or Expired. The list remembers your last choice on that device; <b class="gd-ui">Active</b> always shows the whole queue and replaces what it remembered. When the same renter asks for the same car for overlapping dates again and the earlier request or offer expired, only the newest is listed: the older ones are linked to it and leave Requests (they keep their history). An expired offer leaves the active queue 48 hours after it expired, or once its pickup time passed; Expired lists the ones from the last 7 days. After 7 days an expired offer leaves Requests and offers and becomes a renter lead, once, in Sales and marketing &gt; Leads &gt; Renter leads (Expired offers), with the car and the dates the renter wanted and a To do for Sales to win them back. An offer still out when its pickup time passes expires by itself.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/requests</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/820"><img src="/guides/img/admin-02-requests-desktop-6521282d.jpg" alt="" loading="lazy" decoding="async" width="1440" height="820"><span class="gd-pin" style="left:38.9%;top:29.9%" aria-hidden="true">1</span><span class="gd-pin" style="left:22.2%;top:43.3%" aria-hidden="true">2</span></div></div></figure></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A request whose pickup time passes without an offer expires by itself, with a note in its history. The renter is not emailed unless &quot;Email the renter when their request expires that way&quot; is on in Program settings.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-answer-a-request-with-an-offer" data-gd-task><h2 class="gd-h2">Answer a request with an offer</h2><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The Review and offer tab shows the request as the renter sent it. The offer is already filled in from the request and the rate sheet: the price is on the right.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Nothing to change? Go to the message. To change the car, the dates, the rate type, the places, the rates and fees, the deposit or extras, open Change the car, dates, price or extras (only if needed). A place changed away from a delivery or a collection takes its fee box and its fee with it.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The price on the right updates as you change things. Above the button, one line says what the renter gets: the car, the dates, the total due at booking, and whether the car is free.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Add a message, then press <b class="gd-ui">Send the offer</b>, the one main button at the bottom (Send the offer under Next step takes you there). How long it stays open, Email or Text and Book it now are under More options, inside the change section.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/bookings/CC-10069?tab=review</span></div><div class="gd-imgwrap" style="aspect-ratio:1200/1550"><img src="/guides/img/admin-03-booking-review-desktop-353f3707.jpg" alt="" loading="lazy" decoding="async" width="1200" height="1550"><span class="gd-pin" style="left:5%;top:6.5%" aria-hidden="true">1</span><span class="gd-pin" style="left:7.5%;top:45.8%" aria-hidden="true">2</span><span class="gd-pin" style="left:74.2%;top:42.6%" aria-hidden="true">3</span><span class="gd-pin" style="left:76.7%;top:98.1%" aria-hidden="true">4</span></div></div></figure></div><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol" start="5"><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Changed fields but not ready to send? Press <b class="gd-ui">Save without sending</b>. The panel &quot;The offer as the renter sees it&quot; shows the result.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">Can&#39;t do it? Press <b class="gd-ui">Decline</b> and fill in Reason and any alternative.</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">Need an answer first? Press <b class="gd-ui">Ask the renter</b> to send a question.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/bookings/CC-10069?tab=review</span></div><div class="gd-imgwrap" style="aspect-ratio:500/80"><img src="/guides/img/admin-03-booking-review-desktop-4dd4ed06.jpg" alt="" loading="lazy" decoding="async" width="500" height="80"><span class="gd-pin" style="left:41.2%;top:52.5%" aria-hidden="true">6</span><span class="gd-pin" style="left:18%;top:52.5%" aria-hidden="true">7</span></div></div></figure></div><p class="gd-p">Opening a request takes it for you: everyone else sees &quot;Being answered by&quot; your name and since when, with Send the offer and Decline off, until you send, decline or leave (20 minutes, renewed while you work; Program settings). Press <b class="gd-ui">Take over</b> to answer one someone else holds; it is noted in the history. A second answer is refused with who answered and when. A request from the website opens to Sales after 15 minutes (Program settings); until then Admins, customer service and fleet answer it.</p></section><section class="gd-task" id="requests-offers-and-bookings-send-an-offer-without-a-request" data-gd-task><h2 class="gd-h2">Send an offer without a request</h2><p class="gd-p">Press <b class="gd-ui">Send an offer</b> at the top of Bookings, or <b class="gd-ui">Send an offer without a request</b> on Requests and offers. For a customer on the phone, by text or at the counter: no request needed.</p><p class="gd-p">The screen is seven short steps, each with one line saying what to do, and the price beside it (on a phone the total sits at the bottom of the screen: press <b class="gd-ui">See every line</b>). What most offers never need is under each step&#39;s <b class="gd-ui">More options</b>, which stays open while something in it is used.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Who is renting and when</b>: find the renter by name, phone or email, or press <b class="gd-ui">Not on file? Add a new customer</b> (full legal name, mobile, email for the offer link, date of birth). A customer already on file with the same email or phone is shown with Use: one person, one record. A renter picked from the file shows what is on their record under their name: the licence (class, number, expiry), the home address and the drivers named before, with a licence that has expired or an address over a year old flagged to ask them about. Then the pickup and the return.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Which car</b>: search by car code, plate or name; each car says Free or Not free for the dates. More options: the rate card and the type and free-only filters.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Where they pick up and return</b>: at our location, we deliver or collect (the address and distance), an airport or the owner&#39;s location. The fee each one makes shows under it, Automatic or Set by hand.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">How damage is covered</b>: the renter&#39;s own insurance, a credit card or the Protection Plan. Its price can be changed in the Fees table under The price.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Extras</b>: add-ons, when the car has any.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">The price</b>: the rate sheet price is filled in. More options: another price (a total for the trip or a rate a day, with why), Amounts I type (before or after HST), the total the renter pays, kilometres, a promo code, the deposit and a discount (an Admin), and <b class="gd-ui">Fees</b>: one table, every fee in the order a lower price cuts it (young driver, Protection Plan, then the rest). Type a new amount in its box to set it by hand; <b class="gd-ui">Reset to automatic</b> undoes it. Below: how it is paid (card online and a card hold unless you change it under More options).</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t"><b class="gd-ui">Send it</b>: who found this client (sales and customer service), a message, and Text or Email. More options: how long the offer is open, the owner&#39;s view, who found the client (an Admin) and the internal note. Above the button, <b class="gd-ui">Ready to send</b> or <b class="gd-ui">Missing:</b> with what is left; press Send and each missing field says what it needs. Press <b class="gd-ui">Send the offer to</b> the renter, or <b class="gd-ui">Save without sending</b> to keep it as a request for later. <b class="gd-ui">The offer as the renter sees it</b> is under the price.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Choices drive the charges. Take off a delivery, a collection, the Protection Plan or an add-on and its fee goes with it, even a fee set by hand: there is nothing to remove in a second place. Choose it again and the fee starts from the automatic amount.</div></aside><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>It makes the same request and offer the website makes: the renter approves, signs and pays (or you record the payment), and only then is the car on the calendar. No &quot;request received&quot; email goes to the renter for an offer you send. Staff commissions and statements count it like any other booking.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-change-an-offer-that-is-out" data-gd-task><h2 class="gd-h2">Change an offer that is out</h2><p class="gd-p">The renter has the offer (Offered), or approved it and has not paid (Signing and payment). Open <b class="gd-ui">More actions</b> on the booking and press <b class="gd-ui">Edit the offer</b>.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Change anything: the car, the dates, the places, the price, fees, the deposit, add-ons, how it is paid. Each changed field is highlighted and the before and after are listed. Amounts I type (Before tax or After tax) and the Total the renter pays (after tax) work as on Send an offer.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Write what changed in Message to the renter. How long the offer is open and Email or Text are under More options.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Send the update</b>: the renter gets the new version by email or text (ticked), and the old version no longer counts. Or press <b class="gd-ui">Save without sending</b> and tell them yourself. After you save, the screen shows the offer as saved.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">A confirmed booking is changed with <b class="gd-ui">Change the booking</b> (Propose a change, below).</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>No need to withdraw first. <b class="gd-ui">Withdraw the offer</b> is only for taking it back for good; <b class="gd-ui">Send again, later expiry</b> gives the renter more time, and <b class="gd-ui">Renter approved by phone</b> records a yes given on a call.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-edit-a-booking-that-has-started" data-gd-task><h2 class="gd-h2">Edit a booking that has started</h2><p class="gd-p">On a confirmed, on-trip or returned booking (an Admin: a closed one too), press <b class="gd-ui">Edit</b> at the top of the booking, or <b class="gd-ui">Extend</b> for a new return only.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Change the pickup or the return (extend or shorten: the rental charge is worked out again at this booking&#39;s rates), the car (on trip: the car it leaves goes to Out of service for Fleet to check), the rental charge for the trip, each fee, the kilometres a day, the deposit (an Admin) and the note.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Type why, if you like, and tick <b class="gd-ui">Email the renter what changed</b>, or leave it off for a silent correction. Press <b class="gd-ui">Show the effect</b>: the dates, rental, total and deposit before and after show, nothing saved yet. Then press <b class="gd-ui">Save the changes</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">What is open now shows at once: <b class="gd-ui">Email a pay link</b> or <b class="gd-ui">Text a pay link</b> for exactly that amount, <b class="gd-ui">Charge</b> the saved card (the renter agreed), or record cash or an e-Transfer on the Money tab.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Each edit is kept with who, when, why, before and after (Edits, under the form) and in the booking&#39;s history. A closed booking&#39;s owner split and the staff commission follow. To have the renter accept and sign first, use Propose a change instead.</div></aside><p class="gd-p">In the form, type the <b class="gd-ui">Daily rate</b> and the rental charge follows (the days of the booking times the rate); type one of the two, not both. A car that is not in the fleet is typed in under the car list with <b class="gd-ui">The car is not in our fleet: add it</b>; it is not on our insurance until an Admin confirms it.</p></section><section class="gd-task" id="requests-offers-and-bookings-restore-a-version-of-a-confirmed-booking" data-gd-task><h2 class="gd-h2">Restore a version of a confirmed booking</h2><p class="gd-p">Once a confirmed booking has been changed, Overview, in the folded <b class="gd-ui">Edit the booking</b> section, shows <b class="gd-ui">Versions of this booking</b>: the booking before its first change, then one version after each change (a fee changed on its own too), the newest marked current.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Find the version to go back to (its dates, days, car, rental charge and total are listed) and press <b class="gd-ui">Restore this version</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The preview shows what changes: the dates, the car, the rental charge, the total, and what the renter would owe or be owed. Nothing is changed yet.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Type why, tick <b class="gd-ui">Tell the renter what changed</b> if they should know, and press <b class="gd-ui">Restore version</b> with its number. The dates, the car, the rental charge and every fee go back exactly as they were in that version.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">It is one more change in the history, with your name and the reason. Payments are never touched: a difference is a balance to collect or a credit to settle, as with any edit.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>The same checks as Edit: the car must be free for those dates, and customer service and Sales restore only while Program settings let staff change bookings (and fees). A version kept before Release 45 has no fees with it: its dates, car and rental charge go back and the fees stay as they are; the preview says so.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-fees-a-forgotten-fee-and-the-balance" data-gd-task><h2 class="gd-h2">Fees, a forgotten fee and the balance</h2><p class="gd-p">On the booking&#39;s Money tab, Fees lists each fee. Press <b class="gd-ui">Change or add a fee</b>.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Type a new amount (for the whole trip, before HST) beside any fee, or choose one not on the booking (the young driver fee shows its price for these dates), or add a charge of its own with or without HST.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Save the fees</b>. The balance shows by part (rental, fees) with the pay link, the saved card and Record a payment beside it.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The renter sees the balance on their booking with a Pay button, and pays by card on the secure card form.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Every change is recorded (Changes to the fees): the amount before and after, who and why. Customer service and sales may change fees while Program settings, Staff may change fees, is on. To remove a fee, type 0 and the reason: an Admin removes a charge of its own or the short-notice upcharge even on a confirmed or on-trip booking, and the renter is not told.</div></aside><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Changing the amount of a line on the Money tab changes the booking&#39;s total and balance with it, so no balance appears that nobody owes. An Admin can set the total directly with <b class="gd-ui">Change the total</b>: the difference goes on the rental charge.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-a-renter-with-only-a-debit-or-prepaid-card" data-gd-task><h2 class="gd-h2">A renter with only a debit or prepaid card</h2><p class="gd-p">A credit card is required by default: the deposit must be on a credit card so the deductible can be charged. The pay page tells a renter with only a debit or prepaid card to contact us.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On the booking&#39;s Money tab, press <b class="gd-ui">Allow debit and prepaid cards for this booking</b> and type the reason. Who and when are kept, and the change is in the booking&#39;s history.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The booking&#39;s pay page, staff pay links and deposit hold then take a debit or prepaid card, and the renter is told the hold lowers the money available on the card until it is released, which can take several business days.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Require a credit card again</b> turns it off.</div></li></ol></div><p class="gd-p">The Money tab shows each card used and its type (credit, debit, prepaid). A booking on credit card rental coverage is always paid on the credit card that carries the coverage, and cannot be allowed. Program settings, <b class="gd-ui">Card types accepted</b>, can open debit and prepaid cards to every booking.</p></section><section class="gd-task" id="requests-offers-and-bookings-correct-a-renter-s-details" data-gd-task><h2 class="gd-h2">Correct a renter&#39;s details</h2><p class="gd-p">On the renter&#39;s page (People, Renters) or on any of their bookings, <b class="gd-ui">Edit renter</b>.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Correct the name, email, phone, date of birth, licence, home address (start typing to find it) or the staff note.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">A new email also becomes their sign-in at once (no confirmation needed for a typo you correct); tick <b class="gd-ui">Email the renter a link to set a password</b> to send one there. Unsigned agreements and offers go to the new address.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Save the renter</b>. An email that another renter has is refused with their name; the same phone is a warning.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">The same person entered twice? Possible duplicates (same email, same phone, or same name and date of birth) shows under the renter. <b class="gd-ui">Merge into this record</b> moves the other record&#39;s bookings, licences, cards, payments, documents and messages here and fills any detail missing here; the other record stays, blocked, with the merge in both histories.</div></li></ol></div></section><section class="gd-task" id="requests-offers-and-bookings-the-money-tab-rental-charges-and-security-deposit" data-gd-task><h2 class="gd-h2">The Money tab: Rental charges and Security deposit</h2><p class="gd-p">The booking&#39;s Money tab opens on a strip with the three numbers that matter: <b class="gd-ui">Rental due</b>, <b class="gd-ui">Deposit</b> (one word: Not collected, Held, Charged, Released or Partly kept) and <b class="gd-ui">Total paid</b>. Below are two panels, side by side on a computer and one above the other on a phone. Collecting one never touches the other, and every receipt says which one it is.</p><p class="gd-p"><b class="gd-ui">Rental charges</b>: each line of the price and the total, Paid, then Balance due.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The one main button, Collect (the amount) rental: choose how. <b class="gd-ui">The card on file</b> charges it now (Finance or an Admin); <b class="gd-ui">A payment link by text</b> or <b class="gd-ui">A payment link by email</b> sends the renter the secure card form; <b class="gd-ui">On this device: hand it to the renter</b> opens it for the renter to type; <b class="gd-ui">Cash, e-Transfer or another way (record it)</b> records money received (an e-Transfer, cheque or transfer needs its reference). For: the rental and fees together by default, or one of them. With the card on file, the rental and fees together are one charge with one receipt that lists both (the rental is paid first, then the fees; an insurer&#39;s part and money already received another way are left out). The renter gets a receipt; <b class="gd-ui">Print</b> prints one to hand over.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">A later charge</b> (before the return): on the card on file, by a link, on this device, or recorded. Choose the <b class="gd-ui">Reason</b> from the list (Mileage overage, Fuel, Cleaning, Smoking, Late return, Tolls, Tickets/fines, Damage, Missing items, Other) and add a note; Other needs its note. The renter&#39;s receipt shows the reason.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Save a card</b> saves the renter&#39;s card without charging it. The fees (<b class="gd-ui">Change or add a fee</b>), failed card payments (<b class="gd-ui">Paid another way</b>), payments received another way and <b class="gd-ui">Refund</b> sit in this panel too. The history lists rental payments only.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">An offer paid another way: once the renter approved and signed and the money is recorded, the booking is confirmed (or press <b class="gd-ui">Confirm the booking</b>).</div></li></ol></div><p class="gd-p"><b class="gd-ui">Security deposit</b>: the amount, how it is taken (a credit card hold, a debit or prepaid card at the standard multiple, a charge, or cash), its status in one word and the next step.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Not collected: the one main button, Collect (the amount) deposit. <b class="gd-ui">Hold on the card on file</b> places the hold now (Finance or an Admin); <b class="gd-ui">A deposit hold link by text</b> or <b class="gd-ui">A deposit hold link by email</b>, or <b class="gd-ui">A hold on this device: hand it to the renter</b>; <b class="gd-ui">Charge the card on file as the deposit</b> only when no hold can be placed; <b class="gd-ui">Cash or e-Transfer (record it)</b>. The rental balance is not touched.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Before every pickup the deposit hold link is texted to the renter on its own: 24 hours before (at once when the pickup is sooner), for a confirmed booking whose deposit is a card hold with no hold yet. The panel says <b class="gd-ui">Deposit link texted</b> and when it was opened. No mobile number, or the text not sent: a task <b class="gd-ui">Deposit link not sent</b>. <b class="gd-ui">Settings</b>, then Site settings, Deposit link by text: on or off, and the hours.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Held, while the car is out: <b class="gd-ui">Release</b> (an Admin, with the reason), <b class="gd-ui">Keep part (damage/fees)</b> with the amount and the reason from the list, or <b class="gd-ui">Re-authorize the hold</b> on the saved card before it lapses (the panel shows when the hold expires). A job re-authorizes it by itself about 24 hours before it expires; if it cannot, Finance and the Admins get the alert <b class="gd-ui">Deposit hold not re-authorized</b>.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Hold expired</b>: a card hold lasts about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise. Once it has expired, nothing can be kept from it: the panel says Hold expired, Keep and Release are hidden, and <b class="gd-ui">Charge the card on file instead</b> opens the later charge with the amount and the reason filled in.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">After the return: <b class="gd-ui">Settle the deposit</b> (below).</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Waive the deposit</b> (an Admin, before it is taken), <b class="gd-ui">Change the debit deposit</b> (any amount of 0 or more, with a reason; 0 waives it, empty means the standard multiple), and <b class="gd-ui">Allow debit and prepaid cards for this booking</b> sit in this panel. The history lists deposit payments only.</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">A deposit taken in cash or by e-Transfer is given back the same way after the return: Finance gets a task; press <b class="gd-ui">Returned</b> with the reference or receipt number.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Statements, reconciliation and the deposit settlement read each payment with its method: a cash deposit is never refunded to a card.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-settle-the-deposit" data-gd-task><h2 class="gd-h2">Settle the deposit</h2><p class="gd-p">The deposit is never given back by itself. Finance or an Admin settles it after the return: on the booking&#39;s Money tab, under Deposit, press <b class="gd-ui">Settle the deposit</b>. Issue the Check-out statement first.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The form shows the deposit, what is still available, the charges owed from the statement and what is taken from the deposit for them. What the deposit does not cover is charged to the card on file; with no card (or a card declined), the renter gets a pay link by email and text, and Finance has a task until it is paid.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Tolls and tickets can take up to 7 days to come in. Inside that window the whole rest of the deposit is filled in as the hold-back, until the window ends. To give it back sooner, tick Release now anyway: a toll that comes in later is charged to the card on file.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Something still open keeps the whole deposit: an incident, a claim, new damage at the return not priced, damage found later not billed, a toll or ticket on the car during the rental not matched or not charged, a card dispute, or charges not on a statement yet. The form lists them. Only an Admin can release part of it, with the reason; it is recorded.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Damage: <b class="gd-ui">Keep the whole deposit (damage)</b> turns what is left of the deposit into a damage charge, with what was damaged and the photos; the renter is told. <b class="gd-ui">Bill damage</b> adds a damage charge up to the $2,500 deductible (more goes through a claim): the deposit pays first, then the card on file.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Press <b class="gd-ui">Settle</b>. The money moves at Airwallex at once: the charges are collected and what is not owed is refunded or the hold released. A step Airwallex refuses is tried again by itself, and Finance gets a task if it keeps failing.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A card hold lapses after about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise. While the car is out, or returned and not settled, the hold is collected in full a day and a half before it lapses: that keeps the money, and the settlement refunds what is not owed. A hold that lapses anyway is charged to the saved card, and Finance is told at once.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-a-booking" data-gd-task><h2 class="gd-h2">A booking</h2><p class="gd-p">Open <b class="gd-ui">Bookings</b> &gt; <b class="gd-ui">Bookings</b>, then a booking number. Or type the number in the search box.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Tabs: Overview, Money, Changes, History, and Drivers and documents.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">At the top, one summary: the dates and places, the car, the renter, the days, the total and who pays. Overview shows it once; the price lines are folded (the Money tab has the payments). Edit the booking (with its versions), Renter details, the Billing schedule and the request with its offers are folded sections: open the one you need.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Open tasks for this booking show only when there are some. The Protection card says how damage to the car is covered: <b class="gd-ui">Change protection</b> shows the three options side by side, each with its price change and the new total. Pick one, add what it needs and the reason, then press the Switch to button.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Top right: <b class="gd-ui">Email the renter</b> and <b class="gd-ui">More actions</b>, the menu with <b class="gd-ui">Edit the offer</b>, <b class="gd-ui">Stop blocking the calendar</b>, <b class="gd-ui">Cancel for the renter</b>, <b class="gd-ui">Cancel by CarmaCars</b> and the rest.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Under the booking number: <b class="gd-ui">Next step</b>, what happens next and who does it, with one button for that step (for example <b class="gd-ui">Send the offer</b>, <b class="gd-ui">Sign on this device</b> or <b class="gd-ui">Check in the car</b>); then where the booking is on its way, from Request to Closed, with the dates, the days, the total and who pays.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/bookings/CC-10065</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/960"><img src="/guides/img/admin-04-booking-desktop-b56b668a.jpg" alt="" loading="lazy" decoding="async" width="1440" height="960"><span class="gd-pin" style="left:50%;top:46.6%" aria-hidden="true">2</span><span class="gd-pin" style="left:85.4%;top:14.5%" aria-hidden="true">4</span><span class="gd-pin" style="left:22.9%;top:26.8%" aria-hidden="true">5</span></div></div></figure></div></section><section class="gd-task" id="requests-offers-and-bookings-check-a-car-out-or-in" data-gd-task><h2 class="gd-h2">Check a car out or in</h2><p class="gd-p">From the booking, with your phone or a tablet: the same checklist field staff use.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A confirmed booking shows <b class="gd-ui">Check in (pickup)</b> under Check-in, check-out and signing; a booking on rent shows <b class="gd-ui">Check out (return)</b>. Today lists the check-ins and check-outs due, each with <b class="gd-ui">Check in</b> or <b class="gd-ui">Check out</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The checklist opens: the ready check, the renter and their licence and card, the odometer (km) and fuel or charge, the keys, the photo set (every side, the wheels, the interior, the odometer and fuel gauge, the plate), damage marks with close-ups, then the renter and you sign.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Photos wait on the device without a connection and upload in the background. Each keeps its time, and the place when the device allows location.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">A field job of the booking is taken over (the history says so); with no job, one is made for you. When done, press <b class="gd-ui">See the photo report</b>.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>Fleet, Sales and Customer service check cars out and in the same way from their own booking page.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-the-photo-report-late-returns-and-the-return-charges" data-gd-task><h2 class="gd-h2">The photo report, late returns and the return charges</h2><p class="gd-p">Under Check-in, check-out and signing, press <b class="gd-ui">Photo report</b>.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The report shows the due-back time, the actual check-in and check-out, Late by (or Overdue by while the car is out), the odometer and kilometres over the allowance, the fuel or charge out and in, every photo with its time and place, and the damage.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">At check-out the mileage overage and the fuel or recharging are written to the return charges at once. A late return (after the grace period of the fee defaults) is not: it waits for a choice on the booking (see &quot;A late return is a choice&quot;). The fuel is a suggested line: the car&#39;s tank x the fuel missing x the pump price of its grade (Program settings, updated weekly) x 1.25, plus the refuelling fee; an electric car the battery kWh x the charge missing x the price a kWh, plus the fee. A pump receipt entered later replaces it. Fleet and Finance confirm it on the deposit review; it is never charged to a card by itself.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Not charging one? Press <b class="gd-ui">Waive</b> beside it and give the reason: it stays waived if the charges are worked out again.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">The time was wrong? Press <b class="gd-ui">Correct the check-out time</b> (or the check-in time) with the reason: lateness follows, a return that is no longer late loses its late charge, and the history keeps both times.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">The renter gets the same report (without these buttons) by email and in their Documents. Late by shows on the booking and in the Bookings list.</div></li></ol></div><h3 class="gd-h3">The renter says the car is back</h3><p class="gd-p">Every overdue email, text and alert (at the return time, at 15 minutes and the final notice) has a one-tap <b class="gd-ui">I&#39;ve returned the car</b> link, and the renter&#39;s booking page has the button. The renter can add photos, the odometer, the fuel level and the time they returned it. Sending it stops every overdue notice of the booking at once, the booking shows <b class="gd-ui">Returned, waiting for confirmation</b>, and Fleet gets an urgent To do: &quot;The renter says the car is back&quot;.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open the booking. The card <b class="gd-ui">The renter says the car is back</b> shows what the renter gave, marked renter-provided, with their photos.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Check the car: the return place, the tracker, the photos.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Confirm</b> to complete the trip. Correct the odometer, fuel or return time first if they are wrong: the late charges follow the time you confirm. The renter&#39;s photos join the check-out report.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Or press <b class="gd-ui">Deny</b> and say why. The renter gets your reason by email and text, and the overdue notices start again.</div></li></ol></div><p class="gd-p">Checking the car in the usual way also completes the trip and stops the notices. Admins, Fleet, Sales, Customer service and field staff can Confirm or Deny.</p></section><section class="gd-task" id="requests-offers-and-bookings-signatures-on-the-spot-or-by-link" data-gd-task><h2 class="gd-h2">Signatures on the spot, or by link</h2><p class="gd-p">The renter or an additional driver signs the rental agreement on your device, or on their own phone.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">While a signature is missing, the booking shows <b class="gd-ui">Sign now on this device</b>, <b class="gd-ui">Email the signing link</b> and <b class="gd-ui">Text the signing link</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">No agreement made yet (the renter has not saved their details at home)? <b class="gd-ui">Sign now on this device</b> still shows: press <b class="gd-ui">Prepare the agreement to sign now</b> and it is made on the spot.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Sign now on this device</b>: confirm the name matches their licence and that you saw the original licence (photograph it if none is on file), then press <b class="gd-ui">Hand the device to</b> and their name.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">They read both agreements (CarmaCars&#39; and Blind Spot&#39;s), tick the statements and sign. Then <b class="gd-ui">Back to the staff view</b> for the next signer.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">The record is the same as signing online, and says it was signed in person, collected by you, on your device. It is printed on the signed copy&#39;s signature record page.</div></li></ol></div></section><section class="gd-task" id="requests-offers-and-bookings-rental-agreements-every-version-every-field" data-gd-task><h2 class="gd-h2">Rental agreements: every version, every field</h2><p class="gd-p">The booking&#39;s Rental agreements card: the current version of CarmaCars&#39; and Blind Spot&#39;s agreements, every earlier one, and what is still blank.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Once the agreement is signed and countersigned, any change to what it prints makes a new version of both documents by itself: the dates, the price lines, the car, a driver added or corrected, the coverage, the deposit or how it was paid, an address.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">A change to the dates, the price, the car, the drivers or the coverage option is signed again: the renter (and each driver it affects) gets their link by email and text, and the card shows &quot;Agreement v3 waiting for signature&quot;. A correction (a typo in an address, a plate written differently) is filed without signing; the renter gets the corrected copy by email.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Check-in makes the &quot;as picked up&quot; copy (time out, km out, fuel out, the car&#39;s plate and VIN, the check-in report), countersigned by whoever checked the car out; check-out makes the closing copy (time in, km in, driven and charged, fuel in, late hours, damage, the return charges, the final totals). Both go to the renter by email.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Every version</b> lists each one with what changed and both PDFs. <b class="gd-ui">Resend the signing links</b>, or press the button with their first name beside it to have them sign on your phone or tablet.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">The card lists what the agreements still print blank (a licence expiry, the insurer&#39;s policy number, the insured vehicle, a VIN). Type the values and press <b class="gd-ui">Save the missing fields</b>: the agreements follow.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">Check-in stops while a field a claim needs is blank. An Admin can let it go ahead: type the reason and press <b class="gd-ui">Override</b>; the reason is in the booking&#39;s history.</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t"><b class="gd-ui">Make the agreements again</b> checks both against the booking at once (they also follow every change by themselves).</div></li><li><span class="gd-n" aria-hidden="true">8</span><div class="gd-t"><b class="gd-ui">Edit the wording</b> (Admin only) changes CarmaCars&#39; agreement text for this booking: press <b class="gd-ui">Change</b> beside a clause, edit its text, say why and press <b class="gd-ui">Save the wording</b>; <b class="gd-ui">Add</b> writes Additional terms at the end of Part 2. Only clauses not required by law or the insurer can be removed; the consents are fixed, and Blind Spot&#39;s form (the insurer&#39;s official form) is never changed. Before the renter signs, the agreement is made again; after, the change is a new version they sign, and <b class="gd-ui">Every version</b> shows each clause before and after.</div></li></ol></div></section><section class="gd-task" id="requests-offers-and-bookings-signing-that-holds-up-in-a-dispute" data-gd-task><h2 class="gd-h2">Signing that holds up in a dispute</h2><p class="gd-p">Every signature on the site is made the same way: rental agreements, amendments and new versions (remotely or on your device), and the owner agreements, schedules and forms, a co-owner&#39;s link, the partner, investment and staff agreements.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The licence on file is shown. A 6-digit code to their phone or email on file is optional: the signer may press <b class="gd-ui">Verify by code (optional)</b>, and Program settings, E-signing, <b class="gd-ui">ask for a one-time code</b> makes it a required first step again (off by default). Without the code, the certificate says the identity was not confirmed by a code.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">They say they read the documents, initial the key terms (each initials box is saved with <b class="gd-ui">Save initials</b>; <b class="gd-ui">Clear</b> takes it back to initial again) (damage and the deductible, the deposit and later charges, fuel, kilometres and late returns, their coverage, cancellation), give three consents (to sign electronically, to receive records electronically, to card charges under the agreement) and draw their signature.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Owners, partners, investors and staff do the same for their documents: the code, the reading, the key terms of their documents initialled (for example the Enrollment Agreement&#39;s three confirmations, Form C&#39;s acknowledgments, Schedule C, the staff agreement&#39;s confidentiality), two consents and the drawn signature. Form C&#39;s witness still types their name beside the owner.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Each step is recorded with its time, IP address and device, and the place when the device shares it. The signed PDFs end with a certificate of completion; anyone can check a signed file at <span class="gd-url">carmacars.ca/verify</span>.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Typed names are off. For a signer who cannot draw, an Admin can turn on the accessibility fallback: <b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program</b>, Esign typed fallback.</div></li></ol></div></section><section class="gd-task" id="requests-offers-and-bookings-card-disputes-the-evidence-pack" data-gd-task><h2 class="gd-h2">Card disputes: the evidence pack</h2><p class="gd-p">Everything that proves the rental, in one PDF for the card dispute.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">When a card payment is disputed, the evidence pack is built by itself from the card dispute notice: the signed agreements with their certificates, the check-in and check-out reports with time- and GPS-stamped photos, kilometres and fuel, the licence and the identity check (the selfie match), the IP address and device of each signature, the payments and charges, every message to the renter and their replies, staff notes, earlier trips by the same person or card, and the card checks when the processor gives them. To do gets an urgent task.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Every extra charge has its own page: the clause and the agreement version the renter signed, the notice sent before billing with its delivery (sent, delivered, the provider&#39;s message id), the receipts and invoices, the photos, the Tracker readings (the speed series of a speeding charge, the route and the location at the return) and the evidence the registry found.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The cover letter is written for the dispute&#39;s reason: fraud, not recognised, not received, credit not processed, duplicate, subscription cancelled or general.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Photos are made smaller to fit 4.5 MB, never left out.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Open the booking: the Rental agreements card shows the pack. Press <b class="gd-ui">Download</b> to check it, then press <b class="gd-ui">Send to Airwallex</b> on the Dispute evidence pack before the evidence date: the renter&#39;s licence and selfie, the condition report photos and the rental facts go to Airwallex on the dispute itself, and the pack is marked submitted. For a pack that goes elsewhere (a bank, an insurer, small claims), send the PDF there and press <b class="gd-ui">Mark submitted</b>. An alert reaches the Admins 5, 2 and 1 days before the date while it is not submitted.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Build the dispute evidence pack</b> makes one at any time (an Admin or Finance). For a dispute without a card, the same menu builds <b class="gd-ui">Dispute pack: e-Transfer or cash renter</b>, <b class="gd-ui">Pack for insurer billing</b> or <b class="gd-ui">Small claims court bundle</b> (download it).</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">To set the deadline: on the Rental agreements card open <b class="gd-ui">Dispute evidence pack</b>, choose the <b class="gd-ui">Evidence deadline</b> and press <b class="gd-ui">Prepare the pack</b>. The checklist shows what it holds: the renter&#39;s licence front and back, the selfie, other IDs, the signed agreement, built with all of it, submitted. The Admins get the To do titled Submit the dispute pack, due on the deadline, and the alerts 5, 2 and 1 days before.</div></li><li><span class="gd-n" aria-hidden="true">8</span><div class="gd-t">Another person&#39;s ID (the renter&#39;s partner, a second driver): type <b class="gd-ui">Whose ID</b> (for example &quot;Partner: full name&quot;), choose the <b class="gd-ui">Photo of the ID</b> (JPEG or PNG) and press <b class="gd-ui">Add the ID</b>. It is kept with the booking and the pack is built again with it, beside the renter&#39;s licence and selfie.</div></li><li><span class="gd-n" aria-hidden="true">9</span><div class="gd-t"><b class="gd-ui">Download the pack</b> to check it, then press <b class="gd-ui">Send to Airwallex</b> before the deadline (or send it where it goes and press <b class="gd-ui">Mark submitted</b>). Only an Admin sends or marks it.</div></li></ol></div></section><section class="gd-task" id="requests-offers-and-bookings-evidence-for-every-fee" data-gd-task><h2 class="gd-h2">Evidence for every fee</h2><p class="gd-p">Every fee is charged only with its evidence. The evidence registry (one rule per fee) says what each fee needs and where it comes from by itself:</p><div class="gd-tablewrap" tabindex="0" role="region" aria-label="Table"><table class="gd-table"><thead><tr><th scope="col">Fee</th><th scope="col">Evidence</th></tr></thead><tbody><tr><td>Late return</td><td>The return time, the Tracker location at the return, the late notices sent</td></tr><tr><td>Kilometres, fuel</td><td>The readings at pickup and return, and the pickup and return photos</td></tr><tr><td>Toll</td><td>The 407 statement line, and the Tracker route</td></tr><tr><td>Ticket</td><td>The ticket notice PDF</td></tr><tr><td>Speeding</td><td>The Tracker speed readings and map</td></tr><tr><td>Smoking, cleaning</td><td>The guided photos (3 or more) and a written description</td></tr><tr><td>Damage</td><td>The close-ups at the return, compared with the pickup photos</td></tr><tr><td>Non-return, improper return, theft</td><td>The Tracker, the notices, the tow, impound, police or repossession receipts</td></tr><tr><td>Tires and roadside</td><td>The provider&#39;s invoice and photos</td></tr><tr><td>Add-ons, young driver, delivery</td><td>The booking record and the signed clause</td></tr></tbody></table></div><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A fee whose evidence is missing shows <b class="gd-ui">Needs evidence: not charged yet</b> on the booking&#39;s Money tab (Evidence for every fee). To do gets a task for Field (in the Fleet queue, titled &quot;Field:&quot;), Fleet or Finance with exactly what to capture.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Attach evidence</b> on the line: a receipt, an invoice, a photo or a notice (photo or PDF), or a note. The evidence is checked again at once.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Until it is complete the fee stays off the renter&#39;s statement; the rest of the statement goes as usual. Once complete after the Check-out statement, Finance gets a To do to bill it.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">An Admin may press <b class="gd-ui">Charge without evidence</b> with the reason; it is kept on the line, in the booking&#39;s history and in a dispute pack.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">It applies to every way a fee is added: the return checklist, the deposit review, change_booking_fees in the connector, tolls charged at import and the charges written at the return.</div></li></ol></div></section><section class="gd-task" id="requests-offers-and-bookings-return-charges" data-gd-task><h2 class="gd-h2">Return charges</h2><p class="gd-p">On the Money tab, <b class="gd-ui">Add a return charge</b> (an Admin, Finance or Fleet). Each amount is a Program setting (Return charges and fee evidence), plus HST, and it is CarmaCars&#39; revenue, not the owner&#39;s:</p><ul class="gd-ul"><li>Non-return ($1,000): not back by the deadline of the final late notice. Add the tow, impound, storage or repossession costs as lines at cost. The daily rate, per-day fees and late fees keep running until the car is recovered.</li><li>Improper return ($250 plus costs): left at the wrong place, keys not returned, left unlocked or unsecured, or a drop-off we did not agree to.</li><li>Theft recovery ($1,500 plus costs): the deductible rules of the claim still apply.</li><li>Flat tire, blowout or roadside call-out (tow, boost, lockout, fuel delivery): the actual cost plus $50. Not charged for a mechanical fault that is not the renter&#39;s. &quot;Roadside assistance included&quot; on the site stays true: the line is included, the service costs are the renter&#39;s.</li></ul><p class="gd-p">A non-return or theft incident opens a Fleet To do to add the charge once the car is recovered. The agreement clauses (10.6 to 10.8, 11.6) apply to updated agreements without signing again.</p></section><section class="gd-task" id="requests-offers-and-bookings-the-licence-before-an-offer-is-accepted" data-gd-task><h2 class="gd-h2">The licence before an offer is accepted</h2><p class="gd-p">Front, back and a selfie, from the request on.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">After sending a request the renter is asked for their licence. A licence already on file from an earlier booking is used again while it is valid after the return.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The offer cannot be accepted (by the renter, or by you on their word) and nothing is paid until the licence and its expiry date are on file.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Review the images as usual with <b class="gd-ui">Review documents</b>: the card Renter documents is on Review and offer too.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">The switch is in <b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program</b>, Booking requests and offers: Booking licence required (on), with the selfie (on).</div></li></ol></div></section><section class="gd-task" id="requests-offers-and-bookings-the-licence-reader" data-gd-task><h2 class="gd-h2">The licence reader</h2><p class="gd-p">Every licence photo is read on upload: the back&#39;s barcode first, else the vision model.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The renter&#39;s empty licence fields are filled from the read; the renter confirms them. A blurry or cut-off photo is taken again at once.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Review documents</b> shows what was read and one line per check, Pass or Flag: photos, valid to the return, class accepted, age at pickup, name and date of birth, the Ontario number, front and back, and the main driver&#39;s Ontario licence. Staff still approve.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program</b>, Driver&#39;s licence reader: <b class="gd-ui">Approve automatically when every check passes</b> (off). On: a driver whose front and back both read sharp and every check passes is approved in your name; anything flagged waits for a person.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Primary driver must hold an Ontario licence</b> (on): a main driver with a licence from elsewhere becomes an additional driver, the booking needs &quot;Primary driver: Ontario licence needed&quot; and pickup is blocked. The renter adds a main driver, who signs on their own link. On the document review, <b class="gd-ui">Let it go (staff) or undo (Admin)</b>: undo puts the first main driver back; let it go needs a reason.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>What was read is staff only and is deleted with the licence image. The licence number is never written to the logs.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-renter-documents-licence-and-proof-of-coverage" data-gd-task><h2 class="gd-h2">Renter documents: licence and proof of coverage</h2><p class="gd-p">A renter&#39;s licence photos, selfie and proof of coverage (OPCF 27 or a credit card&#39;s rental coverage) are checked before the handover. You check them yourself; no task is needed.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A booking with documents waiting is a line on To do: &quot;Check &#39;s documents for booking &quot;, marked Now when the pickup is within two days. Press <b class="gd-ui">Review documents</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The pop-up shows each driver&#39;s images and the coverage: the insurer, policy number and expiry, or the card, its type and whether the name matches.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">What to check is written once at the top. One wrong? Open <b class="gd-ui">Reject this one</b> under it, type the reason the renter reads and press <b class="gd-ui">Reject</b>: they are asked for a new one.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Then press <b class="gd-ui">Approve all</b>: every image, the proof of coverage and the Protection Plan still waiting are approved in one step. The number in the button is exactly what it approves (an image whose file was removed is not counted), and an image not tied to a driver of the booking is listed under <b class="gd-ui">Other documents</b>. Anything the system refuses is named with the reason.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">The same pop-up is on the booking: the card Renter documents (<b class="gd-ui">Review documents</b>) on Overview and on Drivers and documents.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">A document already approved or rejected, and each page of the proof of coverage (pink slip, OPCF 27 endorsement page), has <b class="gd-ui">View</b>: it opens the image (or the PDF) again through a link that lasts one minute, and the view is written to the audit log. After the 90-day removal of identity images the line reads <b class="gd-ui">Removed on</b> and the date, with nothing to open. Owners never see these documents.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>The site checks each licence by itself: the photos, the name, the date of birth, the expiry, the class and the province. It asks the renter for what is missing, and the person at the handover compares the face. You get a To do, &quot;allow this licence or not?&quot;, only when the renter was asked and the licence still may not drive within a day of the pickup, or when the face does not match.</div></aside><aside class="gd-box"><span class="gd-lbl">Tip</span><div>Each opening of a renter&#39;s documents is logged. The links to the images last one minute. Field staff can also check a licence in person at the check-in (photos and four checks): the history says &quot;checked in person&quot;. Field staff also review the licence images (not the coverage) of bookings on their own jobs in the next 7 days from My jobs, with the same Approve all or a reason to reject: the history says the reviewer&#39;s role, field. Sales review the licence images (not the coverage) of any booking being arranged or under way from their To do or the booking, with the same Approve all or a reason to reject: the history says the role, sales.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-payments-by-day" data-gd-task><h2 class="gd-h2">Payments by day</h2><p class="gd-p"><b class="gd-ui">Money</b> &gt; <b class="gd-ui">Payments</b>, the <b class="gd-ui">By day</b> tab: every payment and refund of a day or a range, by method, the cash drawer and the refunds waiting. Finance has the same screen.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Choose From and To and the methods (card, e-Transfer, cash, cheque, platform payout, insurer, bank transfer, pre-authorized debit, other), then press <b class="gd-ui">Show</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Totals by method and for each day; cards read as the card and its last four digits, never a code.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The cash drawer: expected (cash in less cash given back) against the count Finance records with <b class="gd-ui">Record the count</b>; a difference shows over or short.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Refunds waiting: every refund asked for anywhere with the policy maths. <b class="gd-ui">Approve</b> or <b class="gd-ui">Decline</b> with the reason in the row, then <b class="gd-ui">Issue the refund</b>.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Export CSV</b> for the bookkeeper.</div></li></ol></div></section><section class="gd-task" id="requests-offers-and-bookings-propose-a-change-to-a-confirmed-booking" data-gd-task><h2 class="gd-h2">Propose a change to a confirmed booking</h2><p class="gd-p">The renter gets an email and answers on their booking. The calendar moves only when they accept.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open the booking&#39;s Changes tab. Under Propose a change, set the new pickup, return or car.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Leave the price empty: a later return costs what a day of this booking costs (rental, fees and coverage, HST included; the preview shows the price a day). To price it by hand, type a New rental charge before tax, or the new total with HST.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Write the Reason, for the renter. They read it.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Press <b class="gd-ui">Preview the price</b>, then <b class="gd-ui">Send to the renter</b>.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/bookings/CC-10065?tab=changes</span></div><div class="gd-imgwrap" style="aspect-ratio:1200/520"><img src="/guides/img/admin-05-booking-changes-desktop-97008b21.jpg" alt="" loading="lazy" decoding="async" width="1200" height="520"><span class="gd-pin" style="left:17.5%;top:33.7%" aria-hidden="true">1</span><span class="gd-pin" style="left:9.2%;top:50%" aria-hidden="true">2</span><span class="gd-pin" style="left:38.3%;top:71.2%" aria-hidden="true">3</span><span class="gd-pin" style="left:12.9%;top:91.9%" aria-hidden="true">4</span></div></div></figure></div></section><section class="gd-task" id="requests-offers-and-bookings-who-a-booking-is-credited-to" data-gd-task><h2 class="gd-h2">Who a booking is credited to</h2><p class="gd-p">Overview (and Review and offer) shows the Sales credit: the staff member the booking counts for in their sales.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A quote or a rental is credited to whoever created or added it. A request from the website is credited to whoever sent its first offer.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">To give it to someone else, press <b class="gd-ui">Reassign</b>, choose who (or Nobody), say whether they sourced the client and write the reason. The booking&#39;s history and the audit log keep it, and the deal stays in the same week and month.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Sourced means the staff member chose I sourced this client when they entered it, it came with a field staff referral link, or you credited it. Only a sourced booking earns a staff commission. A website request earns none unless you credit someone.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Someone said they sourced a website request? The credit line shows the claim: press <b class="gd-ui">Credit them</b> or <b class="gd-ui">Not theirs</b>, with a reason.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">A price typed by hand shows beside the rate-sheet price, with the reason. A price under the floor or past the discount limit is flagged: press <b class="gd-ui">Mark reviewed</b> once you have looked at it.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A request keeps the lead-time adjustment of the moment it came in (&quot;Short-notice pricing +10%&quot; or &quot;Booked ahead −5%&quot;), through the offer and the payment. To change it, open the booking&#39;s review screen, <b class="gd-ui">More options</b>, <b class="gd-ui">Lead-time pricing (%)</b>: a number (0 for none), or empty for the tier of the request. A price typed by hand replaces it.</div></aside><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>The rental never goes below the car&#39;s minimum daily rate or above its maximum (its price limits, set by the owner or on the car&#39;s Rates tab), whatever the discount, promo code or lead-time pricing: a line &quot;Minimum daily rate for this car&quot; or &quot;Maximum daily rate for this car&quot; brings it back. Only an Admin allows a price outside them: <b class="gd-ui">More options</b>, <b class="gd-ui">Allow a price outside the car&#39;s price limits (Admin only)</b>, with the reason.</div></aside><aside class="gd-box"><span class="gd-lbl">Tip</span><div>The renter has 48 hours to accept (and sign the amendment) or decline, with one reminder. Any extra is charged to their Card on File; a lower price raises a refund for your approval.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-review-requests" data-gd-task><h2 class="gd-h2">Review requests</h2><p class="gd-p">Every renter is asked for a review by email and text, as they chose, only from 9 am to 9 pm Toronto time. Nothing needs setting up.</p><div class="gd-tablewrap" tabindex="0" role="region" aria-label="Table"><table class="gd-table"><thead><tr><th scope="col">Message</th><th scope="col">When</th></tr></thead><tbody><tr><td>Mid-trip check</td><td>Rentals of 2 days or more, 24 hours after the pickup: &quot;How is the car? Reply or call if anything is off.&quot; No review ask.</td></tr><tr><td>Review request</td><td>1 hour after the check-out. It links the review page: the renter taps what they liked, adds a sentence, and gets a short draft to copy and post on Google.</td></tr><tr><td>Reminder</td><td>24 hours after the request.</td></tr><tr><td>Final follow-up</td><td>7 days after the request. Nothing more after it.</td></tr></tbody></table></div><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The booking page has the card Review requests: each message with when it went or when it will go, and why it stopped.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Ask for a review</b> sends the request now (or at 9 am if it is later than 9 pm), on any booking on a trip, returned or closed. Not twice in 24 hours.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">On hold: a return or later charge (late return, kilometres, fuel, cleaning, smoking, damage, tolls and tickets) is not settled or waived, or an incident or dispute is open. The request goes by itself once they are. Press <b class="gd-ui">Send anyway</b> to send it now.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Mark reviewed</b> stops the messages when the renter tells you they already reviewed.</div></li></ol></div><p class="gd-p">The messages also stop by themselves when the renter presses &quot;I already left a review&quot;, leaves a review on the site, unsubscribes, or a Google review is matched to them. <b class="gd-ui">Bookings</b> &gt; <b class="gd-ui">Reviews</b> has the numbers (requests sent, on hold, reviews detected, the average rating), the hold list and the Google reviews to match.</p><aside class="gd-box"><span class="gd-lbl">Tip</span><div>The draft is made only from what the renter picked and wrote, and from the booking (the car, how long, delivery or pickup). Everyone gets the Google link, whatever their stars; a renter who gives 3 stars or fewer also sees &quot;Something wasn&#39;t right? Tell us directly&quot;.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-what-the-owner-sees-and-owner-deductions" data-gd-task><h2 class="gd-h2">What the owner sees, and owner deductions</h2><p class="gd-p">Each booking on an owner&#39;s or partner&#39;s car shows the card What the owner sees at the top of its page.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Hide from the owner</b> keeps the booking&#39;s revenue from the owner until the car is returned, or until the owner statement covering it is approved. The owner sees the booking as Booked with its dates, and the calendar still shows the car busy. Add a reason if you like: it is kept in the history.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Show to the owner</b> shows it now. Approving the statement shows every hidden booking on it by itself.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Not shown to the owner is for a booking with no owner revenue (an insurance placeholder, a shareholder&#39;s or the owner&#39;s own use at no charge): the owner sees only that the car is unavailable for those dates. A booking with revenue cannot be set this way.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Add a rental and Send an offer have What the owner sees. It starts from Settings &gt; Program, Owners and fleet: Owners see a booking&#39;s revenue (right away by default).</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">On the Money tab, Owner deductions on this booking: <b class="gd-ui">Add a booking expense</b> (cleaning, repair, fuel, platform fee or other, the amount, the reason the owner reads, a receipt number) comes off before Owner Revenue.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Set the Revenue Share for this booking</b> applies within the car&#39;s signed terms. Above the terms only an Admin can, with Above the signed terms ticked and the reason. <b class="gd-ui">Back to the car&#39;s terms</b> undoes it.</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">Add a rental has the same under The car&#39;s owner.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>The owner&#39;s statement carries each booking that counts toward the owner&#39;s revenue, at its true amounts, and lists each deduction with its reason, so the payout is always right. A booking billed to the renter always counts. Left out: a booking billed to an insurer and hidden from the owner (while Program settings keep only insurance replacements hidden), an insurer-billed rental that does not block the calendar, and a rental with &quot;Counts toward the owner&#39;s revenue&quot; off. The booking page says when a booking is not part of the owner&#39;s revenue and why. When a booking that was left out starts counting (Blocks the calendar turned on, shown to the owner, or billed to the renter), the owner gets the new booking email once, at that moment. Customer service and sales add deductions only while Program settings let them change fees.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-email-the-renter-or-the-adjuster" data-gd-task><h2 class="gd-h2">Email the renter or the adjuster</h2><p class="gd-p">Press <b class="gd-ui">Email the renter</b> at the top of a booking, or open its <b class="gd-ui">Messages &amp; history</b> section.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Write a <b class="gd-ui">Subject</b> and a <b class="gd-ui">Message</b>, or pick a <b class="gd-ui">Quick reply</b> to start from (Settings &gt; Quick replies keeps them).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Email the renter</b>. It goes from CarmaCars (bookings@carmacars.ca) and replies come back to the bookings inbox. The renter also sees it in their account and can answer there.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">On a booking an insurer pays, choose <b class="gd-ui">From</b>: CarmaCars, or Blind Spot Car Rental (insurance). <b class="gd-ui">Email the adjuster</b> writes to the adjuster&#39;s email on the booking (Insurance claim), always from Blind Spot Car Rental.</div></li></ol></div><p class="gd-p">The <b class="gd-ui">Messages &amp; history</b> section is the booking&#39;s Activity log (release 35): what you and the renter wrote, every email of the booking, the texts, chat, calls, notes, events, payments, documents and visits, newest first, with a chip for each type and a search. The email form is under the log; each email you send shows in the log with your name.</p><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Emails go out through the same daily limit as every email (the line under the form shows today&#39;s use). A message to a renter goes before digests and marketing; past the limit it waits until midnight. To write to a renter from <b class="gd-ui">People</b> &gt; <b class="gd-ui">Renters</b>, open the renter: Email the renter is at the bottom, about their latest booking or the one you pick.</div></aside><h3 class="gd-h3">Record the pickup or the return now (details later)</h3><p class="gd-p">When the car went out or came back but the checklist could not be done (no photos, no time, the renter dropped the keys), the booking&#39;s <b class="gd-ui">Check-in, check-out and signing</b> card has <b class="gd-ui">Record the pickup now (details later)</b> on a confirmed booking and <b class="gd-ui">Record the return now (details later)</b> while the car is on rent. Give the actual time (now, or earlier), the odometer and fuel if you know them, and why. The booking moves on (on rent, or returned), late return charges follow the actual time, and Fleet gets the task <b class="gd-ui">Add the photos and readings for CC-...</b>. A car overdue or due back today also has <b class="gd-ui">Returned</b>: on the To do list (Check-ins and check-outs today), on Bookings &gt; Now and at the top of the booking page, which the late return alert opens. It asks only the return time (now, or earlier) and the km and fuel if you know them, and records the return the same way. Once returned, the statement can be issued and the deposit settled; releasing the deposit before the photos are in needs an Admin and a reason. A pickup without the deposit taken needs an Admin to waive it with a reason, and without the renter&#39;s signature on the check-in report an Admin&#39;s reason too. Later, <b class="gd-ui">Add the check-in (or check-out) photos and readings</b> opens the usual checklist (photos, readings, your signature): the task closes when it is saved.</p><p class="gd-p">The Agreement card says <b class="gd-ui">Waiting for the renter&#39;s details</b> when the renter still has blanks to fill (date of birth, address, mobile, licence, coverage): their account asks for them before signing and paying. No email or text is sent.</p><h3 class="gd-h3">Find a booking</h3><p class="gd-p"><b class="gd-ui">Bookings</b> has one search box: type the booking number (CC-1042, cc1042 or just 1042), the renter&#39;s or a driver&#39;s name, an email, a phone number in any format, a plate (spaces do not matter) or a car code, then press Enter. The status filters still apply to what is found.</p><h3 class="gd-h3">Record a card payment taken outside the site</h3><p class="gd-p">A card taken in the Airwallex dashboard, outside the site, is recorded on the booking&#39;s <b class="gd-ui">Money</b> tab with <b class="gd-ui">Record card payment</b>.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Choose what it paid: <b class="gd-ui">Rental and fees</b>, <b class="gd-ui">Rental</b>, <b class="gd-ui">Fees</b>, <b class="gd-ui">Later charges</b> or <b class="gd-ui">Deposit hold</b>, and where it was taken.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Type the <b class="gd-ui">Last 4 digits</b> and the amount. An Airwallex payment id (int_..., from the payment in the Airwallex dashboard) is optional for a payment: press <b class="gd-ui">Look up</b> and the amount and last 4 digits are checked against Airwallex.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Record it</b>. A payment confirms a booking waiting for payment, as any payment does.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A deposit hold needs its Airwallex payment id, so it can be captured or released from <b class="gd-ui">Settle the deposit</b>. It is recorded as held, with the usual release reminders. A deposit hold lapses after about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise.</div></aside><h3 class="gd-h3">Link a payment taken outside the platform</h3><p class="gd-p">A charge or a card deposit taken in the Airwallex dashboard or through an Airwallex payment link is linked to its booking by an Admin, on the booking&#39;s <b class="gd-ui">Money</b> tab: <b class="gd-ui">Link a payment taken outside the platform</b>, in the rental panel or the deposit panel.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Paste the Airwallex payment id (int_..., from the payment in the Airwallex dashboard). <b class="gd-ui">Look up</b> shows what Airwallex says: the amount, paid or a hold, and the card.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Link as a rental payment</b> or <b class="gd-ui">Link as the deposit</b>.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>It must be in Canadian dollars and not already linked. A rental payment may not be more than is open for the rental and fees. A deposit must be the whole deposit: a hold waiting to be captured is kept as held (settle it as any hold), a charged deposit is kept as captured.</div></aside><h3 class="gd-h3">Credit card coverage: the same card</h3><p class="gd-p">When the renter&#39;s coverage is their credit card, the whole rental (rental and fees) is paid on that same card. The Money tab says which card. Another card on the pay page is refused and refunded at once; a payment by e-Transfer, cash or the like is refused; a card typed by hand needs its last 4 digits and the box <b class="gd-ui">This is the same card</b>. Deposits and later charges can go on any card. If the renter truly has to use another card or method, press <b class="gd-ui">Allow another card</b> and give the reason (an Admin).</p></section><section class="gd-task" id="requests-offers-and-bookings-booked-as-soon-as-the-renter-accepts-release-28" data-gd-task><h2 class="gd-h2">Booked as soon as the renter accepts (release 28)</h2><p class="gd-p">A booking is booked the moment the renter approves the offer. It takes the car on every calendar, the fleet board, the car&#39;s availability and the counts, even before the payment or the pickup is recorded. Payment and the handover show as their own badges: <b class="gd-ui">Booked, payment due</b> and <b class="gd-ui">Pickup not recorded</b>. The first renter to approve gets the car: any other open offer on the same car and dates goes back to Requests with a Re-offer To do.</p><ul class="gd-ul"><li><b class="gd-ui">Booked, payment due</b> To do: a booked rental still unpaid within 48 hours of its pickup. Send the pay link, charge the saved card or record the payment.</li><li>Record the pickup To do: a pickup time that passed with nothing recorded, as before.</li></ul><p class="gd-p">When you send an offer, <b class="gd-ui">The offer as the renter sees it</b> sits right under <b class="gd-ui">Send the offer</b>: check it before you press it.</p></section><section class="gd-task" id="requests-offers-and-bookings-changes-after-signing-an-amended-agreement-no-new-signature" data-gd-task><h2 class="gd-h2">Changes after signing: an amended agreement, no new signature</h2><p class="gd-p">The rental terms (section 15.4) let CarmaCars update a booking after signing: an extension, new dates or times, a price adjustment, a fee, a car swap. The signed agreement keeps applying. Each change makes a new version of the agreement marked <b class="gd-ui">Amended</b> with the date, carrying the renter&#39;s original signature, and the renter is sent it. Nobody is asked to sign again, except an additional driver who never signed (they sign before driving).</p></section><section class="gd-task" id="requests-offers-and-bookings-check-in-and-check-out-on-one-screen" data-gd-task><h2 class="gd-h2">Check-in and check-out on one screen</h2><p class="gd-p">On the booking page, <b class="gd-ui">Check in (pickup)</b> and <b class="gd-ui">Check out (return)</b> are one screen: the time (now unless you change it), the odometer, the fuel, the photos and a note. Pick many photos at once from the camera roll or take them; tag an angle on any photo if you like. The suggested angles (front, each corner and side, rear, odometer, fuel gauge, interior front and rear, trunk, wheels, any damage) are shown as a plain list to guide you: nothing to tick. Nothing is required but the time; the renter&#39;s own photos are added to the same report, each marked with who took it (the renter or staff) and its angle. The one-screen checklist is the button above it.</p></section><section class="gd-task" id="requests-offers-and-bookings-type-into-the-blind-spot-agreement" data-gd-task><h2 class="gd-h2">Type into the Blind Spot agreement</h2><p class="gd-p">On the <b class="gd-ui">Rental agreements</b> card, <b class="gd-ui">Type into the Blind Spot agreement</b> shows each box as the form prints it. Change a value and <b class="gd-ui">Save the corrections</b>: it is drawn in that box, and the insured vehicle, the claim number, the adjuster and missing km or fuel go back onto the booking. <b class="gd-ui">Preview the filled form</b> opens it with your corrections. The charges can be typed too: the amount and the rate a day of winter tires, the underage fee, CDW, VLF, LDW, T&amp;LDW and PAP/PEC. A box you typed shows the <b class="gd-ui">Original</b> the form printed, and <b class="gd-ui">Edit log</b> lists every change with who made it and when. Typed charges do not change the totals: change the booking&#39;s fees to change what is billed.</p></section><section class="gd-task" id="requests-offers-and-bookings-reopen-an-expired-offer-release-28" data-gd-task><h2 class="gd-h2">Reopen an expired offer (release 28)</h2><p class="gd-p">An expired offer reopens in one click: <b class="gd-ui">Reopen offer</b> on the booking or on the <b class="gd-ui">Expired</b> filter of Requests. The renter gets the usual offer email and text; the offer stays open 12 hours, and never past 1 hour before the pickup, unless you type other hours. Once the renter accepts, the car is held 2 hours for the payment; then the hold ends and, while the car is still free, the renter gets a fresh offer and a text to pay. When the pickup time has passed, the dialog asks for the new pickup and return first. A renter can also press <b class="gd-ui">Ask to reopen this offer</b>: you get the To do &quot;Renter wants expired offer reopened&quot; and an alert, as for a new request.</p><p class="gd-p">An offer sent after its pickup time no longer expires by itself: it expires at its own expiry time (the pickup only counts when the offer was sent before it and the pickup is 2 hours past). The offer screens say <b class="gd-ui">Pickup time has passed: update it</b> and do not send until you move the pickup.</p></section><section class="gd-task" id="requests-offers-and-bookings-one-booking-page-six-sections-release-31" data-gd-task><h2 class="gd-h2">One booking page, six sections (release 31)</h2><p class="gd-p">A booking has six sections: <b class="gd-ui">Overview</b> (the next step; the review and offer while it is being arranged), <b class="gd-ui">Money</b>, <b class="gd-ui">Drivers &amp; documents</b> (with the agreement), <b class="gd-ui">Car &amp; handovers</b> (the check-in and check-out, the photo report, signing on this device, what the owner sees), <b class="gd-ui">Messages &amp; history</b> (with the review request) and <b class="gd-ui">Claims &amp; extras</b> (changes, extensions, add-ons). Customer service, Sales, Fleet and Finance see the sections their work needs. An old link to a tab opens the section that holds it now.</p><p class="gd-p">Admin and staff open the same booking page, the same car page and the same listing review: you see every section and button, each staff function sees the parts it works with (Fleet has no Money section; only customer service and you have <b class="gd-ui">Claims &amp; extras</b>; refunds are asked for by you or Finance). A staff link to a booking opens the same page in the staff portal.</p><p class="gd-p">Every list has one search box (it finds names, numbers, plates, phones, emails and VINs) and one row of at most five chips. <b class="gd-ui">Clear</b> removes every filter; the last one you used comes back next time on this device.</p></section><section class="gd-task" id="requests-offers-and-bookings-charge-the-renter-after-the-return" data-gd-task><h2 class="gd-h2">Charge the renter after the return</h2><p class="gd-p">Once the car is back, the Money tab has one action for everything owed after the trip: <b class="gd-ui">Charge the renter</b>.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Charge the renter</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Choose the <b class="gd-ui">Reason</b> from the list and add a note if it helps (Other needs its note). Enter the <b class="gd-ui">Amount</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Read the line under it: it says where the money comes from before anything moves. The deposit hold while it is still valid and covers the amount (the rest of the hold is released at the same time); otherwise the card on file; otherwise a pay link to the renter by text or email.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Press <b class="gd-ui">Charge $...</b>. If the hold expired meanwhile, the card on file is charged instead, with the same amount and reason.</div></li></ol></div><p class="gd-p"><b class="gd-ui">Release</b> stays its own button. The renter&#39;s receipt shows the reason.</p></section><section class="gd-task" id="requests-offers-and-bookings-a-deposit-charged-to-a-debit-or-prepaid-card" data-gd-task><h2 class="gd-h2">A deposit charged to a debit or prepaid card</h2><p class="gd-p">When the deposit is charged instead of held on a debit or prepaid card (Charge the card on file as the deposit), the renter also pays the <b class="gd-ui">Card processing fee for a debit deposit</b> (Program settings, 2.9% and $0.30 by default): a separate, non-refundable amount on the same charge. The Money tab&#39;s history and the receipt show it; the deposit refund returns the deposit only.</p></section><section class="gd-task" id="requests-offers-and-bookings-what-the-renter-sees-still-to-do" data-gd-task><h2 class="gd-h2">What the renter sees still to do</h2><p class="gd-p">While a booking waits to be signed and paid, the Next step quotes the renter&#39;s own Sign and pay card, for example: The renter sees: &quot;Two steps left: sign the rental agreement, then pay $...&quot;. Signed for an older version of the offer counts as not signed: the renter signs the updated agreement on their Sign and pay page.</p></section><section class="gd-task" id="requests-offers-and-bookings-override-a-pickup-or-a-return-that-must-go-ahead-release-33" data-gd-task><h2 class="gd-h2">Override a pickup or a return that must go ahead (release 33)</h2><p class="gd-p">Sometimes the trip has to start (or end) even though a check still stops it. On the booking page, a confirmed booking (or one waiting for payment) and a car on rent show <b class="gd-ui">What stops the pickup now</b> (or the return) with each check in plain words: the deposit not taken, the rental agreement not signed, no renter signature on the check-in report, a licence or identity not verified, the coverage not confirmed, an additional driver who has not accepted, the payment still due, the calendar switch off, the car not marked available, maintenance overdue, the Ontario licence, the fleet insurance policy (when that rule is on in Program settings), the agreement&#39;s claim details, the tracker; at a return, an odometer lower than at pickup.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Override and record the pickup</b> (or the return).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Give the actual time (now, or earlier), the km and fuel if you know them, and why the trip must go ahead. The reason is required.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press the button. The pickup (or the return) is recorded at that time, only the checks listed are passed, for this booking and this once. The booking&#39;s history and the audit log say who, when, why and which checks; every Admin gets the alert Override used. A payment still due is not waived: the booking is confirmed with the balance open, and the deposit is still to collect (it is not waived). The photos and readings come later, as with Record now.</div></li></ol></div><p class="gd-p">When staff (Fleet, customer service, Sales, field staff) need it, they press <b class="gd-ui">Ask an Admin to override the pickup</b> (or the return) on the same card with the time they recorded. You get the alert Override asked for and a line on the To do: press <b class="gd-ui">Approve</b> (one tap) and it is recorded with the time they entered, or <b class="gd-ui">Decline</b> with a note. The request also shows on the booking page, with Approve and Decline.</p></section><section class="gd-task" id="requests-offers-and-bookings-record-a-past-trip-release-33" data-gd-task><h2 class="gd-h2">Record a past trip (release 33)</h2><p class="gd-p">A trip that happened but was never recorded (the pickup and the return both passed): on the booking page press <b class="gd-ui">Record a past trip</b>. Give the actual pickup and return times, the km and fuel at each if you know them, and the reason. Every check that would stop it is overridden as above, in one step: the booking lands in <b class="gd-ui">Returned</b>, the late return charges follow the actual return time, and the deposit can be settled. The car&#39;s status today is left as it is, and the renter is not sent a &quot;your rental started&quot; email for a trip long over. Fleet gets the task to add the photos and readings. Staff ask for it the same way; you approve in one tap.</p></section><section class="gd-task" id="requests-offers-and-bookings-book-it-now-an-offer-that-is-a-booking-at-once-release-33" data-gd-task><h2 class="gd-h2">Book it now: an offer that is a booking at once (release 33)</h2><p class="gd-p">When you send an offer (answering a request, or <b class="gd-ui">Send an offer</b> without one), tick <b class="gd-ui">Book it now (no renter approval)</b> above Send. The offer becomes the approved version at once: the booking waits for payment, the car is held for its dates as for any approved offer, and the renter gets one link to the <b class="gd-ui">Sign and pay</b> page to sign and pay (the &quot;approve your offer&quot; email is not sent). To have them sign and pay with you, open the booking: <b class="gd-ui">Sign now on this device</b>, then take the card on this device. When customer service or Sales tick it, the offer goes out and you get the alert Override asked for and a To do line: <b class="gd-ui">Approve</b> in one tap books it the same way. The booking&#39;s history says who booked it and that the renter did not approve it.</p><p class="gd-p">Already sent the offer? Tell Claude or the assistant: &quot;Book the offer of CC-10482 now, the renter agreed by phone&quot;. Claude&#39;s connector has the tool <b class="gd-ui">Book an offer now</b>, and <b class="gd-ui">Send an offer</b> and <b class="gd-ui">Make an offer</b> take Book it now too; the assistant (Assistant at the top of the menu) takes it in the same sentence as the offer. Each is two steps: you see what will change (nothing is changed yet), then you confirm, and the booking waits for the renter to sign and pay as above. As an Admin it is done at once; when customer service or Sales ask the assistant, it waits for your one-tap Approve.</p></section><section class="gd-task" id="requests-offers-and-bookings-a-request-replaced-by-a-newer-one" data-gd-task><h2 class="gd-h2">A request replaced by a newer one</h2><p class="gd-p">When a request or offer expired and the renter made a newer one for the same car and dates, the old one is hidden from Requests and keeps its number and history. Both booking pages say so under the title: <b class="gd-ui">Replaced by #CC-10483</b> on the old one and <b class="gd-ui">Replaces #CC-10482</b> on the new one, each a link to the other. Customer service, Sales and the other staff pages show the same note.</p></section><section class="gd-task" id="requests-offers-and-bookings-change-protection-release-41" data-gd-task><h2 class="gd-h2">Change protection (release 41)</h2><p class="gd-p">How damage to the car is covered is one control on the booking page: the <b class="gd-ui">Protection</b> card at the top (Overview and the Money tab). An Admin, customer service and fleet use it on any booking; sales on a request or an offer.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Change protection</b>. A small window lists the three options: <b class="gd-ui">Own insurance (OPCF 27)</b>, <b class="gd-ui">Credit card coverage</b> and <b class="gd-ui">Protection Plan</b>, each with the price difference (the plan shows its price a day times the days, plus HST), the deposit (no coverage rule changes it) and what the renter provides.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The rule is the same as on the renter&#39;s page: credit card coverage needs the renter&#39;s card picked from the coverage list, a card that covers this car, and the renter&#39;s confirmation that they pay with it; OPCF 27 needs the renter&#39;s confirmation that they upload their policy; otherwise the Protection Plan. An Admin can tick Admin override: the reason is recorded on the change and in the booking history.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Write the reason (required; the renter reads it) and press <b class="gd-ui">Change protection</b>.</div></li></ol></div><p class="gd-p">What happens: the booking is repriced at once. More to pay is a balance to collect on the Money tab; less, when the plan was paid, is a refund for an Admin to approve. No money moves by itself. An offer is sent again as a new version; a confirmed booking or a rental in progress gets the amended agreement (the renter signs the new version when the rules ask) and one email. Proof tasks follow the new option. Changes are refused after damage is reported on the booking.</p><p class="gd-p">A renter&#39;s request to leave the Protection Plan shows on the same card with their proof (<b class="gd-ui">Open the proof</b>). Customer service or an Admin presses <b class="gd-ui">Approve</b> (the change is made and the coverage confirmed) or <b class="gd-ui">Decline</b> with a note the renter reads. The task &quot;The renter asks to leave the Protection Plan&quot; opens the booking.</p></section><section class="gd-task" id="requests-offers-and-bookings-change-the-car-before-pickup" data-gd-task><h2 class="gd-h2">Change the car before pickup</h2><p class="gd-p">On a request, an offer or a confirmed booking that is not picked up yet, press <b class="gd-ui">Change the car</b> at the top of the booking.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Choose the new car. Only cars free for the whole booking are listed, each with its new total and the difference.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Say why the car changes, then press <b class="gd-ui">Change the car</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The price comes from the new car&#39;s rate sheet (its rates, the km included and the rate per km). The coverage, the drivers and the add-ons stay as they are.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">An offer is sent again with the new car: that offer is the renter&#39;s one email.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">On a confirmed booking, more to pay is left open: the renter sees <b class="gd-ui">Pay the balance</b> on their booking, or you send a pay link or charge the saved card from Money. Less to pay becomes a refund that waits for approval, with a To do for Finance. The renter gets one email, <b class="gd-ui">Booking updated</b>, with the new car and the money.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">The open handover and return jobs move to the new car. The agreement gets a new version for the renter to sign; its link goes by text.</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">The booking&#39;s history and the audit log keep who changed it, from which car, to which car and why.</div></li></ol></div><p class="gd-p">Customer service and Admins change any of them; Sales changes a request or an offer; Fleet changes a confirmed booking. Once the car is out, use <b class="gd-ui">Swap car</b> instead. A booking that changed cars shows <b class="gd-ui">Cars on this booking</b> on Overview: each car with its dates, its days and its share of the rental, and the one deposit for all of them. The rental and each owner&#39;s share are split by those days.</p></section><section class="gd-task" id="requests-offers-and-bookings-the-accident-card-of-a-booking" data-gd-task><h2 class="gd-h2">The accident card of a booking</h2><p class="gd-p">Every booking from confirmation to the return shows its <b class="gd-ui">Accident card</b>: the steps after an accident and the coverage this booking uses.</p><ul class="gd-ul"><li>OPCF 27: the renter&#39;s own insurer and policy number, from the proof they uploaded.</li><li>Credit card coverage: the card and its coverage provider, from their proof.</li><li>Protection Plan: the provider, the policy number and the claims phone from Settings &gt; Program (Tolls and damage), with the renter&#39;s plan reference.</li></ul><p class="gd-p">Press <b class="gd-ui">Print the card</b> for the printable card. The renter has the same card on their booking. It never shows the fleet policy.</p></section><section class="gd-task" id="requests-offers-and-bookings-close-ended-trips" data-gd-task><h2 class="gd-h2">Close ended trips</h2><p class="gd-p">A back-dated close sends the renter no email or text. Fleet gets a To do when a trip is still open 2 hours after its return time, and the morning digest lists how many are open.</p><p class="gd-p"><b class="gd-ui">Bookings</b> shows a banner when trips have ended and are not closed; <b class="gd-ui">Close ended trips</b> lists each one: never picked up in the system, on rent after the return, or returned and never closed. Fleet and Finance have the same page.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Tick one or several, then <b class="gd-ui">Mark them</b>: returned on time, returned late (give the time it came back), or a no-show (an Admin or customer service).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Choose the deposit: <b class="gd-ui">Deduct the balance owed</b>, <b class="gd-ui">Deduct the late fee</b>, or <b class="gd-ui">Release in full</b>. A card hold that has expired is marked settled at once (released by expiry: no money moves).</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">If no deposit was taken, an Admin fills <b class="gd-ui">Admin: deposit not taken, waive it because</b> (the same field is in Record a past trip).</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Nothing is released by itself: the decision waits under <b class="gd-ui">Deposit decisions waiting for an Admin</b>, and an Admin presses <b class="gd-ui">Release</b> (or <b class="gd-ui">Release now (tolls window)</b>).</div></li></ol></div></section><section class="gd-task" id="requests-offers-and-bookings-return-charges-2" data-gd-task><h2 class="gd-h2">Return charges</h2><p class="gd-p">A late return is charged per started extra day at the booking&#39;s full daily cost (the rental per day after discounts, plus per-day and per-trip fees such as the Protection Plan, never delivery), and only the started hours after the whole days get the hourly late fee. On the booking&#39;s <b class="gd-ui">Money</b> tab, each renter line not on a statement yet has <b class="gd-ui">Change amount</b> (lower) and <b class="gd-ui">Waive</b>, with the reason; it is in the booking history and the next assessment keeps it. An expired card hold after the return has <b class="gd-ui">Mark settled (released by expiry)</b>.</p></section><section class="gd-task" id="requests-offers-and-bookings-switching-a-booking-to-the-protection-plan-release-43" data-gd-task><h2 class="gd-h2">Switching a booking to the Protection Plan (release 43)</h2><p class="gd-p"><b class="gd-ui">Change protection</b> &gt; <b class="gd-ui">Protection Plan</b> uses the car&#39;s own plan price, the same amount the window quotes. It is no longer refused when Fees has no flat Protection Plan amount.</p></section><section class="gd-task" id="requests-offers-and-bookings-the-protection-plan-priced-from-rentalcover-release-35" data-gd-task><h2 class="gd-h2">The Protection Plan priced from RentalCover (release 35)</h2><p class="gd-p">The Protection Plan stays our product: renters never see the RentalCover name. Without the RentalCover partner key it is priced from the Protection Plan table, as before. Once the key is set, its price comes from a real RentalCover quote for the renter (their dates, their age at pickup, their name and email) plus our markup (20% unless <b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program</b> changes it). The request form asks for the quote once the renter&#39;s details are in, and an offer as you choose option 3; a quote is reused for 15 minutes. A price you type for the plan wins. If RentalCover does not answer, the table price applies.</p><p class="gd-p">The plan is offered for a car worth up to $90,000. RentalCover pays up to $50,000 an incident. An exotic car needs a Black Book value or your value. The value used: your override under <b class="gd-ui">Value for the Protection Plan</b> on the car&#39;s page when set, else the car&#39;s Canadian Black Book value, else an AI estimate from typical listing prices that the site makes by itself (<b class="gd-ui">Refresh the AI estimate</b> asks again). A car with no value counts as over the limit: the request form, the offer screen and the database then offer only OPCF 27 or credit card coverage.</p></section><section class="gd-task" id="requests-offers-and-bookings-extensions-at-the-all-in-price-a-day-release-35" data-gd-task><h2 class="gd-h2">Extensions at the all-in price a day (release 35)</h2><p class="gd-p">An extension costs what the renter already pays, averaged per day: the booking&#39;s total for the booked period (the rental after discounts, every fee, one-time fees like delivery included, and HST) divided by its days, for each added day. A booking of $729.36 for 7 days costs $104.19 for each added day. Added hours under a day cost the hourly late fee with HST, never more than a day. There is no extension discount.</p><div class="gd-tablewrap" tabindex="0" role="region" aria-label="Table"><table class="gd-table"><thead><tr><th scope="col">Where</th><th scope="col">What happens</th></tr></thead><tbody><tr><td>The renter&#39;s <b class="gd-ui">Extend</b> page</td><td>Each option shows the total and the price a day before paying</td></tr><tr><td><b class="gd-ui">Edit</b> on a confirmed or on-trip booking, made longer</td><td>The booking&#39;s new total is the all-in price of the longer stay; the per-trip fees stay as booked and the rental charge takes the difference</td></tr><tr><td>The next period of a long rental</td><td>Keeps the rate of the booked period (the rental a day, per-trip fees scaled)</td></tr><tr><td>An insurer-billed booking</td><td>Priced as before</td></tr></tbody></table></div><p class="gd-p">The extension is one line on the booking, &quot;Extension: 3 days at $104.19/day (all-in)&quot;, HST included. Its HST is the booking&#39;s own share of HST, so invoices and the books never add HST on top. Type a rental charge in <b class="gd-ui">Edit</b> to set another price. Late returns are unchanged: the daily cost of each extra day and the hourly late fee.</p></section><section class="gd-task" id="requests-offers-and-bookings-a-fixed-amount-per-payment-release-35" data-gd-task><h2 class="gd-h2">A fixed amount per payment (release 35)</h2><p class="gd-p">On a weekly, every 2 weeks or monthly plan, an Admin can set <b class="gd-ui">Fixed amount per payment</b> in <b class="gd-ui">Change the plan</b>. Each payment is that amount and the last one takes the remainder. The total and the payments already made never change. Leave it empty to split the payments by the days again. A payment of $0 is never shown: when the fixed amount covers the total early, the last period joins the payment before it ($1,850 at $925 every 2 weeks is 2 payments).</p></section><section class="gd-task" id="requests-offers-and-bookings-a-payment-plan-s-first-payment-confirms-the-booking-release-" data-gd-task><h2 class="gd-h2">A payment plan&#39;s first payment confirms the booking (release 48)</h2><p class="gd-p">On a weekly, every 2 weeks or monthly plan, the booking is confirmed once the first payment is paid, by a pay link, the saved card or a payment you record. The rest is collected by the plan, as on a confirmed booking.</p></section><section class="gd-task" id="requests-offers-and-bookings-change-the-car-of-a-booking-partly-paid-release-48" data-gd-task><h2 class="gd-h2">Change the car of a booking partly paid (release 48)</h2><p class="gd-p">A booking waiting for payment that already has a payment can be changed with <b class="gd-ui">Edit</b> on its Overview, as a confirmed booking is: another car, the dates, the places. The car changes with the price as it is, new dates are priced at the booking&#39;s own rates, and every payment stays recorded. The new car and dates must be free. Edit the offer is for a booking with nothing paid yet.</p><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Claude&#39;s connector does the same with <span class="gd-url">change_booking</span>, and lets a main driver keep a licence from outside Ontario on one booking with <span class="gd-url">licence_let_go</span> (your <b class="gd-ui">Let it go</b>, with the reason). Both show a preview first.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-the-request-as-sent-and-every-offer-release-35" data-gd-task><h2 class="gd-h2">The request as sent and every offer (release 35)</h2><p class="gd-p">On a request or a booking, <b class="gd-ui">Original request, as the renter sent it</b> shows the car, dates, places, coverage, add-ons, note and the price the renter saw, exactly as sent; staff changes never touch it. <b class="gd-ui">Offer history</b> lists every offer version, newest first: its status, who sent it and when, the car and dates, the message, how the total moved, and the price breakdown.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">To go back to an old version, press <b class="gd-ui">Revert to this offer</b> on it. Its car, dates, price, deposit, discount and fees load into the review as a new offer, highlighted.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Check the price, then send it in step 3. Nothing changes until you send.</div></li></ol></div><p class="gd-p">The <b class="gd-ui">Coverage</b> line at the top says what the renter chose (own insurance OPCF 27, credit card, Protection Plan) and its proof: not sent yet, waiting for review, confirmed, or rejected with the reason.</p></section><section class="gd-task" id="requests-offers-and-bookings-send-an-offer-in-three-steps-release-35" data-gd-task><h2 class="gd-h2">Send an offer in three steps (release 35)</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Car and dates</b>: the renter, the dates, the car and where they pick it up and return it.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Price</b>: filled in from the rate sheet with the checkout&#39;s fees and discounts. Change it only if you agreed another price.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Review and send</b>: what changed, the message and how the link goes.</div></li></ol></div><p class="gd-p">Rarely used options (billing an insurer, how it is paid, the calendar) are under <b class="gd-ui">More options</b>. Send waits while the price is being worked out again after a date change, and one tap sends once.</p></section><section class="gd-task" id="requests-offers-and-bookings-book-instantly-or-request-to-book-release-50" data-gd-task><h2 class="gd-h2">Book instantly or Request to book (release 50)</h2><p class="gd-p">Renters choose on the car page and in the booking form. <b class="gd-ui">Request to book</b> lands in your requests as always. <b class="gd-ui">Book instantly</b> (Rewards Gold renters: a complete profile and a verified ID make a renter Gold at once) books and goes to Sign and pay; when the database cannot book it at once it lands in your requests with the chip <b class="gd-ui">Asked to book instantly</b> and the reason on hover: answer it first, with a pay link or an offer.</p></section><section class="gd-task" id="requests-offers-and-bookings-the-owner-s-own-trip-instant-bookings-and-book-it-now-releas" data-gd-task><h2 class="gd-h2">The owner&#39;s own trip, instant bookings and Book it now (release 35)</h2><ul class="gd-ul"><li><b class="gd-ui">Owner booking ($0)</b>: the owner booked their own car. There is nothing to price or send; get the car ready.</li><li><b class="gd-ui">Instant (repeat renter)</b>: a Gold renter or above (Rewards, release 40) with a verified licence and nothing owing booked an available car at once and went straight to sign and pay. A renter with a complete profile (legal name, date of birth, home address, mobile) and a verified ID is Gold at once, whatever their points. An Admin can take a renter&#39;s instant booking away with <b class="gd-ui">Take instant booking away</b>, on the booking page or on the renter&#39;s page.</li><li><b class="gd-ui">Any car, any time</b> (release 40): a Platinum renter asked for dates the car shows as taken. Fleet gets an urgent task due within 4 hours: confirm it, offer an equivalent car or an upgrade, or decline with a reason. Never cancel or move another renter&#39;s confirmed booking for it. The task closes when the request is answered.</li><li><b class="gd-ui">Book it now</b> pressed by staff waits for an Admin&#39;s one-tap approval.</li></ul></section><section class="gd-task" id="requests-offers-and-bookings-emergency-contact-files-and-rideshare-documents-release-35" data-gd-task><h2 class="gd-h2">Emergency contact, files and rideshare documents (release 35)</h2><p class="gd-p">The booking shows the renter&#39;s <b class="gd-ui">Emergency contact</b> when they gave one: call them when the renter cannot be reached. The <b class="gd-ui">Documents</b> tab of the booking has <b class="gd-ui">Photos and files</b>: what the renter added (insurance slip or policy, receipts, tickets, tolls, damage photos) next to the check-in and check-out photos, labelled by stage. You see who added each file and when, and every view is logged. A receipt with an amount raises an Admin To do, a ticket or toll a Finance To do, anything else a customer service To do; pick <b class="gd-ui">Attach to</b> to tie a file to the toll, claim or cost line it belongs to. You can remove a file. Rideshare and delivery driving are welcome (rental agreement, section 10.3): never tell a renter it is not allowed. When a renter makes <b class="gd-ui">rideshare documents</b> (Uber, Lyft, DoorDash and others), you get an alert and the booking shows the letters they made.</p></section><section class="gd-task" id="requests-offers-and-bookings-offers-coverage-delivery-and-fuel-releases-35-and-36" data-gd-task><h2 class="gd-h2">Offers, coverage, delivery and fuel (releases 35 and 36)</h2><ul class="gd-ul"><li>Sending an offer is three steps: car and dates, price, review and send. Every request shows the renter&#39;s original request as sent and every offer version, with who sent it and when; reverting loads an old version as a new offer to send.</li><li>Instant booking: a verified Gold renter or above books an available car at once, signs and pays; the booking is marked Instant (repeat renter), and an Admin can take instant booking away from a renter.</li><li>Card coverage is checked against the car: the card, the car&#39;s value, its type and the rental length. A card that does not cover it cannot be approved. OPCF 27 needs both the pink slip and the endorsement page.</li><li>Delivery is priced by distance from the company&#39;s address (1571 The Queensway, Unit D, Toronto): a base, the kilometres included and a rate per km, all in Program settings; a car&#39;s own fee stays as an override.</li><li>The fuel line at the return is suggested from the car&#39;s tank, the weekly pump price and a multiplier, plus the refuelling fee, and checked on the deposit review before any charge.</li><li>Owner price limits: the daily minimum and maximum of a car or an owner hold every price, discount and offer; only an Admin can allow one request outside them, with a reason.</li><li>Rideshare and delivery work is allowed with the documents the renter makes on their booking page (rental agreement copy, coverage letter, vehicle letter); staff get an alert when they are made. The secondary contact shows on the booking.</li><li>Mid-trip review ask: halfway through a trip of several days, the renter gets one short message asking how it is going; a problem they report becomes a To do for customer service.</li><li>A car that has only test bookings can be deleted by an Admin; the test bookings go with it. A car with a real booking cannot be deleted.</li></ul></section><section class="gd-task" id="requests-offers-and-bookings-check-in-and-check-out-on-one-screen-release-42" data-gd-task><h2 class="gd-h2">Check-in and check-out on one screen (release 42)</h2><p class="gd-p"><b class="gd-ui">Start the check-in (pickup)</b> and <b class="gd-ui">Start the check-out (return)</b> on the booking, and <b class="gd-ui">Check in</b> or <b class="gd-ui">Check out</b> on the To do list, open the same screen field staff use, made for a phone held in one hand:</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Every part is on one page in the order you do it, with a green tick once it is complete: the ready check, the renter, licence and card (one tap each), the odometer, fuel and keys, the photos, damage, the tracker, then the signatures.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">What is known is filled in: the odometer and fuel from the Tracker when it reported in the last 30 minutes (else from the car&#39;s last report), the keys, and Standard for the cleanliness of a return. Check each against the car and change what differs.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Photos are one tap each: <b class="gd-ui">Take this photo</b> always shows the next angle.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">What is optional is folded away: new damage, a note, belongings, a renter who is not there or will not sign.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">The button at the bottom says what is still needed (for example &quot;Next: Odometer&quot;) and takes you to it. When everything is in, press <b class="gd-ui">Hand over the keys</b> or <b class="gd-ui">Complete the return</b>.</div></li></ol></div><p class="gd-p">Nothing was dropped: the condition report still needs every photo, the readings and the signatures, and the database refuses a handover with anything missing. Leave the page and come back: your answers and photos are still there.</p><p class="gd-p"><b class="gd-ui">Check in with photos already taken (from the gallery)</b> is still under the button, for a car that was photographed earlier.</p></section><section class="gd-task" id="requests-offers-and-bookings-a-late-return-is-a-choice-release-42" data-gd-task><h2 class="gd-h2">A late return is a choice (release 42)</h2><p class="gd-p">A car that comes back after the grace period is never charged by itself. The booking shows <b class="gd-ui">Late return</b> with how late the car was and five choices, each with what it costs:</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Charge as an extension</b>: every started day late at the booking&#39;s daily rate, as an extension would have cost.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Charge extra days</b>: you choose the days, from 1 up to the started days, at the daily rate.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Charge the late return fee</b>: the fee of the rental terms (whole days at the daily rate, the started hours after them at the hourly fee, capped a day).</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Charge a custom amount</b>: type the amount before tax and what it is for. The renter sees the reason.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Waive it</b>: no charge, with the reason.</div></li></ol></div><p class="gd-p">Press <b class="gd-ui">Save the late return charge</b>. The charge goes on the return statement and is taken as every return charge is: from the deposit, then the card on file, then a pay link. The renter gets a message on the booking that says what was chosen, and the booking history keeps who chose and why.</p><p class="gd-p">Until someone chooses, nothing is charged for the late return and Fleet has the To do &quot;Late return: choose the charge&quot;. Field staff can choose on the return screen as they complete the return.</p><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A custom amount above your single limit, and a waiver by anyone other than an Admin, Finance or Fleet, waits for an Admin: they get the To do &quot;Late return: approve the charge&quot; and press <b class="gd-ui">Approve as asked</b>, or choose another way. Only an Admin changes a late return that is already decided, and not once it is on a statement or paid.</div></aside><p class="gd-p">On <b class="gd-ui">Close ended trips</b>, marking a trip returned late and choosing <b class="gd-ui">Deduct the late fee</b> is the same choice of the late return fee, made there. The other deposit choices leave the late return to be chosen on the booking.</p></section><section class="gd-task" id="requests-offers-and-bookings-picked-up-deposit-pending-release-48" data-gd-task><h2 class="gd-h2">Picked up, deposit pending (release 48)</h2><p class="gd-p">Staff who record handovers, and you, can let a car go with the deposit still owed, with the reason (Record the pickup now, the one-screen check-in, the field job, or <b class="gd-ui">Deposit not taken: let the car go owing it</b> before the full check-in). The booking goes on rent and shows <b class="gd-ui">Deposit pending $X</b> beside its status for every role, with who let it go and why. Each morning from the deposit hold hour the saved card is tried for the hold once; if it fails or there is no card, the deposit link goes to the renter. After 48 hours still unpaid you get the To do <b class="gd-ui">Deposit still owed</b> and an urgent alert, both opening the booking&#39;s Money tab. Taken, waived or the car back: it ends by itself. Program settings, <b class="gd-ui">A car out with the deposit owed: try the saved card each morning, then send the deposit link</b>, turns the morning tries off. From Claude&#39;s connector: record_handover with <span class="gd-url">deposit_pending: true</span> and <span class="gd-url">deposit_pending_reason</span>, previewed then confirmed.</p></section><section class="gd-task" id="requests-offers-and-bookings-long-term-rentals-paid-weekly" data-gd-task><h2 class="gd-h2">Long-term rentals paid weekly</h2><p class="gd-p">For a renter who keeps the car week after week and pays each week:</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open the booking (confirmed, or the car already out). On the Overview or Money tab, the <b class="gd-ui">Long-term, paid weekly</b> card: press <b class="gd-ui">Turn on</b>. If the car has another booking or a block after the return, the card names it: move that first.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">From now on the car stays out on the calendar and on the site until the renter gives notice. You never extend the return by hand.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Each week, when the renter pays cash or e-Transfer, use <b class="gd-ui">Record a payment</b> for the rental as usual: the amount is the next week&#39;s price, and the return moves 7 days.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">48 hours before the return (Program settings, <b class="gd-ui">Long-term weekly rentals: hours before the return</b>), if the next week is not paid, the renter gets a pay link by text (else email) and you get a To do. Paying the link moves the return too, and the To do closes by itself.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">When the renter gives notice, press <b class="gd-ui">End rental on</b> and pick the last day. The last week stops on that day and the car shows free after it. Leave the date empty to go back to until notice.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Turn off</b> makes it a normal booking again: the car shows free after the current return.</div></li></ol></div><p class="gd-p">Claude&#39;s connector does the same: <span class="gd-url">change_booking</span> with <span class="gd-url">changes.rolling_weekly</span> true or false, and <span class="gd-url">changes.rolling_end_on</span> for the last day; <span class="gd-url">record_payment</span> records the week.</p></section><section class="gd-task" id="requests-offers-and-bookings-payments-by-e-transfer-or-cash-deposits-and-tips" data-gd-task><h2 class="gd-h2">Payments by e-Transfer or cash, deposits and tips</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Record a payment</b>: a payment of the whole total pays every line of the booking (the rental, short notice, the young driver fee, the Protection Plan), whichever part you record it for. When nothing is open, a booking waiting for payment is confirmed by itself.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">The deposit by e-Transfer or cash is doubled</b>: twice the car&#39;s deposit by default (Program settings). The Security deposit card shows both amounts (&quot;Credit card hold $300.00; e-Transfer or cash $600.00 (2x)&quot;), and the renter sees them on the offer and the pay page before paying.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Collect the deposit</b> &gt; Cash or e-Transfer: leave the amount empty to take what is owed. Less is recorded as a part (the card says <b class="gd-ui">under, still owed $X</b> and <b class="gd-ui">Collect the $X still owed</b> takes the rest); more is held and given back with the deposit (<b class="gd-ui">over, to return $X</b>).</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Change the deposit</b> on Edit booking (an Admin, with the reason), even while the booking waits for payment: the Money tab, the deposit link and Collect $X deposit follow at once.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Voided a deposit by mistake?</b> After the void the deposit is <b class="gd-ui">Not collected</b> again everywhere (the header too): record it again.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Tips</b>: the renter can add one when paying, on the receipt and from the after-trip email. A tip in cash or by e-Transfer: <b class="gd-ui">Tips</b> &gt; <b class="gd-ui">Record a tip</b>. Half goes to the booking&#39;s salesperson and half to the staff member at the handover; with no staff salesperson (a direct booking) CarmaCars keeps that half; one person who did both gets it all. An Admin can give one tip another split (<b class="gd-ui">All to ...</b>, <b class="gd-ui">Back to the usual split</b>). A tip is never part of the rental or the owner&#39;s share.</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">A greyed-out button says under it what to do first.</div></li><li><span class="gd-n" aria-hidden="true">8</span><div class="gd-t"><b class="gd-ui">Documents</b> &gt; <b class="gd-ui">Approve</b> names what it approves (&quot;Approve the proof of coverage&quot;, &quot;Approve all 3: licence front, licence back and selfie&quot;). A booking with one driver reads <b class="gd-ui">No additional drivers</b> in the checklist, and <b class="gd-ui">Licence and selfie verified</b> ticks as soon as Documents shows every image approved.</div></li><li><span class="gd-n" aria-hidden="true">9</span><div class="gd-t">Every tip, who got what and CarmaCars&#39; share: <b class="gd-ui">Money</b> &gt; <b class="gd-ui">Tips</b>.</div></li></ol></div></section><section class="gd-task" id="requests-offers-and-bookings-possible-wrong-person-at-pickup" data-gd-task><h2 class="gd-h2">Possible wrong person at pickup</h2><p class="gd-p">At a pickup, staff (and a renter checking in alone) can take a photo of the licence the person is holding. It is compared with the licence and selfie on file (name, licence number, expiry and face), and the card shown is compared with the card on file by its last four digits and its name. The card is never photographed.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A mismatch raises an urgent To do, <b class="gd-ui">Possible wrong person at pickup</b>, for Fleet and for Admin, with what did not match, and a staff alert. The booking page shows the same mark at the top, with each line of the check.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Open <b class="gd-ui">Review the licence</b> on the booking: the photos taken at the pickup are listed with the licence and selfie on file. Press <b class="gd-ui">View</b> on each to compare them side by side.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Call the staff member at the car if the keys have not been handed over. Finish the To do once you have looked: the mark on the booking goes with it.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">On a rental covered by the renter&#39;s credit card, a card that is not in the renter&#39;s own name is also raised as <b class="gd-ui">Coverage problem at pickup</b>.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>The check is optional and never stops a handover by itself. Every check, matched or not, is kept as evidence and goes into the dispute pack.</div></aside></section><section class="gd-task" id="requests-offers-and-bookings-check-e-transfer-release-49" data-gd-task><h2 class="gd-h2">Check e-Transfer (release 49)</h2><p class="gd-p">Sales cannot record payments. When a renter says they sent an e-Transfer, the rep uses <b class="gd-ui">Renter sent an e-Transfer</b> on the booking&#39;s Money tab with the amount, what it covers and a screenshot. Finance and the Admins get the alert and a To do; on Today, <b class="gd-ui">Confirm received</b> records it (as Record a payment does, method e-Transfer) and confirms a booking waiting for payment, and <b class="gd-ui">Not received</b> sends it back to the rep with the reason. <b class="gd-ui">See the screenshot</b> opens the booking&#39;s Money tab. The connector&#39;s etransfer_check does the same, previewed then confirmed.</p></section><section class="gd-task" id="requests-offers-and-bookings-sample-car-requests-and-renter-notes-release-50" data-gd-task><h2 class="gd-h2">Sample-car requests and renter notes (release 50)</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A request for a sample car (an example car on the site, not a real one) is in <b class="gd-ui">Requests and offers</b> with the other requests, marked <b class="gd-ui">Sample car: not a real car</b>, with up to three real cars free for the dates, the same class first. Press a car or <b class="gd-ui">Send an offer</b> to offer it with the renter&#39;s dates; <b class="gd-ui">Open the enquiry</b> opens the lead, where an outcome takes it off the queue.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Renters add notes to an open request from their account. The latest shows on the request&#39;s row; every note is on the booking under The request as sent, as <b class="gd-ui">Notes added</b>. You get an alert for each one.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Who referred you?</b> on the request form: the renter chooses a salesperson, a field staff member or a referral partner. A salesperson is credited with the sale (sourced, by referral) when nobody is credited yet; field staff and partners get their referral as with their code. The booking&#39;s history says who the renter named.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Give to</b> on an extension and <b class="gd-ui">Reassign</b> list every salesperson, field staff with Sales included.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">An extension or a weekly payment is handled by whoever started it: a salesperson who started it earns on it; one the renter asked for, the weekly job made or you handled goes to Admin with no commission. Use <b class="gd-ui">Give to</b> to give one to a salesperson.</div></li></ol></div></section><section class="gd-task" id="requests-offers-and-bookings-no-card-processor-confirm-pay-later-or-a-car-already-out" data-gd-task><h2 class="gd-h2">No card processor: confirm pay later, or a car already out</h2><p class="gd-p">While card payments are off (Settings: <b class="gd-ui">Card payments</b>), renters pay by Interac e-Transfer, direct deposit or cash; the pay pages, pay links, invoices and the renter portal show the e-Transfer address and the direct deposit details from Settings (<b class="gd-ui">Invoices: how to pay CarmaCars</b>), and no card button.</p><ul class="gd-ul"><li><b class="gd-ui">Confirm, pay later</b> (on a booking waiting for payment, Admins): type why. The booking is confirmed with the rental and the deposit still owed, the reason goes in its history, and Finance gets a To do to collect them. The pickup can then be recorded with the deposit owed.</li><li><b class="gd-ui">Car already out: record the pickup</b> (an offer, a booking waiting for payment or a confirmed one, Admins): give when the car went out (a time in the past), why, and the km and fuel if known. In one step the offer is booked, the booking is confirmed pay later and the pickup is recorded at that time; the booking is on rent and the renter&#39;s incident card works at once.</li><li>Set the coverage as usual on the booking (<b class="gd-ui">Protection</b>): with <b class="gd-ui">Own insurance (OPCF 27)</b> the renter is asked to upload the policy and the OPCF 27.</li><li>A booking that ended without its pickup recorded no longer blocks its car: the conflict list names it as a note, and Fleet&#39;s To do asks to record the handover and the return, or a no-show.</li></ul></section>');
select app.guide_release_section('field', 'my-jobs', 'chapter', 'start-here', 'The portal has four tabs at the bottom of the screen: **Today**, **My shifts**, **My pay** and **Training** (and **Sales** if you asked to do sales too). Today is where the work is. **Create** on the top bar, then **Upload a receipt**, opens the money-spent form with the receipt photo. If you also hold an office function, you have one menu with both sets of pages and these four tabs are in it.

## Your shift and the clock

1. At the top of **Today**: your shift, and **Clock in**. Press it when you start. The phone shares where you are at that moment only.
2. The bar shows how many of the day''s must-dos are done.
3. When you finish, press **Clock out**. Anything still open is listed: give a reason for each, then press **Clock out with these reasons**. Fleet is told, so someone can cover them.

## One list, in order

The list is built for you from the bookings and the cars:

1. **Your work**: every pickup and return of the day (deliveries and collections too) at its time, and onboarding prep Fleet gave you. Each car and time is one card.
2. **When you have time**: cars to clean (not checked clean for a week), cars needing service or not roadworthy, and cars that need listing photos.
3. Switch to **Tomorrow** to see what is planned so far.

## Missing check-in and check-out

On **Today**: past rentals you handled or were given that are missing their photos and readings, closed bookings and pickups recorded with the details later included.

1. Press **Add the photos and readings** on one.
2. Add the odometer, the fuel and the damage photos, then save. Fleet can give you more of them.

## A card

1. The time, what it is (Pickup, Return, Delivery to the renter), the car and its plate, the renter and the booking.
2. The steps of the card, ticked as they are done: the clean check, the add-ons in the car, the pickup photos and handover.
3. One big button: the next thing to do. **Start the pickup** or **Start the return** opens the job screen, where the clean check and the add-ons come first.
4. **More** has the place with **Open in maps**, the call to the renter, and helping the renter.

The card''s **Prepare: put each in the car, then tick** checklist lists every add-on to put in the car with its quantity. The office sees your ticks as you go.

> Watch out: The pickup cannot be finished until every add-on (a child seat, for example) is ticked as in the car. If the trip must go without it, ask an Admin to override on the job.

## Clean checks

Every car is checked clean before each pickup and after each return: choose **Clean** or **Needs cleaning**, take the photo and press **Save the clean check**. On a cleaning card in spare time, press **Check it clean** the same way.

## Cars needing service, and listing photos

1. On a service card, press **Give an update** (taken in, at the shop, waiting for parts, sorted) and **Send the update to Fleet**.
2. On a photo card, press **Take the listing photos**: the photo shoot opens with the angles the listing is missing.

## Onboarding prep

Fleet gives you the prep of a car joining the fleet on a day you hold a shift. Press **Open the prep**, then each item: upload what it needs (the safety certificate with its date) and press **Mark it done**. When every item is done, the owner''s onboarding checklist updates and Fleet is told.

## The Add button

The red **Add** button at the bottom right of Today:

1. **Money spent**: gas, a wash, parts, parking. The amount, the car, the booking, **Whose money?** (**My own money (pay me back)** or **Company card/cash**: you must choose one) and a photo of the receipt, then **Send to Finance**. Finance approves or declines it with the reason, and you are told either way. Your own money is then owed to you: **My shifts**, **Owed to you** shows it until it is paid back with your pay. No receipt yet: you get a To do until you add it.
2. **Service record**: what was done, where, the odometer, the cost and the invoice photo, then **Record the service**. The car''s maintenance resets, the expense is made on the car, and Fleet and Finance are told.
3. **Photos of a car**: a photo and a note, saved on the car.
4. **A problem with a car**: damage, a warning light, a ticket or lost property (see Report, rentals, referrals and profile).

## Help a renter on the spot

From a card''s **More**, or with **Find the booking** on Help a renter (by booking number, name or phone):

1. **Take a payment** or **Take the deposit hold**: **Show a QR for their phone** (they pay on their own phone), **Text the link**, or **Email the link**. Never type a card number.
2. The licence: check it in person on the pickup.
3. The agreement: **They sign on my phone**, with their own finger.

> Good to know: Refunds stay with Finance and Admin.

## Check the renter''s licence

The renter''s licence photos and selfie are checked before the handover. You can check them yourself, for a booking on one of your own jobs today or in the next 7 days. Everything you do is recorded with your name and "field staff".

1. My jobs shows **Licences to check** when the licence front, back or selfie of a renter on one of your jobs waits for a decision. The same check is on the job itself, under **Check the licence**.
2. Press **Review the licence**. The images open with the name, date of birth and licence details on the booking.
3. Look at each image and the licence reader''s lines under each driver (Pass or Flag: valid to the return, class, age, name and date of birth, the Ontario number, front and back): no sign of alteration, and the selfie matches the licence photo. A photo you take that is blurry or cut off says so at once: take it again.
4. One is wrong? Open **Reject this one** under it, type the reason the renter reads and press **Reject**. The renter is told why and sends a new one.
5. Then press **Approve all**: everything still waiting is approved at once.
6. To look again at an image already approved or rejected, press **View** beside it (it opens for one minute and the view is logged). After the 90-day removal it reads **Removed on** and the date.

> Tip: The renter''s proof of coverage stays with the office. Meeting the renter at the handover? You can still check the original licence in person from the ready check (see A handover).

## Documents to sign

Your staff agreement, when CarmaCars sends it.

1. My jobs shows "You have a document to sign". Press **Read and sign**.
2. Check the key values at the top (your role, wage and start date), then press **Read the PDF** and read it.
3. Sign in a few steps: press **Send the code** and type the 6-digit code from your phone or email, tick that you read it, draw your initials beside the key terms (confidentiality, the rules on money, keys and cars, ending the agreement), tick the two consents and draw your signature.
4. Press **Sign**. The signed copy, with its certificate of completion, stays on the same page.

## Move a car

1. Under Moving a car, press **Start a move**. Choose the Car and Why (for example Reposition).
2. Fill in From and the Odometer (km), then press **Start the move now**.
3. When you arrive, press **End the move**, fill in Now at and the odometer, then press **End the move now**.

## Pick up a car from its owner

A job with no booking (a registry run, a tracker install) shows **Pickup from owner and return to owner**. Press **Record an owner handoff**, choose Pickup from owner, add the km, the fuel and the photos of every side, then **Save**. The photos go on the car; the Admin and the owner see them.

## Call and text the renter

**Call** on a card opens the Quo app with the renter''s number, so the call comes from the CarmaCars number; **Text** opens a small window that sends from the CarmaCars number and keeps the text with the booking.

**Cars now** and **Map of your cars** are links at the bottom of Today.

## Start a handover in one tap (release 42)

On a pickup or a return that is not started yet, the job shows **Start the check-in now** (or **Start the check-out now**): one tap acknowledges the job, starts it and opens the one-screen handover. Not with the car yet? Press **Acknowledge** so the office knows you have the job, and start it later.

## Your location on a job

Accept the electronic monitoring policy once (you get a copy by email). While you are on shift or on a job, the CarmaCars app shares where you are so Fleet can dispatch and you can prove a pickup or return. During an active job it stays on; off duty nothing is taken. Turn it off between jobs in **Profile** > **Location on the live map**.

## Check-in visits

Today > **Check-in visits** lists the monthly visits of long rentals. At the car, press **Do the visit**: the five photos (front, rear, left side, right side, odometer), the odometer reading, any new damage (where and what), the tire tread in mm, fluids and warning lights, notes. **Save the visit**: Fleet gets a To do for anything to look after, and damage goes to the Admins with your photos.
', 'Today', 'Your shift, then one list of the day: each car and time is one card. The Add button, and helping a renter on the spot.',
  'The portal has four tabs at the bottom of the screen: **Today**, **My shifts**, **My pay** and **Training** (and **Sales** if you asked to do sales too). Today is where the work is. **Create** on the top bar, then **Upload a receipt**, opens the money-spent form with the receipt photo. If you also hold an office function, you have one menu with both sets of pages and these four tabs are in it.

## Your shift and the clock

1. At the top of **Today**: your shift, and **Clock in**. Press it when you start. The phone shares where you are at that moment only.
2. The bar shows how many of the day''s must-dos are done.
3. When you finish, press **Clock out**. Anything still open is listed: give a reason for each, then press **Clock out with these reasons**. Fleet is told, so someone can cover them.

## One list, in order

The list is built for you from the bookings and the cars:

1. **Your work**: every pickup and return of the day (deliveries and collections too) at its time, and onboarding prep Fleet gave you. Each car and time is one card.
2. **When you have time**: cars to clean (not checked clean for a week), cars needing service or not roadworthy, and cars that need listing photos.
3. Switch to **Tomorrow** to see what is planned so far.

## Missing check-in and check-out

On **Today**: past rentals you handled or were given that are missing their photos and readings, closed bookings and pickups recorded with the details later included.

1. Press **Add the photos and readings** on one.
2. Add the odometer, the fuel and the damage photos, then save. Fleet can give you more of them.

## A card

1. The time, what it is (Pickup, Return, Delivery to the renter), the car and its plate, the renter and the booking.
2. The steps of the card, ticked as they are done: the clean check, the add-ons in the car, the pickup photos and handover.
3. One big button: the next thing to do. **Start the pickup** or **Start the return** opens the job screen, where the clean check and the add-ons come first.
4. **More** has the place with **Open in maps**, the call to the renter, and helping the renter.

The card''s **Prepare: put each in the car, then tick** checklist lists every add-on to put in the car with its quantity. The office sees your ticks as you go.

> Watch out: The pickup cannot be finished until every add-on (a child seat, for example) is ticked as in the car. If the trip must go without it, ask an Admin to override on the job.

## Clean checks

Every car is checked clean before each pickup and after each return: choose **Clean** or **Needs cleaning**, take the photo and press **Save the clean check**. On a cleaning card in spare time, press **Check it clean** the same way.

## Cars needing service, and listing photos

1. On a service card, press **Give an update** (taken in, at the shop, waiting for parts, sorted) and **Send the update to Fleet**.
2. On a photo card, press **Take the listing photos**: the photo shoot opens with the angles the listing is missing.

## Onboarding prep

Fleet gives you the prep of a car joining the fleet on a day you hold a shift. Press **Open the prep**, then each item: upload what it needs (the safety certificate with its date) and press **Mark it done**. When every item is done, the owner''s onboarding checklist updates and Fleet is told.

## The Add button

The red **Add** button at the bottom right of Today:

1. **Money spent**: gas, a wash, parts, parking. The amount, the car, the booking, **Whose money?** (**My own money (pay me back)** or **Company card/cash**: you must choose one) and a photo of the receipt, then **Send to Finance**. Finance approves or declines it with the reason, and you are told either way. Your own money is then owed to you: **My shifts**, **Owed to you** shows it until it is paid back with your pay. No receipt yet: you get a To do until you add it.
2. **Service record**: what was done, where, the odometer, the cost and the invoice photo, then **Record the service**. The car''s maintenance resets, the expense is made on the car, and Fleet and Finance are told.
3. **Photos of a car**: a photo and a note, saved on the car.
4. **A problem with a car**: damage, a warning light, a ticket or lost property (see Report, rentals, referrals and profile).

## Help a renter on the spot

From a card''s **More**, or with **Find the booking** on Help a renter (by booking number, name or phone):

1. **Take a payment** or **Take the deposit hold**: **Show a QR for their phone** (they pay on their own phone), **Text the link**, or **Email the link**. Never type a card number.
2. The licence: check it in person on the pickup.
3. The agreement: **They sign on my phone**, with their own finger.

> Good to know: Refunds stay with Finance and Admin.

## Check the renter''s licence

The renter''s licence photos and selfie are checked before the handover. You can check them yourself, for a booking on one of your own jobs today or in the next 7 days. Everything you do is recorded with your name and "field staff".

1. My jobs shows **Licences to check** when the licence front, back or selfie of a renter on one of your jobs waits for a decision. The same check is on the job itself, under **Check the licence**.
2. Press **Review the licence**. The images open with the name, date of birth and licence details on the booking.
3. The licence already agrees? The panel asks one thing: is this the same person? Compare the person in front of you with the licence photo and the selfie, and press **Yes, same person**. Not sure, or somebody else? Press **Not the same, or not sure**: nothing is approved, the office is told at once and calls you. Keep the keys until then.
4. Anything not clear? Look at each image and the licence reader''s lines under each driver (Pass or Flag: valid to the return, class, age, name and date of birth, the Ontario number, front and back): no sign of alteration, and the selfie matches the licence photo. A photo you take that is blurry or cut off says so at once: take it again.
5. One is wrong? Open **Reject this one** under it, type the reason the renter reads and press **Reject**. The renter is told why and sends a new one.
6. Then press **Approve all**: everything still waiting is approved at once. A licence that may not drive alone (a G1) or that ends before the return is refused here: only an Admin allows it.
7. To look again at an image already approved or rejected, press **View** beside it (it opens for one minute and the view is logged). After the 90-day removal it reads **Removed on** and the date.

> Tip: The renter''s proof of coverage stays with the office. Meeting the renter at the handover? You can still check the original licence in person from the ready check (see A handover).

## Documents to sign

Your staff agreement, when CarmaCars sends it.

1. My jobs shows "You have a document to sign". Press **Read and sign**.
2. Check the key values at the top (your role, wage and start date), then press **Read the PDF** and read it.
3. Sign in a few steps: press **Send the code** and type the 6-digit code from your phone or email, tick that you read it, draw your initials beside the key terms (confidentiality, the rules on money, keys and cars, ending the agreement), tick the two consents and draw your signature.
4. Press **Sign**. The signed copy, with its certificate of completion, stays on the same page.

## Move a car

1. Under Moving a car, press **Start a move**. Choose the Car and Why (for example Reposition).
2. Fill in From and the Odometer (km), then press **Start the move now**.
3. When you arrive, press **End the move**, fill in Now at and the odometer, then press **End the move now**.

## Pick up a car from its owner

A job with no booking (a registry run, a tracker install) shows **Pickup from owner and return to owner**. Press **Record an owner handoff**, choose Pickup from owner, add the km, the fuel and the photos of every side, then **Save**. The photos go on the car; the Admin and the owner see them.

## Call and text the renter

**Call** on a card opens the Quo app with the renter''s number, so the call comes from the CarmaCars number; **Text** opens a small window that sends from the CarmaCars number and keeps the text with the booking.

**Cars now** and **Map of your cars** are links at the bottom of Today.

## Start a handover in one tap (release 42)

On a pickup or a return that is not started yet, the job shows **Start the check-in now** (or **Start the check-out now**): one tap acknowledges the job, starts it and opens the one-screen handover. Not with the car yet? Press **Acknowledge** so the office knows you have the job, and start it later.

## Your location on a job

Accept the electronic monitoring policy once (you get a copy by email). While you are on shift or on a job, the CarmaCars app shares where you are so Fleet can dispatch and you can prove a pickup or return. During an active job it stays on; off duty nothing is taken. Turn it off between jobs in **Profile** > **Location on the live map**.

## Check-in visits

Today > **Check-in visits** lists the monthly visits of long rentals. At the car, press **Do the visit**: the five photos (front, rear, left side, right side, odometer), the odometer reading, any new damage (where and what), the tire tread in mm, fluids and warning lights, notes. **Save the visit**: Fleet gets a To do for anything to look after, and damage goes to the Admins with your photos.
',
  '<p class="gd-p">The portal has four tabs at the bottom of the screen: <b class="gd-ui">Today</b>, <b class="gd-ui">My shifts</b>, <b class="gd-ui">My pay</b> and <b class="gd-ui">Training</b> (and <b class="gd-ui">Sales</b> if you asked to do sales too). Today is where the work is. <b class="gd-ui">Create</b> on the top bar, then <b class="gd-ui">Upload a receipt</b>, opens the money-spent form with the receipt photo. If you also hold an office function, you have one menu with both sets of pages and these four tabs are in it.</p><section class="gd-task" id="my-jobs-your-shift-and-the-clock" data-gd-task><h2 class="gd-h2">Your shift and the clock</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">At the top of <b class="gd-ui">Today</b>: your shift, and <b class="gd-ui">Clock in</b>. Press it when you start. The phone shares where you are at that moment only.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The bar shows how many of the day&#39;s must-dos are done.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">When you finish, press <b class="gd-ui">Clock out</b>. Anything still open is listed: give a reason for each, then press <b class="gd-ui">Clock out with these reasons</b>. Fleet is told, so someone can cover them.</div></li></ol></div></section><section class="gd-task" id="my-jobs-one-list-in-order" data-gd-task><h2 class="gd-h2">One list, in order</h2><p class="gd-p">The list is built for you from the bookings and the cars:</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Your work</b>: every pickup and return of the day (deliveries and collections too) at its time, and onboarding prep Fleet gave you. Each car and time is one card.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">When you have time</b>: cars to clean (not checked clean for a week), cars needing service or not roadworthy, and cars that need listing photos.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Switch to <b class="gd-ui">Tomorrow</b> to see what is planned so far.</div></li></ol></div></section><section class="gd-task" id="my-jobs-missing-check-in-and-check-out" data-gd-task><h2 class="gd-h2">Missing check-in and check-out</h2><p class="gd-p">On <b class="gd-ui">Today</b>: past rentals you handled or were given that are missing their photos and readings, closed bookings and pickups recorded with the details later included.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Add the photos and readings</b> on one.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Add the odometer, the fuel and the damage photos, then save. Fleet can give you more of them.</div></li></ol></div></section><section class="gd-task" id="my-jobs-a-card" data-gd-task><h2 class="gd-h2">A card</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The time, what it is (Pickup, Return, Delivery to the renter), the car and its plate, the renter and the booking.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The steps of the card, ticked as they are done: the clean check, the add-ons in the car, the pickup photos and handover.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">One big button: the next thing to do. <b class="gd-ui">Start the pickup</b> or <b class="gd-ui">Start the return</b> opens the job screen, where the clean check and the add-ons come first.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">More</b> has the place with <b class="gd-ui">Open in maps</b>, the call to the renter, and helping the renter.</div></li></ol></div><p class="gd-p">The card&#39;s <b class="gd-ui">Prepare: put each in the car, then tick</b> checklist lists every add-on to put in the car with its quantity. The office sees your ticks as you go.</p><aside class="gd-box gd-box--warn"><span class="gd-lbl">Watch out</span><div>The pickup cannot be finished until every add-on (a child seat, for example) is ticked as in the car. If the trip must go without it, ask an Admin to override on the job.</div></aside></section><section class="gd-task" id="my-jobs-clean-checks" data-gd-task><h2 class="gd-h2">Clean checks</h2><p class="gd-p">Every car is checked clean before each pickup and after each return: choose <b class="gd-ui">Clean</b> or <b class="gd-ui">Needs cleaning</b>, take the photo and press <b class="gd-ui">Save the clean check</b>. On a cleaning card in spare time, press <b class="gd-ui">Check it clean</b> the same way.</p></section><section class="gd-task" id="my-jobs-cars-needing-service-and-listing-photos" data-gd-task><h2 class="gd-h2">Cars needing service, and listing photos</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On a service card, press <b class="gd-ui">Give an update</b> (taken in, at the shop, waiting for parts, sorted) and <b class="gd-ui">Send the update to Fleet</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">On a photo card, press <b class="gd-ui">Take the listing photos</b>: the photo shoot opens with the angles the listing is missing.</div></li></ol></div></section><section class="gd-task" id="my-jobs-onboarding-prep" data-gd-task><h2 class="gd-h2">Onboarding prep</h2><p class="gd-p">Fleet gives you the prep of a car joining the fleet on a day you hold a shift. Press <b class="gd-ui">Open the prep</b>, then each item: upload what it needs (the safety certificate with its date) and press <b class="gd-ui">Mark it done</b>. When every item is done, the owner&#39;s onboarding checklist updates and Fleet is told.</p></section><section class="gd-task" id="my-jobs-the-add-button" data-gd-task><h2 class="gd-h2">The Add button</h2><p class="gd-p">The red <b class="gd-ui">Add</b> button at the bottom right of Today:</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Money spent</b>: gas, a wash, parts, parking. The amount, the car, the booking, <b class="gd-ui">Whose money?</b> (<b class="gd-ui">My own money (pay me back)</b> or <b class="gd-ui">Company card/cash</b>: you must choose one) and a photo of the receipt, then <b class="gd-ui">Send to Finance</b>. Finance approves or declines it with the reason, and you are told either way. Your own money is then owed to you: <b class="gd-ui">My shifts</b>, <b class="gd-ui">Owed to you</b> shows it until it is paid back with your pay. No receipt yet: you get a To do until you add it.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Service record</b>: what was done, where, the odometer, the cost and the invoice photo, then <b class="gd-ui">Record the service</b>. The car&#39;s maintenance resets, the expense is made on the car, and Fleet and Finance are told.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Photos of a car</b>: a photo and a note, saved on the car.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">A problem with a car</b>: damage, a warning light, a ticket or lost property (see Report, rentals, referrals and profile).</div></li></ol></div></section><section class="gd-task" id="my-jobs-help-a-renter-on-the-spot" data-gd-task><h2 class="gd-h2">Help a renter on the spot</h2><p class="gd-p">From a card&#39;s <b class="gd-ui">More</b>, or with <b class="gd-ui">Find the booking</b> on Help a renter (by booking number, name or phone):</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Take a payment</b> or <b class="gd-ui">Take the deposit hold</b>: <b class="gd-ui">Show a QR for their phone</b> (they pay on their own phone), <b class="gd-ui">Text the link</b>, or <b class="gd-ui">Email the link</b>. Never type a card number.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The licence: check it in person on the pickup.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The agreement: <b class="gd-ui">They sign on my phone</b>, with their own finger.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Refunds stay with Finance and Admin.</div></aside></section><section class="gd-task" id="my-jobs-check-the-renter-s-licence" data-gd-task><h2 class="gd-h2">Check the renter&#39;s licence</h2><p class="gd-p">The renter&#39;s licence photos and selfie are checked before the handover. You can check them yourself, for a booking on one of your own jobs today or in the next 7 days. Everything you do is recorded with your name and &quot;field staff&quot;.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">My jobs shows <b class="gd-ui">Licences to check</b> when the licence front, back or selfie of a renter on one of your jobs waits for a decision. The same check is on the job itself, under <b class="gd-ui">Check the licence</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Review the licence</b>. The images open with the name, date of birth and licence details on the booking.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The licence already agrees? The panel asks one thing: is this the same person? Compare the person in front of you with the licence photo and the selfie, and press <b class="gd-ui">Yes, same person</b>. Not sure, or somebody else? Press <b class="gd-ui">Not the same, or not sure</b>: nothing is approved, the office is told at once and calls you. Keep the keys until then.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Anything not clear? Look at each image and the licence reader&#39;s lines under each driver (Pass or Flag: valid to the return, class, age, name and date of birth, the Ontario number, front and back): no sign of alteration, and the selfie matches the licence photo. A photo you take that is blurry or cut off says so at once: take it again.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">One is wrong? Open <b class="gd-ui">Reject this one</b> under it, type the reason the renter reads and press <b class="gd-ui">Reject</b>. The renter is told why and sends a new one.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">Then press <b class="gd-ui">Approve all</b>: everything still waiting is approved at once. A licence that may not drive alone (a G1) or that ends before the return is refused here: only an Admin allows it.</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">To look again at an image already approved or rejected, press <b class="gd-ui">View</b> beside it (it opens for one minute and the view is logged). After the 90-day removal it reads <b class="gd-ui">Removed on</b> and the date.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>The renter&#39;s proof of coverage stays with the office. Meeting the renter at the handover? You can still check the original licence in person from the ready check (see A handover).</div></aside></section><section class="gd-task" id="my-jobs-documents-to-sign" data-gd-task><h2 class="gd-h2">Documents to sign</h2><p class="gd-p">Your staff agreement, when CarmaCars sends it.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">My jobs shows &quot;You have a document to sign&quot;. Press <b class="gd-ui">Read and sign</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Check the key values at the top (your role, wage and start date), then press <b class="gd-ui">Read the PDF</b> and read it.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Sign in a few steps: press <b class="gd-ui">Send the code</b> and type the 6-digit code from your phone or email, tick that you read it, draw your initials beside the key terms (confidentiality, the rules on money, keys and cars, ending the agreement), tick the two consents and draw your signature.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Press <b class="gd-ui">Sign</b>. The signed copy, with its certificate of completion, stays on the same page.</div></li></ol></div></section><section class="gd-task" id="my-jobs-move-a-car" data-gd-task><h2 class="gd-h2">Move a car</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Under Moving a car, press <b class="gd-ui">Start a move</b>. Choose the Car and Why (for example Reposition).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Fill in From and the Odometer (km), then press <b class="gd-ui">Start the move now</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">When you arrive, press <b class="gd-ui">End the move</b>, fill in Now at and the odometer, then press <b class="gd-ui">End the move now</b>.</div></li></ol></div></section><section class="gd-task" id="my-jobs-pick-up-a-car-from-its-owner" data-gd-task><h2 class="gd-h2">Pick up a car from its owner</h2><p class="gd-p">A job with no booking (a registry run, a tracker install) shows <b class="gd-ui">Pickup from owner and return to owner</b>. Press <b class="gd-ui">Record an owner handoff</b>, choose Pickup from owner, add the km, the fuel and the photos of every side, then <b class="gd-ui">Save</b>. The photos go on the car; the Admin and the owner see them.</p></section><section class="gd-task" id="my-jobs-call-and-text-the-renter" data-gd-task><h2 class="gd-h2">Call and text the renter</h2><p class="gd-p"><b class="gd-ui">Call</b> on a card opens the Quo app with the renter&#39;s number, so the call comes from the CarmaCars number; <b class="gd-ui">Text</b> opens a small window that sends from the CarmaCars number and keeps the text with the booking.</p><p class="gd-p"><b class="gd-ui">Cars now</b> and <b class="gd-ui">Map of your cars</b> are links at the bottom of Today.</p></section><section class="gd-task" id="my-jobs-start-a-handover-in-one-tap-release-42" data-gd-task><h2 class="gd-h2">Start a handover in one tap (release 42)</h2><p class="gd-p">On a pickup or a return that is not started yet, the job shows <b class="gd-ui">Start the check-in now</b> (or <b class="gd-ui">Start the check-out now</b>): one tap acknowledges the job, starts it and opens the one-screen handover. Not with the car yet? Press <b class="gd-ui">Acknowledge</b> so the office knows you have the job, and start it later.</p></section><section class="gd-task" id="my-jobs-your-location-on-a-job" data-gd-task><h2 class="gd-h2">Your location on a job</h2><p class="gd-p">Accept the electronic monitoring policy once (you get a copy by email). While you are on shift or on a job, the CarmaCars app shares where you are so Fleet can dispatch and you can prove a pickup or return. During an active job it stays on; off duty nothing is taken. Turn it off between jobs in <b class="gd-ui">Profile</b> &gt; <b class="gd-ui">Location on the live map</b>.</p></section><section class="gd-task" id="my-jobs-check-in-visits" data-gd-task><h2 class="gd-h2">Check-in visits</h2><p class="gd-p">Today &gt; <b class="gd-ui">Check-in visits</b> lists the monthly visits of long rentals. At the car, press <b class="gd-ui">Do the visit</b>: the five photos (front, rear, left side, right side, odometer), the odometer reading, any new damage (where and what), the tire tread in mm, fluids and warning lights, notes. <b class="gd-ui">Save the visit</b>: Fleet gets a To do for anything to look after, and damage goes to the Admins with your photos.</p></section>');
-- GUIDES 7426 END
