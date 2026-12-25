-- 7741: REQ-1377 follow-up to 7729, a model cut in two is put together: "Hyundai" "Santa" with the trim "Fe" is a Santa Fe.
-- The partner import took the first word of a name as the model and the rest as the trim, so the staff filters listed "Santa".
-- app.car_model_whole: the model is not one we know and, with the first words of the trim, it is a model of that make. The vehicles
-- trigger uses it on every save. A model we know stays as it is ("Bronco" with the trim "Sport"). Mercedes-Benz and BMW are read by
-- their codes (0520) and are not touched.
-- The cars on file are corrected as in 7729: not one with a paid or running booking (its next save does it), nobody is contacted,
-- the public address and the website's name for the car are unchanged. Same rule: carModelWhole in web/src/features/vin/car-identity.ts.
-- SCHEMA_MARKER 7741.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '7741: % is not the version this patch was written for', p_sig; end if;
  execute replace(d, p_old, p_new);
end $$;

create function app.car_model_whole(p_make text, p_model text, p_trim text, out o_model text, out o_trim text)
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  mk text := app.car_make(p_make);
  mo text := btrim(regexp_replace(coalesce(p_model, ''), '\s+', ' ', 'g'));
  w text[] := regexp_split_to_array(btrim(regexp_replace(coalesce(p_trim, ''), '\s+', ' ', 'g')), ' ');
  head text;
begin
  o_model := p_model;
  o_trim := p_trim;
  if mo = '' or w[1] = '' or not exists (select 1 from car_model_families m where m.make = mk)
     or app.car_identity(mk, mo, null) ->> 'known' = 'true' then return; end if;
  for k in reverse array_length(w, 1) .. 1 loop
    head := mo || ' ' || array_to_string(w[1:k], ' ');
    if exists (select 1 from car_model_families m where m.make = mk
                 and (app.car_key(m.family) = app.car_key(head) or exists (select 1 from unnest(m.aliases) a where app.car_key(a) = app.car_key(head)))) then
      -- as we write it: "F" "150" is F-150
      o_model := coalesce((select min(m.family) from car_model_families m where m.make = mk and app.car_key(m.family) = app.car_key(head)), head);
      o_trim := nullif(array_to_string(w[k + 1:], ' '), '');
      return;
    end if;
  end loop;
end $$;
comment on function app.car_model_whole(text, text, text) is 'REQ-1377 (7741): the model and trim of a car whose model was cut in two ("Santa" with the trim "Fe" is Santa Fe); any other car as it is. The same rule as carModelWhole in web/src/features/vin/car-identity.ts.';
revoke all on function app.car_model_whole(text, text, text) from public, anon, authenticated;
grant execute on function app.car_model_whole(text, text, text) to service_role;

select pg_temp.patch_fn('app.vehicle_model_family()'::regprocedure,
$o$    f := app.car_identity(new.make, new.model, new.trim);
$o$,
$n$    select x.o_model, x.o_trim into new.model, new.trim from app.car_model_whole(new.make, new.model, new.trim) x;   -- REQ-1377: "Santa" "Fe"
    f := app.car_identity(new.make, new.model, new.trim);
$n$);

do $$
declare r record; v_ids uuid[] := '{}';
begin
  for r in
    select v.id, v.make, v.model, v.trim
      from vehicles v cross join lateral app.car_model_whole(v.make, v.model, v.trim) x
     where x.o_model is distinct from v.model
       and not exists (select 1 from bookings b where b.vehicle_id = v.id and b.status in ('pending_payment', 'confirmed', 'on_rent', 'returned'))
     order by v.id
  loop
    update vehicles set model = model where id = r.id;   -- the trigger writes the model, the trim and the family
    insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
    select null, 'car_model_corrected', 'vehicles', r.id::text, jsonb_build_object('make', r.make, 'model', r.model, 'trim', r.trim),
           jsonb_build_object('make', v.make, 'model', v.model, 'trim', v.trim, 'family', v.model_family, 'note', 'The model was cut in two (7741)')
      from vehicles v where v.id = r.id;
    v_ids := v_ids || r.id;
  end loop;
  if v_ids <> '{}' then perform app.listing_cache_refresh(v_ids); end if;
end $$;
