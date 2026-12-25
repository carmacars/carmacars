-- REQ-934, REQ-1317 (Dec 25): about 90 of 156 live car pages carried the wrong words. A car with no body on file was "a comfortable
-- sedan" (a McLaren 600LT, a Rolls-Royce Cullinan), and others kept sentences any car could have ("Enough room for the family and
-- the groceries" on a two-seater). The body of a model we know is now filled in, and the old texts are written again by
-- web/src/features/seo/car-blurb.ts.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7727: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ---------------------------------------------------------------- 1. the body of a model that comes in one body only
create or replace function app.car_body_known(p_make text, p_model text, p_trim text) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select case
    when mt ~ '\m(convertible|cabriolet|cabrio|roadster|spyder|spider)\M' then 'Convertible'
    when m ~ '^(escalade|navigator|aviator|corsair|nautilus|suburban|tahoe|yukon|expedition|explorer|escape|edge|bronco|equinox|traverse|trax|blazer|acadia|terrain|cr-v|hr-v|pilot|tucson|santa fe|palisade|kona|venue|sportage|sorento|telluride|seltos|rav4|highlander|4runner|corolla cross|tiguan|atlas|taos|model y|model x|cx-|outlander|rvr|eclipse cross|grand cherokee|cherokee|compass|patriot|durango|qx[0-9]|levante|grecale|bentayga|cullinan|rogue|pathfinder|murano|kicks|mdx|rdx|gv[0-9]|xc[0-9]|outback|forester|crosstrek|f-pace|e-pace|dbx|countryman|enclave|encore|cayenne|macan|urus|q[3578]\M|x[1-7]\M|xm\M|gl[abces]\M|g-class|range rover|defender|discovery)' then 'SUV'
    when m ~ '^(f-150|maverick|silverado|sierra|tacoma|tundra|ranger|cybertruck)' or (mk = 'ram' and m ~ '^(1500|2500|3500)') then 'Pickup truck'
    when m ~ '^(sienna|odyssey|carnival|pacifica|grand caravan)' then 'Minivan'
    when mt ~ '\m(gran coupe|4-door coupe|sedan)\M' then 'Sedan'
    when mt ~ '\mcoupe\M' then 'Coupe'
    when m ~ '^(challenger|r8|911|gt3|570s|600lt|720s|750s|artura|huracan|huracon|aventador|revuelto|corvette|wraith|spectre|488|f8|roma|296|812|sf90|mc20|vantage|db11|continental gt|q60|718 cayman|cayman|4 series|m4)\M' then 'Coupe'
    when mk like 'mercedes%' and mt ~ '\mgt ?(s|r|black series)\M' then 'Coupe'
    when m ~ '^(718 boxster|boxster|mx-5|dawn)' then 'Convertible'
    when m ~ '^(elantra|sonata|jetta|passat|malibu|camry|altima|sentra|forte|k5|charger|taurus|cts|ct4|ct5|m3|m5|3 series|5 series|7 series|s-class|cla|ghost|phantom|flying spur|panamera|taycan|ghibli|quattroporte|q50|g70|g80|g90|model 3|model s|accord)\M' then 'Sedan'
  end
  from (select lower(btrim(coalesce(p_make, ''))) mk, lower(btrim(coalesce(p_model, ''))) m, lower(coalesce(p_model, '') || ' ' || coalesce(p_trim, '')) mt) x
$$;

/* The body of every real car that has none, from its model. It runs with the car copy scan, so a new car is right by itself; a
   body someone entered is never touched. */
create or replace function app.listing_body_fill() returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer;
begin
  update vehicle_listings l set body_style = app.car_body_known(v.make, v.model, v.trim)
    from vehicles v
   where v.id = l.vehicle_id and not v.is_sample and nullif(btrim(l.body_style), '') is null and nullif(btrim(v.body_type), '') is null
     and app.car_body_known(v.make, v.model, v.trim) is not null;
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------- 2. the scan: bodies first, then the old texts written again
/* A published text of an older writer that has one of the sentences below goes back to the search job. The new writer marks its
   texts car-copy-v3, so each car is written once. The three hours let the website of this release start first. */
create or replace function app.car_copy_retire_old() returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer;
begin
  update car_copy set status = 'pending', attempts = 0, next_attempt_at = now()
   where status = 'published' and prompt_version is distinct from 'car-copy-v3' and not ('intro' = any (locked))
     and greatest(updated_at, '2026-12-25 12:00+00'::timestamptz) < now() - interval '3 hours'
     and copy ->> 'intro' ~ '(A comfortable .* sedan with room|a big boot|A Audi|A Infiniti|A Acura|the days when the drive is the point|carpools that need\.|Easy to park downtown and quiet on the highway\.|Simple to drive and simple to park\.|A calm, easy|Comfortable on long drives and light in traffic|, with nothing to learn\.|Smooth on the highway and easy in tight spots|Quiet inside, with a soft ride over the potholes|Relaxed to drive, whatever the traffic|The trunk takes a weekend of bags|room behind them for the stroller)';
  get diagnostics n = row_count;
  return n;
end $$;
select pg_temp.patch_fn('app.car_copy_scan()'::regprocedure, $a$perform pg_advisory_xact_lock(hashtext('carmacars:car_copy_scan'));$a$,
  $a$perform pg_advisory_xact_lock(hashtext('carmacars:car_copy_scan'));
  perform app.listing_body_fill();
  perform app.car_copy_retire_old();$a$);

-- the text a car has for the few minutes before the search job writes its own: never a sedan by default
create or replace function app.car_copy_blurb(p_facts jsonb) returns text
language plpgsql immutable set search_path = public, app, pg_temp as $$
declare
  b text := lower(coalesce(p_facts #>> '{car,body_style}', ''));
  mk text := coalesce(p_facts #>> '{car,make}', '');
  n integer := nullif(p_facts #>> '{car,seats}', '')::integer;
  seats text := case when n between 0 and 9 then (array['zero','one','two','three','four','five','six','seven','eight','nine'])[n + 1] else n::text end;
begin
  if b ~ 'convertible|cabriolet|roadster' then return 'Roof down along the lakeshore, roof up for the drive home. Good for a birthday, a date or a cottage weekend.'; end if;
  if coalesce(p_facts #>> '{car,fuel}', '') ~* 'electric' then
    return 'Electric, so no gas stations. Charge it up, return it with the charge you left with, and that is the whole fuel policy.';
  end if;
  if b ~ 'suv|sport utility|crossover' then return 'A high seat and room for ' || coalesce(seats, 'the family') || ', with a wide tailgate for the bags. Good for weekends out of the city.'; end if;
  if b ~ 'pick.?up|truck' then return 'An open box and seats for the crew. For moving day, a hardware run or a load of firewood.'; end if;
  if b ~ 'van|mpv' then return 'Room for ' || coalesce(seats, 'everyone') || ' and their bags. The airport run or the cottage weekend with everybody in one car.'; end if;
  if n <= 2 or b ~ 'coupe' then return 'A low seat and a bit of life in the steering. Good for a birthday, an anniversary or a quiet Sunday.'; end if;
  if b ~ 'hatch|wagon|liftback' then return 'Easy to park downtown, with a wide opening at the back for bags, groceries and a stroller.'; end if;
  if b ~ 'sedan' then return 'A comfortable ' || mk || ' sedan with room for ' || coalesce(seats, 'four adults') || ' and a proper trunk. Easy to park in the city and quiet on the highway.'; end if;
  return 'Room for ' || coalesce(seats, 'everyone') || ' and their bags. Easy to drive in the city and comfortable on the highway.';
end $$;

-- ---------------------------------------------------------------- 3. a model page draws the body our car has
-- (the GLE, the GLB and the RVR were written and drawn as low cars: the catalog has no class for them)
select pg_temp.patch_fn('app.vehicle_model_page_pre2402(text,text)'::regprocedure, 'app.vpage_body_group(coalesce(ly.vclass, m.vclass))',
  'app.vpage_body_group(coalesce(ly.vclass, m.vclass), coalesce((select l.body_style from app.vpage_cars() c join vehicle_listings l on l.vehicle_id = c.vehicle_id where c.make_slug = v_make and c.model_slug = v_model and l.body_style is not null limit 1), app.car_body_known(v_make, replace(v_model, ''-'', '' ''), null), app.car_body_known(v_make, v_model, null)))');

-- ---------------------------------------------------------------- 4. a Santa Fe typed as the model "Santa" with the trim "Fe"
-- (not while a booking of the car is open: its agreement names the car as it is)
update vehicles v set model = 'Santa Fe', trim = nullif(btrim(regexp_replace(v.trim, '^\s*fe\M\s*', '', 'i')), '')
 where v.make = 'Hyundai' and v.model = 'Santa' and v.trim ~* '^\s*fe\M'
   and not exists (select 1 from bookings b where b.vehicle_id = v.id and b.status not in ('closed', 'cancelled', 'no_show', 'expired', 'declined'));

-- ---------------------------------------------------------------- 5. the guide on weekly and monthly rates
-- it named the longest booking (365 days) where it meant the {{monthDays}} days a monthly rate covers
update articles set
  body_md = regexp_replace(regexp_replace(body_md, '(the price of )(\{\{maxDays\}\}|365)( days),( which is)? the longest single booking', '\1{{monthDays}}\3', 'g'),
                           '(for the full )(\{\{maxDays\}\}|365)( days)', '\1{{monthDays}}\3', 'g'),
  faq = regexp_replace(faq::text, '(a monthly booking runs for|a full booking is) (\{\{maxDays\}\}|365) days', 'the monthly rate covers {{monthDays}} days', 'g')::jsonb,
  updated_at = now()
 where slug = 'monthly-vs-weekly-car-rental';

-- ---------------------------------------------------------------- 6. REQ-1107: a debit deposit has no fee now (Program settings at 0)
-- the guides and the landing pages still promised one (7577); the checkout shows any fee an Admin sets
create function pg_temp.no_debit_fee(p text) returns text language sql immutable as $$
  select replace(replace(replace(replace(replace(p, 'with a higher deposit and a fee, both shown before you pay', 'with a higher deposit, shown before you pay'),
    'with a higher deposit and a fee', 'with a higher deposit'), 'the deposit is higher and a fee is added, both shown before you pay', 'the deposit is higher, shown before you pay'),
    ', and a fee is added. You see both before you pay', '. You see it before you pay'), ', and a fee is added', '')
$$;
update seo_pages set copy = pg_temp.no_debit_fee(copy::text)::jsonb where copy::text <> pg_temp.no_debit_fee(copy::text);
update articles set body_md = pg_temp.no_debit_fee(body_md), faq = pg_temp.no_debit_fee(faq::text)::jsonb, updated_at = now()
 where body_md <> pg_temp.no_debit_fee(body_md) or faq::text <> pg_temp.no_debit_fee(faq::text);
update vehicle_listings set faq = pg_temp.no_debit_fee(faq::text)::jsonb where faq is not null and faq::text <> pg_temp.no_debit_fee(faq::text);

revoke all on function app.car_body_known(text, text, text), app.listing_body_fill(), app.car_copy_retire_old() from public, anon, authenticated;
grant execute on function app.car_body_known(text, text, text), app.listing_body_fill(), app.car_copy_retire_old() to service_role;
