-- 7690 (REQ-1385; the owner, Dec 25 2026: "Automate all of these things so I never have to do them again"): the owner sign-up
-- steps that still waited for an Admin settle by themselves, or go to Sales.
--   1. approval        an application on exactly the standard terms is approved by the website (app.owner_apps_settle, with the
--                      owner sweep every 15 minutes). app.owner_app_hold says why one waits for a person instead.
--   2. trackers        while program_settings.trackers_available is off, the approval proposes no tracker fee and no install fee
--                      unless they were agreed with this owner ("we don't have the trackers yet right")
--   3. first invoice   the first and last month of a car the website approved is made when the owner signs, for the amount signed
--                      A car that was withdrawn, declined or left, and one whose first invoice a person decided, gets none by itself
--   4. the listing     a car the website approved is not published by itself before its owner signed
--   5. the To dos      an owner's answer and an account without a car go to Sales; a corrected address or plate raises nothing
-- Applications made before program_settings.owner_auto_approve_from (the day this went live) are not touched.
-- No applied migration is edited: functions are patched from their live text. SCHEMA_MARKER 7690.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7690: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. the terms an approval proposes
create function app.owner_terms_without_trackers(p_terms jsonb) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when coalesce((app.settings()).trackers_available, false) then p_terms
    else p_terms
      || case when p_terms #>> '{sources,tracker_fee_cents}' in ('car', 'owner') then '{}'::jsonb else '{"tracker_fee_cents": 0}'::jsonb end
      || case when p_terms #>> '{sources,install_fee_cents}' in ('car', 'owner') then '{}'::jsonb else '{"install_fee_cents": 0}'::jsonb end end
$$;
comment on function app.owner_terms_without_trackers(jsonb) is
  'REQ-1385: the terms of app.owner_terms_resolve as an approval proposes them: no tracker fee and no install fee while there are no trackers, unless agreed with this owner or for this car.';
select pg_temp.patch_fn('app.application_approve_plan_pre0710(uuid, jsonb)'::regprocedure,
  $o$'terms', app.owner_terms_resolve(v.id),$o$, $n$'terms', app.owner_terms_without_trackers(app.owner_terms_resolve(v.id)),$n$);

-- what the website approves a car on: the price list of the day, never the fees of the owner's other car
create function app.owner_app_terms(p_vehicle uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.owner_terms_without_trackers((t -> 'standard') - 'vehicle_count') from app.owner_terms_resolve(p_vehicle) t
$$;
comment on function app.owner_app_terms(uuid) is
  'REQ-1385: the four fees the website approves a car on: the price list of the day, with no tracker or install fee while there are no trackers.';
-- the website's own approval covers the cars of that application only, and never one that was declined
select pg_temp.patch_fn('app.application_approve_pre0070(uuid, jsonb)'::regprocedure, $o$where v.owner_id = a.owner_id and ob.status = 'intake' order by v.created_at loop$o$,
  $n$where v.owner_id = a.owner_id and ob.status = 'intake'
              and (not coalesce((p ->> 'standard')::boolean, false) or (ob.application_id = a.id and v.status not in ('declined', 'exited', 'total_loss'))) order by v.created_at loop$n$);
-- the terms row of a car the website approved, as it wrote it: the price list, not something agreed with the owner
create function app.owner_terms_from_list(p_row owner_terms) returns boolean
language sql immutable set search_path = public, app, pg_temp as $$ select p_row.list_terms is not null and to_jsonb(p_row) @> p_row.list_terms $$;

-- ================================================================ 2. why an application waits for a person (null: the website approves it)
create function app.owner_app_hold(p_application uuid) returns text
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  a owner_applications;
  o owners;
  st program_settings := app.settings();
  r record;
  t jsonb;
  s jsonb;
  e jsonb;
  p jsonb;
  m jsonb;
  k text;
  n integer := 0;
begin
  select * into a from owner_applications where id = p_application;
  if a.id is null then return 'no application'; end if;
  if a.status <> 'new' then return 'it is ' || replace(a.status, '_', ' '); end if;
  if not coalesce(st.owner_auto_approve, false) then return 'approving by itself is switched off'; end if;
  if a.created_at < st.owner_auto_approve_from then return 'it was sent before the website approved applications'; end if;
  select * into o from owners where id = a.owner_id;
  if coalesce(o.kind, 'program') <> 'program' or o.status not in ('lead', 'active') then return 'the owner is not in the program'; end if;
  if a.entered_by is not null and app.user_is_admin(a.entered_by) then return 'an Admin entered it and left the terms open'; end if;
  if app.fleet_supplier(o.id) or (app.fleet_terms_current(o.id)).id is not null then return 'a fleet supplier: the lease rate is decided by a person'; end if;
  if a.sign_wait_at is not null then return 'approved already, waiting for the signature'; end if;
  if cardinality(app.owner_missing_fields(o.id)) > 0 then return 'details are missing: ' || array_to_string(app.owner_missing_fields(o.id), ', '); end if;
  -- an owner staff entered has no sign-in yet; anyone else must be reachable, not stopped, and not a closed lead
  if a.entered_by is null and app.owner_steps_quiet(o) then return 'nothing automatic is sent to this owner: read their history'; end if;
  if a.entered_by is not null and app.email_suppressed(o.email, false) then return 'the owner asked for no email'; end if;
  if exists (select 1 from owner_recruit_requests q where q.owner_id = o.id and q.status = 'pending') then return 'a salesperson''s commission has to be decided'; end if;
  if exists (select 1 from tasks q where q.task_type = 'owner_application_reply' and q.related_id = a.id and q.status in ('open', 'in_progress', 'waiting')) then
    return 'the owner''s answer has not been read yet';
  end if;
  if exists (select 1 from tasks q where q.task_type = 'owner_application_staff' and q.related_id = a.id and q.status in ('open', 'in_progress', 'waiting')) then
    return 'a person is deciding it';
  end if;
  -- staff's own entry is decided in the step that adds it; once a person was asked, a person approves it (the set-up email goes with that)
  if a.entered_by is not null and exists (select 1 from tasks q where q.task_type = 'owner_application_staff' and q.related_id = a.id) then
    return 'staff entered it and it was left to a person';
  end if;
  for r in select v.id, v.id_pending, v.vin, v.is_shareholder_owned, ob.pending_terms, ob.proposed_management_mode, v.management_mode
             from vehicles v join vehicle_onboardings ob on ob.vehicle_id = v.id
            where v.owner_id = o.id and ob.application_id = a.id and ob.status = 'intake' and v.status not in ('declined', 'exited', 'total_loss') loop
    n := n + 1;
    if coalesce(r.is_shareholder_owned, false) then return 'a shareholder''s car'; end if;
    if r.id_pending or nullif(btrim(coalesce(r.vin, '')), '') is null then return 'the VIN or the plate is missing for ' || app.vehicle_name(r.id); end if;
    if r.pending_terms is not null then return 'other terms were proposed for ' || app.vehicle_name(r.id); end if;
    t := app.owner_terms_resolve(r.id);
    s := t -> 'standard';
    e := app.owner_app_terms(r.id);
    p := a.plan -> r.id::text;
    -- terms written down, now or later: for the owner, for this car, or other fees, one-off fees or first and last month for another car
    if exists (select 1 from owner_terms x where x.owner_id = o.id and (x.effective_to is null or x.effective_to > app.today()) and not app.owner_terms_from_list(x)
                and (x.vehicle_id is null or x.vehicle_id = r.id or x.first_last_cents <> 2 * x.insurance_fee_cents or jsonb_array_length(coalesce(x.one_off_fees, '[]'::jsonb)) > 0
                     or (exists (select 1 from vehicles c where c.id = x.vehicle_id and c.status not in ('declined', 'exited', 'total_loss'))
                         and (x.insurance_fee_cents not in ((e ->> 'insurance_fee_cents')::bigint, (s ->> 'insurance_fee_cents')::bigint)
                           or x.revenue_share_bps not in ((e ->> 'revenue_share_bps')::integer, (s ->> 'revenue_share_bps')::integer)
                           or x.tracker_fee_cents not in ((e ->> 'tracker_fee_cents')::bigint, (s ->> 'tracker_fee_cents')::bigint)
                           or x.install_fee_cents not in ((e ->> 'install_fee_cents')::bigint, (s ->> 'install_fee_cents')::bigint))))) then
      return 'terms were agreed with this owner';
    end if;
    select to_jsonb(x) into m from app.standard_terms(o.id, 'managed') x;
    foreach k in array array['insurance_fee_cents', 'revenue_share_bps', 'tracker_fee_cents', 'install_fee_cents'] loop
      if t ->> k is null or s ->> k is null then return 'the price list has no ' || replace(replace(k, '_cents', ''), '_', ' ') || ' for ' || app.vehicle_name(r.id); end if;
      if (t #>> array['sources', k]) in ('car', 'owner') then
        return format('the terms of %s are not the standard ones', app.vehicle_name(r.id));
      end if;
      -- another car of the owner on other fees (one the website approved was on the price list of its day)
      if exists (select 1 from vehicle_schedules x join vehicles c on c.id = x.vehicle_id
                  where c.owner_id = o.id and c.id <> r.id and x.superseded_by is null and x.management_mode::text = t ->> 'management_mode'
                    and c.status not in ('declined', 'exited', 'total_loss') and not exists (select 1 from owner_terms y where y.vehicle_id = c.id and y.effective_to is null and app.owner_terms_from_list(y) and to_jsonb(x) @> y.list_terms)
                    and (to_jsonb(x) ->> k)::bigint not in ((e ->> k)::bigint, (s ->> k)::bigint)) then
        return 'another car of this owner is on other terms';
      end if;
      -- what staff planned for the car when they entered it: the form is filled in with the price list of a managed car, or with the fees
      -- of the owner's other car (checked above: the price list too, perhaps of an earlier day or for fewer cars)
      if nullif(p #>> array['terms', k], '') is not null
         and (p #>> array['terms', k])::bigint not in ((e ->> k)::bigint, (s ->> k)::bigint, (m ->> k)::bigint, (t ->> k)::bigint) then
        return format('staff proposed other terms for %s', app.vehicle_name(r.id));
      end if;
    end loop;
    if nullif(btrim(coalesce(p #>> '{terms,special_terms}', '')), '') is not null
       or jsonb_array_length(coalesce(nullif(p #> '{terms,one_off_fees}', 'null'::jsonb), '[]'::jsonb)) > 0
       or (nullif(p #>> '{terms,first_last_cents}', '') is not null
           and (p #>> '{terms,first_last_cents}')::bigint not in (2 * (e ->> 'insurance_fee_cents')::bigint, 2 * (m ->> 'insurance_fee_cents')::bigint, 2 * (t ->> 'insurance_fee_cents')::bigint))
       -- only "send" for the standard amount is what the website does by itself; draft, paid, no invoice or another amount or invoice is a decision
       or exists (select 1 from jsonb_array_elements(coalesce(nullif(p -> 'invoices', 'null'::jsonb), '[]'::jsonb) || case when jsonb_typeof(p -> 'first_last') = 'object' then jsonb_build_array((p -> 'first_last') || '{"type": "first_last"}'::jsonb) else '[]'::jsonb end) i
                   where jsonb_typeof(i) = 'object' and (i ->> 'type' is distinct from 'first_last' or i ->> 'action' is distinct from 'send'
                      or (nullif(i ->> 'amount_cents', '') is not null and (i ->> 'amount_cents')::bigint not in (2 * (e ->> 'insurance_fee_cents')::bigint, 2 * (m ->> 'insurance_fee_cents')::bigint, 2 * (t ->> 'insurance_fee_cents')::bigint)))) then
      return format('staff proposed other terms or invoices for %s', app.vehicle_name(r.id));
    end if;
    -- the first and last month unticked on the staff form: nothing is to be invoiced, and that is a decision too
    if jsonb_typeof(p -> 'invoices') = 'array' and t ->> 'management_mode' <> 'turo_only' and jsonb_typeof(p -> 'first_last') is distinct from 'object'
       and not exists (select 1 from jsonb_array_elements(p -> 'invoices') i where i ->> 'type' = 'first_last') then
      return format('staff chose no first and last month invoice for %s', app.vehicle_name(r.id));
    end if;
  end loop;
  if n = 0 then return 'no car waits for its terms'; end if;
  return null;
exception when others then
  return 'it could not be checked: ' || left(sqlerrm, 200);
end $$;
comment on function app.owner_app_hold(uuid) is
  'REQ-1385: why an owner''s application waits for a person, in words staff read; null when the website approves it. Exactly the standard terms, or a person decides.';

-- ================================================================ 3. the approval
create function app.owner_app_settle(p_application uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_admin uuid := app.system_admin();
  v_hold text;
  v_cars jsonb;
  v_out jsonb;
begin
  perform 1 from owner_applications where id = p_application for update;
  v_hold := case when v_admin is null then 'there is no Admin to approve it for' else app.owner_app_hold(p_application) end;
  if v_hold is not null then return jsonb_build_object('approved', false, 'why', v_hold); end if;
  -- no invoice here: the first one follows the signature (section 5)
  select jsonb_agg(jsonb_build_object('vehicle_id', v.id, 'invoices', '[]'::jsonb, 'terms', app.owner_app_terms(v.id)))
    into v_cars from vehicles v join vehicle_onboardings ob on ob.vehicle_id = v.id
   where ob.application_id = p_application and ob.status = 'intake' and v.status not in ('declined', 'exited', 'total_loss');
  update owner_applications set auto_approved_at = now() where id = p_application;   -- first: the listing and the To dos read it
  v_out := app.application_approve(v_admin, jsonb_build_object('id', p_application, 'cars', v_cars, 'standard', true));
  if v_out ->> 'status' is distinct from 'approved' then raise exception 'not approved: %', left(v_out::text, 200); end if;
  update owner_terms x set list_terms = c -> 'terms', note = 'The price list of the day: the website approved ' || (select application_number from owner_applications where id = p_application)
    from jsonb_array_elements(v_cars) c where x.vehicle_id = (c ->> 'vehicle_id')::uuid and x.effective_to is null;
  insert into owner_application_notes (application_id, body, kind, created_by)
  values (p_application, 'Approved by the website: exactly the standard terms. The first and last month invoice is made once the owner signs.', 'note', v_admin);
  update tasks set status = 'done', completed_at = now(), completion_note = 'The website approved the application (REQ-1385)'
   where related_id = p_application and task_type in ('owner_application_staff', 'owner_application_reply') and status in ('open', 'in_progress', 'waiting');
  return jsonb_build_object('approved', true, 'approve', v_out || jsonb_build_object('actor', v_admin));
end $$;
comment on function app.owner_app_settle(uuid) is 'REQ-1385: approves one application on the standard terms, or says why a person decides. The owner gets the emails an Admin''s approval sends.';

create function app.owner_app_to_person(p_application uuid, p_why text, p_answer text default null) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a owner_applications;
  v_answer text := E'\nThe owner answered: ' || left(p_answer, 300);
begin
  select * into a from owner_applications where id = p_application;
  -- the To do is open already: it keeps its text and gets the answer
  update tasks set detail = coalesce(detail, '') || coalesce(v_answer, '')
   where task_type = 'owner_application_staff' and related_id = a.id and status in ('open', 'in_progress', 'waiting');
  if found then return; end if;
  perform app.raise_task(p_type => 'owner_application_staff', p_queue => 'admin', p_title => format('Decide application %s', a.application_number),
      p_detail => format('%s. A person decides because %s. Check the terms and first invoices, then approve, ask or decline.', (select legal_name from owners where id = a.owner_id), p_why) || coalesce(v_answer, ''),
      p_owner => a.owner_id, p_related_table => 'owner_applications', p_related_id => a.id, p_dedupe => 'owner_application_staff:' || a.id);
end $$;

create function app.owner_apps_settle() returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r record;
  n integer := 0;
begin
  for r in select a.id from owner_applications a join owners o on o.id = a.owner_id
            where a.status = 'new' and a.entered_by is null and a.created_at >= (app.settings()).owner_auto_approve_from
              and app.owner_app_hold(a.id) is null
            order by a.created_at loop
    begin
      if (app.owner_app_settle(r.id) ->> 'approved')::boolean then n := n + 1; end if;
    exception when others then   -- one application never stops the next; a person decides this one, and the open To do holds it (asked once)
      perform app.owner_app_to_person(r.id, 'the website could not approve it: ' || left(sqlerrm, 200));
    end;
  end loop;
  -- one that waits for a person while no To do says so (the reason came up after it was sent): asked once for each reason
  for r in select a.id, app.owner_app_hold(a.id) as why from owner_applications a
            where a.status = 'new' and a.sign_wait_at is null and a.created_at >= (app.settings()).owner_auto_approve_from
              and not exists (select 1 from tasks q where q.status in ('open', 'in_progress', 'waiting')
                 and ((q.related_id = a.id and q.task_type in ('owner_application_staff', 'owner_application_reply'))
                   or (q.task_type = 'owner_stage_turn' and q.vehicle_id in (select ob.vehicle_id from vehicle_onboardings ob where ob.application_id = a.id)))) loop
    continue when r.why is null or exists (select 1 from tasks q where position('because ' || r.why in q.detail) > 0
      and ((q.related_id = r.id and q.task_type = 'owner_application_staff')
        or (q.task_type = 'owner_stage_turn' and q.vehicle_id in (select ob.vehicle_id from vehicle_onboardings ob where ob.application_id = r.id))));
    begin
      perform app.owner_app_to_person(r.id, r.why);
    exception when others then
      insert into audit_log (action, entity_table, entity_id, after) values ('owner_app_to_person_failed', 'owner_applications', r.id::text, jsonb_build_object('error', left(sqlerrm, 300)));
    end;
  end loop;
  -- the first invoice of a car whose owner signed on a path that does not ask for it (section 5)
  for r in select ob.vehicle_id as id from vehicle_onboardings ob join owner_applications a on a.id = ob.application_id
            where a.auto_approved_at is not null and ob.first_last_choice is null and app.owner_car_joining(ob.vehicle_id) and app.owner_car_signed(ob.vehicle_id) loop
    begin
      perform app.first_last_todo(r.id);
    exception when others then   -- one car never stops the sweep of the others
      insert into audit_log (action, entity_table, entity_id, after) values ('first_last_after_signing_failed', 'vehicles', r.id::text, jsonb_build_object('error', left(sqlerrm, 300)));
    end;
  end loop;
  return n;
end $$;
select pg_temp.patch_fn('app.owner_stage_sweep()'::regprocedure, $o$begin
  for r in select v.id from vehicles v join vehicle_onboardings ob$o$, $n$begin
  perform app.owner_apps_settle();
  for r in select v.id from vehicles v join vehicle_onboardings ob$n$);

-- the tracker asks nobody to approve what the website approves within 15 minutes, and says why when a person has to
select pg_temp.patch_fn('app.owner_stage_refresh(uuid, boolean)'::regprocedure, $o$  v_sales uuid;
begin$o$, $n$  v_sales uuid;
  v_hold text;
begin$n$);
select pg_temp.patch_fn('app.owner_stage_refresh(uuid, boolean)'::regprocedure, $o$  elsif v_actor in ('admin', 'fleet', 'sales') then
    v_queue := v_actor;$o$, $n$  elsif v_actor in ('admin', 'fleet', 'sales') then
    if v_stage = 'terms' then
      select app.owner_app_hold(a.id) into v_hold from owner_applications a join vehicle_onboardings ob on ob.application_id = a.id where ob.vehicle_id = p_vehicle;
      if found and v_hold is null then return t; end if;
    end if;
    v_queue := v_actor;$n$);
select pg_temp.patch_fn('app.owner_stage_refresh(uuid, boolean)'::regprocedure,
  $o$t #>> '{current,staff_text}', t #>> '{current,expected}'),$o$,
  $n$t #>> '{current,staff_text}', t #>> '{current,expected}') || coalesce(' A person decides because ' || v_hold || '.', ''),$n$);

-- ================================================================ 4. a car staff entered: approved in the same step when nothing differs
select pg_temp.patch_fn('app.staff_add_owner_car_pre0070(uuid, jsonb)'::regprocedure, $o$  else
    perform app.raise_task(p_type => 'owner_application_staff',$o$, $n$  elsif app.owner_app_hold(a.id) is null then
    begin
      v_approve := app.owner_app_settle(a.id) -> 'approve';
    exception when others then   -- the car stays entered; a person approves it
      perform app.owner_app_to_person(a.id, 'the website could not approve it: ' || left(sqlerrm, 200));
    end;
  else
    perform app.raise_task(p_type => 'owner_application_staff',$n$);
select pg_temp.patch_fn('app.staff_add_owner_car_pre0070(uuid, jsonb)'::regprocedure,
  $o$'%s added %s for %s. Check the terms and first invoices, then approve.', v_name, app.vehicle_name(v_vehicle), (select legal_name from owners where id = a.owner_id)),$o$,
  $n$'%s added %s for %s. A person decides because %s. Check the terms and first invoices, then approve.', v_name, app.vehicle_name(v_vehicle), (select legal_name from owners where id = a.owner_id), app.owner_app_hold(a.id)),$n$);

-- ================================================================ 5. the first and last month of a car the website approved: at the signature
create function app.owner_app_auto(p_vehicle uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from vehicle_onboardings ob join owner_applications a on a.id = ob.application_id where ob.vehicle_id = p_vehicle and a.auto_approved_at is not null)
$$;
create function app.owner_car_signed(p_vehicle uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from vehicle_schedules s where s.vehicle_id = p_vehicle and s.superseded_by is null and s.signed_at is not null)
$$;
create function app.owner_car_joining(p_vehicle uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from vehicle_onboardings ob join vehicles v on v.id = ob.vehicle_id
                  where v.id = p_vehicle and ob.status not in ('intake', 'declined', 'withdrawn') and v.status not in ('declined', 'exited', 'total_loss'))
$$;
create function app.first_last_after_signing(p_vehicle uuid) returns boolean
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  s jsonb;
  v_admin uuid := app.system_admin();
  v_cents bigint;
begin
  if v_admin is null or not app.owner_app_auto(p_vehicle) or not app.owner_car_signed(p_vehicle) or not app.owner_car_joining(p_vehicle) then return false; end if;
  s := app.first_last_state(p_vehicle);
  v_cents := (s ->> 'default_cents')::bigint;
  if s ->> 'choice' is not null or not coalesce((s ->> 'needed')::boolean, false) or jsonb_typeof(s -> 'invoice') = 'object' then return false; end if;
  perform app.first_last_choose(v_admin, jsonb_build_object('vehicle_id', p_vehicle,
    'action', case when coalesce(v_cents, 0) <= 0 then 'none' else s ->> 'default_action' end)
    || case when coalesce(v_cents, 0) > 0 then jsonb_build_object('amount_cents', v_cents) else '{}'::jsonb end);
  return true;
exception when others then   -- the signature stands whatever happens to the invoice; first_last_todo then asks a person
  insert into audit_log (action, entity_table, entity_id, after) values ('first_last_after_signing_failed', 'vehicles', p_vehicle::text, jsonb_build_object('error', left(sqlerrm, 300)));
  return false;
end $$;
comment on function app.first_last_after_signing(uuid) is
  'REQ-1385: once the owner signed, makes the first and last month invoice of a car the website approved, for the amount in the signed schedule, the way the owner''s terms collect it.';
select pg_temp.patch_fn('app.first_last_todo(uuid, uuid)'::regprocedure, $o$  if v.id is null or ob.id is null then return; end if;$o$,
  $n$  if v.id is null or ob.id is null then return; end if;
  -- a car the website approved: nothing to decide before the signature, and the signature decides it
  if ob.first_last_choice is null and app.owner_app_auto(v.id) then
    if not app.owner_car_signed(v.id) then return; end if;
    if app.first_last_after_signing(v.id) then return; end if;
  end if;$n$);

-- ================================================================ 6. not on the site before the owner signed
select pg_temp.patch_fn('app.listing_auto_publish(uuid, text)'::regprocedure, $o$  if app.listing_waits_for_decision(p_vehicle) then$o$,
  $n$  if app.owner_app_auto(p_vehicle) and not app.owner_car_signed(p_vehicle) then
    return jsonb_build_object('published', false, 'reason', 'the owner has not signed yet');
  end if;
  if app.listing_waits_for_decision(p_vehicle) then$n$);

-- ================================================================ 7. an owner's correction before signing: in the audit log, no To do
do $$
declare
  d text := pg_get_functiondef('app.owner_review_correct(uuid, jsonb)'::regprocedure);
  a integer := position($x$  perform app.raise_task(p_type => 'owner_corrected_details'$x$ in d);
  b integer := position($x$  insert into audit_log (actor_user_id, action, entity_table, entity_id, after) values (p_by, 'owner_review_correct'$x$ in d);
begin
  if a = 0 or b < a then raise exception '7690: owner_review_correct is not as expected'; end if;
  execute left(d, a - 1) || substr(d, b);
end $$;

-- ================================================================ 8. who gets what is left
-- the answer: Sales reads it when the website can approve after it; otherwise a person decides, with the reason
select pg_temp.patch_fn('app.application_owner_reply(uuid, jsonb)'::regprocedure, $o$  perform app.raise_task(p_type => 'owner_application_reply', p_queue => 'admin',$o$,
  $n$  if app.owner_app_hold(a.id) is not null then
    perform app.owner_app_to_person(a.id, app.owner_app_hold(a.id), a.owner_reply);
    return jsonb_build_object('id', a.id, 'status', a.status);
  end if;
  perform app.raise_task(p_type => 'owner_application_reply', p_queue => 'sales',$n$);
select pg_temp.patch_fn('app.application_owner_reply(uuid, jsonb)'::regprocedure, $o$p_detail => left(a.owner_reply, 400),$o$,
  $n$p_detail => left(a.owner_reply, 400) || E'\nIs that what we asked for? Mark this done and the website approves the application. If not, message the owner.',$n$);
select pg_temp.patch_fn('app.submit_owner_application_pre0290(jsonb, uuid)'::regprocedure,
  $o$p_type => 'owner_signup_no_car', p_queue => 'admin',$o$, $n$p_type => 'owner_signup_no_car', p_queue => 'sales',$n$);
update task_rules set queue = 'sales', admin_only = null where task_type in ('owner_application_reply', 'owner_signup_no_car');
update task_rules set admin_only = 'terms that are not the standard ones' where task_type in ('owner_application_staff', 'owner_stage_turn');
update tasks set queue = 'sales' where queue = 'admin' and status in ('open', 'in_progress', 'waiting') and assigned_to is null
   and task_type = 'owner_signup_no_car';
update tasks set status = 'done', completed_at = now(), completion_note = 'In the audit log; the agreement is made again with the corrected details (REQ-1385)'
 where task_type = 'owner_corrected_details' and status in ('open', 'in_progress', 'waiting');
-- publishing is Fleet's (they may since 0040), and a complete listing publishes itself
update owner_stage_defs set actor = 'fleet' where code = 'listed' and actor = 'admin';

do $$
declare f text;
begin
  foreach f in array array['app.owner_terms_without_trackers(jsonb)', 'app.owner_app_hold(uuid)', 'app.owner_app_settle(uuid)', 'app.owner_apps_settle()',
                           'app.owner_app_to_person(uuid, text, text)', 'app.owner_app_terms(uuid)', 'app.owner_car_joining(uuid)', 'app.owner_terms_from_list(owner_terms)', 'app.owner_app_auto(uuid)', 'app.owner_car_signed(uuid)', 'app.first_last_after_signing(uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
