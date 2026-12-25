-- 7729: REQ-1377, a car whose model was saved as its make ("Elantra" "N") gets its real make, now and on every save.
-- The website already showed such a car right (REQ-1317, web/src/features/vin/car-identity.ts), but the record stayed wrong,
-- so the staff car filters listed "Elantra" as a make (REQ-1356).
-- 1. app.car_make_model: the make is not one we know and it reads, alone or with the model, as a model of exactly one make.
--    app.car_identity and the vehicles trigger use it, so every way a car is added or edited is covered: partner CRM, partner
--    website, partner portal, sheets, Admin and the owner's application.
-- 2. Data health lists a car whose make is still not a make we know, beside the unknown model families.
-- 3. The cars on file are corrected. A car with a paid or running booking is left for its next save, because a changed car makes a
--    new version of that rental's agreement. An open offer has no agreement. Nobody is contacted; the public address is unchanged.
-- Same rule in the web: carMakeModel in web/src/features/vin/car-identity.ts. SCHEMA_MARKER 7729.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '7729: % is not the version this patch was written for', p_sig; end if;
  execute replace(d, p_old, p_new);
end $$;

-- real makes the list did not have yet, so that only a wrong make is flagged
insert into car_make_names (key, make)
select app.car_key(m), m from unnest(array['Lucid', 'Lotus', 'Bugatti', 'Koenigsegg', 'Pagani', 'Karma', 'Fisker', 'VinFast', 'BYD', 'smart', 'Scion', 'Saturn', 'Pontiac',
  'Hummer', 'Mercury', 'Oldsmobile', 'Saab', 'Suzuki', 'Isuzu']) m
on conflict (key) do nothing;

-- ================================================================ 1. the rule
create function app.car_make_known(p_make text) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from car_make_names n where n.make = app.car_make(p_make))
$$;

create function app.car_make_model(p_make text, p_model text, out o_make text, out o_model text)
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  mo text := btrim(regexp_replace(coalesce(p_model, ''), '\s+', ' ', 'g'));
  v_full text; w text[]; head text; n integer; hit text;
begin
  o_make := app.car_make(p_make);
  o_model := p_model;
  if app.car_key(o_make) = '' or mo = '' or app.car_make_known(o_make) then return; end if;
  -- "Elantra" "N" is Elantra N; "Elantra" "Elantra N" is not said twice
  v_full := case when starts_with(app.car_key(mo), app.car_key(o_make)) then mo else o_make || ' ' || mo end;
  w := regexp_split_to_array(v_full, ' ');
  for k in reverse array_length(w, 1) .. 1 loop
    head := app.car_key(array_to_string(w[1:k], ' '));
    -- the family must take in the whole "make"; three characters or fewer are too short to be sure
    exit when length(head) < greatest(length(app.car_key(o_make)), 4);
    select count(distinct m.make), min(m.make) into n, hit from car_model_families m
     where app.car_key(m.family) = head or exists (select 1 from unnest(m.aliases) a where app.car_key(a) = head);
    if n = 1 then o_make := hit; o_model := v_full; end if;
    exit when n > 0;
  end loop;
end $$;
comment on function app.car_make_model(text, text) is 'REQ-1377 (7729): the make and the model of a car whose model was typed as the make ("Elantra" "N" is Hyundai, Elantra N); any other car as it is. The same rule as carMakeModel in web/src/features/vin/car-identity.ts.';
revoke all on function app.car_make_known(text), app.car_make_model(text, text) from public, anon, authenticated;
grant execute on function app.car_make_known(text), app.car_make_model(text, text) to service_role;

select pg_temp.patch_fn('app.car_identity(text, text, text)'::regprocedure,
$o$  if mo = '' then return jsonb_build_object('make', mk, 'model', p_model, 'trim', p_trim, 'known', null); end if;
$o$,
$n$  if mo = '' then return jsonb_build_object('make', mk, 'model', p_model, 'trim', p_trim, 'known', null); end if;
  select x.o_make, btrim(regexp_replace(x.o_model, '\s+', ' ', 'g')) into mk, mo from app.car_make_model(p_make, p_model) x;   -- REQ-1377
$n$);
select pg_temp.patch_fn('app.vehicle_model_family()'::regprocedure,
$o$    f := app.car_identity(new.make, new.model, new.trim);
$o$,
$n$    select x.o_make, x.o_model into new.make, new.model from app.car_make_model(new.make, new.model) x;   -- REQ-1377: a model typed as the make
    f := app.car_identity(new.make, new.model, new.trim);
$n$);

-- ================================================================ 2. Data health
-- (the check 0520 added; six later releases wrapped it, and it now has the name data_health_pre1202)
select pg_temp.patch_fn('app.data_health_pre1202(timestamptz)'::regprocedure,
$o$format('%s %s%s: "%s" is not a %s model family we know', v.make, v.model, coalesce(' ' || v.trim, ''), v.model, v.make)$o$,
$n$case when app.car_make_known(v.make) then format('%s %s%s: "%s" is not a %s model family we know', v.make, v.model, coalesce(' ' || v.trim, ''), v.model, v.make)
                                             else format('%s %s: "%s" is not a make we know', v.make, v.model, v.make) end$n$);
select pg_temp.patch_fn('app.data_health_pre1202(timestamptz)'::regprocedure,
$o$     and (app.car_model_family(v.make, v.model, v.trim) ->> 'known') = 'false';$o$,
$n$     and ((app.car_model_family(v.make, v.model, v.trim) ->> 'known') = 'false' or (coalesce(btrim(v.make), '') <> '' and not app.car_make_known(v.make)));$n$);
select pg_temp.patch_fn('app.data_health_pre1202(timestamptz)'::regprocedure,
  'Mercedes-Benz or BMW cars whose model is not a family we know: the /cars filters list them apart',
  'Cars whose make is not a make we know, or Mercedes-Benz and BMW cars whose model is not a family we know: the car filters list them apart');

-- ================================================================ 3. the cars on file
do $$
declare r record; v_ids uuid[] := '{}';
begin
  for r in
    select v.id, v.make, v.model, v.trim, v.is_sample
      from vehicles v cross join lateral app.car_make_model(v.make, v.model) x
     where (x.o_make is distinct from v.make or (v.make = 'Lamborghini' and v.model ~* '^huracon\M'))
       and not exists (select 1 from bookings b where b.vehicle_id = v.id and b.status in ('pending_payment', 'confirmed', 'on_rent', 'returned'))
     order by v.id
  loop
    -- the trigger writes the make; "Huracon" is the one misspelt model on file (the website already reads it as Huracan)
    update vehicles set make = make, model = regexp_replace(model, '^huracon\M', 'Huracan', 'i') where id = r.id;
    insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
    select null, 'car_make_corrected', 'vehicles', r.id::text, jsonb_build_object('make', r.make, 'model', r.model, 'trim', r.trim),
           jsonb_build_object('make', v.make, 'model', v.model, 'trim', v.trim, 'family', v.model_family, 'note', 'The model was saved as the make, or misspelt (7729)')
      from vehicles v where v.id = r.id;
    -- the public text is made again only for a car on the site whose text does not name the right car yet: text a person wrote with
    -- the right name stays, and a listing not on the site is never published (or its owner told) by this
    if not coalesce(r.is_sample, false) and exists (select 1 from vehicle_listings l join vehicles v on v.id = l.vehicle_id
         where l.vehicle_id = r.id and l.status = 'published'
           and position(lower(v.make || ' ' || v.model) in lower(concat_ws(' ', l.headline, l.description))) = 0) then
      perform app.listing_template_copy(r.id);
      perform app.car_copy_queue(r.id);
    end if;
    v_ids := v_ids || r.id;
  end loop;
  if v_ids <> '{}' then perform app.listing_cache_refresh(v_ids); end if;
end $$;
