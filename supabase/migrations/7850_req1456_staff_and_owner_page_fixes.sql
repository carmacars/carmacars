-- 7850 (REQ-1456, Dec 26 2026: what the walk through every role still showed on the staff and owner pages).
--   1. An owner may add a detail their agreements still miss (licence number, date of birth, corporation, signing officer), only while
--      nothing is on file. A detail on file still changes only through CarmaCars. The registry forms are made again with it.
--   2. An owner's agreements step waits on the owner only for what the owner can do (sign, add their own detail, add the plate): a
--      government form that misses a value only CarmaCars has is with CarmaCars, and the step and its To do name that value.
--   3. Photo review: a photo stored without its angle and sorted later counts for its angle.
--   4. The words of a clock-in without a location, and of a photo that is not a licence.
--   5. An owner, investor, partner or staff signing opened again within its two hours brings back the name and the drawings, for the
--      signed-in signer only.
-- No message is sent and no money moves.
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text, p_n integer default 1) returns void language plpgsql as $$
declare
  d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> p_n then raise exception '7850: "%" is not % time(s) in %', p_old, p_n, p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

-- ---------------------------------------------------------------- 1. the owner adds a missing detail
-- what may be saved from the owner's own profile: an identity detail only while it is missing (the labels of app.owner_missing_fields)
create function app.owner_profile_allowed(p_owner uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  v_missing text[] := app.owner_missing_fields(p_owner);
  v_out jsonb := coalesce(p, '{}'::jsonb) - 'legal_name' - 'first_name' - 'middle_name' - 'last_name' - 'owner_type' - 'user_id' - 'referred_by' - 'licence_province';
  v_dob date;
  r record;
begin
  for r in select * from (values ('licence_number', 'Driver''s licence number'), ('date_of_birth', 'Date of birth'), ('corporation_name', 'Corporation name'),
                                 ('corporation_number', 'Corporation number'), ('signing_officer_name', 'Signing officer name'),
                                 ('signing_officer_title', 'Signing officer title')) x(key, label) loop
    -- a value of spaces or tabs only is no value: kept, it would count as on file and close the box
    if not r.label = any (v_missing) or coalesce(v_out ->> r.key, '') !~ '[[:alnum:]]' then v_out := v_out - r.key;
    elsif length(btrim(v_out ->> r.key)) > 200 then raise exception '% is too long', r.label using errcode = '22023';
    end if;
  end loop;
  if v_out ? 'licence_number' and upper(btrim(v_out ->> 'licence_number')) !~ '^[A-Z0-9][A-Z0-9 -]{4,24}$' then
    raise exception 'Enter the driver''s licence number as it is on the card' using errcode = '22023';
  end if;
  if v_out ? 'date_of_birth' then
    begin
      v_dob := (v_out ->> 'date_of_birth')::date;
    exception when others then raise exception 'Enter the date of birth as a date' using errcode = '22023';
    end;
    if v_dob > app.today() - interval '18 years' or v_dob < app.today() - interval '110 years' then
      raise exception 'Check the date of birth: an owner is 18 or older' using errcode = '22023';
    end if;
  end if;
  -- the save writes a province beside either of the two: the one on file stays
  if v_out ? 'licence_number' or v_out ? 'date_of_birth' then
    v_out := v_out || jsonb_strip_nulls(jsonb_build_object('licence_province', (select d.licence_province from owner_private_details d where d.owner_id = p_owner)));
  end if;
  return v_out;
end $$;
revoke all on function app.owner_profile_allowed(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.owner_profile_allowed(uuid, jsonb) to service_role;

select pg_temp.patch_fn('app.owner_save_profile(uuid, jsonb)', $o$  p := coalesce(p, '{}'::jsonb) - 'legal_name' - 'first_name' - 'middle_name' - 'last_name' - 'corporation_name' - 'corporation_number'
       - 'owner_type' - 'user_id' - 'referred_by' - 'licence_number' - 'date_of_birth';$o$,
  $n$  -- two saves at once: the second waits, and then finds the detail on file
  perform 1 from owners where id = v_owner for update;
  p := app.owner_profile_allowed(v_owner, p);$n$);
-- the licence and the date of birth are in their own table: the forms are made again here (a change of the owner's row does it by itself)
select pg_temp.patch_fn('app.owner_save_profile(uuid, jsonb)', $o$  perform app.save_application_owner(v_owner, p, p_by);$o$,
  $n$  perform app.save_application_owner(v_owner, p, p_by);
  if p ? 'licence_number' or p ? 'date_of_birth' then
    perform set_config('app.registry_forms_done', '', true);
    perform app.registry_forms_after(v.id) from vehicles v where v.owner_id = v_owner;
  end if;$n$);

-- ---------------------------------------------------------------- 2. who the government forms wait on
-- read only while the checklist says the forms are open: who acts, what is asked of them, and the owner's page for it
create function app.gov_forms_wait(p_vehicle uuid) returns jsonb
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select case
    when exists (select 1 from app.gov_forms_sign_rows(p_vehicle) r where r.state in ('unsigned', 'changed') and r.signable)
      then jsonb_build_object('who', 'owner', 'label', 'Sign the government forms (Form A and the transfer forms)', 'href', '/owner/sign/forms/' || v.id)
    when g.n > 0 and cardinality(m.missing) > 0
      then jsonb_build_object('who', 'owner', 'label', 'Add your missing details: ' || array_to_string(m.missing, ', '), 'button', 'Add your missing details', 'href', '/owner/account?tab=profile')
    -- the owner adds the plate on the car's page (5212)
    when g.plate and app.plate_missing(v.plate)
      then jsonb_build_object('who', 'owner', 'label', 'Add the plate: the government forms need it', 'button', 'Add the plate', 'href', '/owner/vehicles/' || v.id || '#plate')
    when g.n > 0 then jsonb_build_object('who', 'carmacars', 'label', 'CarmaCars completes the government forms' || coalesce(': ' || g.labels, ''))
    else jsonb_build_object('who', 'carmacars', 'label', 'CarmaCars makes the government forms') end
    from vehicles v, lateral (select app.owner_missing_fields(v.owner_id) as missing offset 0) m,
         lateral (select count(*) as n, coalesce(bool_or(x = 'Plate'), false) as plate, string_agg(distinct x, ', ') filter (where x not like 'PDF field%') as labels
                    from government_form_fills f left join lateral unnest(f.missing) x on true
                   where f.vehicle_id = v.id and f.superseded_at is null and f.status = 'draft') g
   where v.id = p_vehicle
$$;
revoke all on function app.gov_forms_wait(uuid) from public, anon, authenticated;
grant execute on function app.gov_forms_wait(uuid) to service_role;

select pg_temp.patch_fn('app.onboarding_checklist(uuid)', $o$    return next;
  end loop;$o$, $n$    -- 7850: a value only CarmaCars has is not the owner's to complete
    if code = 'government_forms' and status = 'open' and waits_on = 'owner' and app.gov_forms_wait(p_vehicle) ->> 'who' = 'carmacars' then
      waits_on := 'carmacars';
    end if;
    return next;
  end loop;$n$);

select pg_temp.patch_fn('app.owner_stage_track(uuid)', $o$  v_owner_wait boolean;
$o$, $n$  v_owner_wait boolean;
  v_gov jsonb;  -- app.gov_forms_wait, while the forms are open
$n$);
select pg_temp.patch_fn('app.owner_stage_track(uuid)', $o$then v_items := v_items || jsonb_build_object('label', 'Sign the government forms (Form A and the transfer forms)', 'done', false, 'who', 'owner'); end if;$o$,
  $n$then
        v_gov := app.gov_forms_wait(v.id);
        v_items := v_items || jsonb_build_object('label', v_gov ->> 'label', 'done', false, 'who', v_gov ->> 'who');
      end if;$n$);
-- nothing is left but the forms, and they are ours to complete: the step, its To do and its reason say that, and nobody nudges the owner
select pg_temp.patch_fn('app.owner_stage_track(uuid)', $o$v_actor := 'admin'; v_block := v_block || 'CarmaCars still has to make or send the agreements'::text; end if;$o$,
  $n$
        v_actor := 'admin';
        if v_gov ->> 'who' = 'carmacars' and jsonb_array_length(v_items) = 1 then
          v_block := v_block || (v_gov ->> 'label');
          d.staff_action := v_gov ->> 'label'; d.owner_action := v_gov ->> 'label';
        else
          v_block := v_block || 'CarmaCars still has to make or send the agreements'::text;
        end if;
      end if;$n$);
select pg_temp.patch_fn('app.owner_stage_track(uuid)', $o$      v_action := jsonb_build_object('owner', jsonb_build_object('label', d.owner_action,
                    'href', case when jsonb_array_length(v_sign) = 0 and coalesce(v_ck ->> 'government_forms', '') = 'open' then '/owner/sign/forms/' || v.id$o$,
  $n$      v_action := jsonb_build_object('owner', jsonb_build_object('label', case when jsonb_array_length(v_sign) = 0 and v_gov ->> 'who' = 'owner' then coalesce(v_gov ->> 'button', d.owner_action) else d.owner_action end,
                    'href', case when jsonb_array_length(v_sign) = 0 and v_gov ->> 'who' = 'owner' then v_gov ->> 'href'$n$);
select pg_temp.patch_fn('app.owner_stage_track(uuid)', $o$                         else '/owner/sign' end),
                  'staff', jsonb_build_object('label', d.staff_action, 'op', 'nudge'),$o$,
  $n$                         else '/owner/sign' end),
                  'staff', case when v_owner_wait then jsonb_build_object('label', d.staff_action, 'op', 'nudge') end,$n$);

-- ---------------------------------------------------------------- 3. a photo sorted to its angle later
create function app.photo_shot(p_shot text, p_angle text) returns text
language sql immutable set search_path to 'public', 'app', 'pg_temp' as $$
  select case when p_shot = 'other' and p_angle is not null then app.angle_shot(p_angle) else p_shot end
$$;
revoke all on function app.photo_shot(text, text) from public, anon, authenticated;
grant execute on function app.photo_shot(text, text) to service_role;
select pg_temp.patch_fn('app.photo_review(uuid)', $o$'shot', ph.shot, 'bucket'$o$, $n$'shot', app.photo_shot(ph.shot, ph.angle), 'bucket'$n$);
select pg_temp.patch_fn('app.photo_review(uuid)', $o$and ph.shot = s.shot)$o$, $n$and app.photo_shot(ph.shot, ph.angle) = s.shot)$n$);

-- ---------------------------------------------------------------- 4. words
select pg_temp.patch_fn('app.fp_loc(jsonb)', 'Your location is needed. Allow it in the browser, or write why you cannot',
  'Your location is needed. Turn it on for CarmaCars in your phone or browser settings, or write why you cannot');
select pg_temp.patch_fn('app.licence_checks(uuid, uuid)',
  $o$replace(coalesce(case v_bad when 'front' then fr.quality else bk.quality end, ''), '_', ' ')$o$,
  $n$replace(replace(coalesce(case v_bad when 'front' then fr.quality else bk.quality end, ''), 'not_licence', 'not a licence'), '_', ' ')$n$);

-- ---------------------------------------------------------------- 5. a document signing opened again
-- only the signed-in signer's own session (context documents: the server checks the account); a co-signer's emailed link stays out
select pg_temp.patch_fn('public.server_esign_kept(uuid)', $o$s.context in ('rental_agreement', 'amendment', 'agreement_version')$o$,
  $n$s.context in ('rental_agreement', 'amendment', 'agreement_version', 'documents')$n$);

-- ---------------------------------------------------------------- 6. tickets and tolls are "fine" only once somebody looked
-- "no notice yet" is not a check (the owner, Dec 26: no deposit goes back before tickets and tolls are checked). Before that Fleet
-- still signs them one at a time; Finance opens the accounts itself, as before
select pg_temp.patch_fn('app.drr_fine_items(uuid, uuid, text)', $o$           when 'tickets' then p_side = 'fleet'
           when 'tolls' then p_side = 'fleet'$o$,
  $n$           when 'tickets' then p_side = 'fleet' and app.tickets_clear(p_booking)
           when 'tolls' then p_side = 'fleet'
             and (select (b.checked_in_at at time zone 'America/Toronto')::date <= app.tolls_checked_until() from bookings b where b.id = p_booking)$n$);
