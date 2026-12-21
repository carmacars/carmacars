-- REQ-828 (Abbas Dec 6: "keep it at 5 billion pages ... merge data ... mega thorough, mega long pages"). After train 4b the vehicle
-- pages measured 6,044,071,999 (117 search terms x 50.79M model-year x place pages x 3 trees). Under 5B needs at most 96 terms; this
-- merges 29 near-duplicate terms into the term with the same intent, leaving 88 (about 4.58B). A merged term is a synonym
-- (place_terms.canonical_slug): its addresses answer 301 with the surviving term's page, the survivor lists it as "Also searched as",
-- and here its note and FAQ answers are folded into the survivor so the surviving pages get longer, not thinner. The merged rows keep
-- their data (an Admin can undo a merge by emptying Synonym of). SCHEMA_MARKER 6250.
create temp table _merge (dropped text primary key, keep text not null) on commit drop;
insert into _merge values
  -- renting (14)
  ('minivan-rental', 'van-rental'), ('convertible-rental', 'luxury-car-rental'), ('weekend-car-rental', 'car-rental'),
  ('one-way-car-rental', 'car-rental'), ('car-rental-with-insurance-included', 'car-rental'),
  ('car-rental-after-licence-reinstatement', 'high-risk-driver-car-rental'), ('dui-car-rental', 'high-risk-driver-car-rental'),
  ('no-credit-check-car-rental', 'debit-card-car-rental'), ('prom-car-rental', 'wedding-car-rental'),
  ('photoshoot-car-rental', 'wedding-car-rental'), ('moving-day-car-rental', 'truck-rental'), ('ski-trip-car-rental', 'road-trip-car-rental'),
  ('black-car-service', 'chauffeur-service'), ('black-suv-service', 'chauffeur-service'),
  -- buying help (3)
  ('new-cars', 'cars-for-sale'), ('trucks-for-sale', 'cars-for-sale'), ('suvs-for-sale', 'cars-for-sale'),
  -- detailing (3)
  ('steam-cleaning', 'interior-detailing'), ('engine-bay-cleaning', 'car-detailing'), ('leather-conditioning', 'upholstery-cleaning'),
  -- body shop (9)
  ('paint-touch-up', 'car-painting'), ('hail-damage-repair', 'dent-repair'), ('tire-repair', 'tire-shop'), ('tire-change', 'tire-shop'),
  ('winter-tires', 'tire-shop'), ('battery-boost', 'car-battery-replacement'), ('safety-certificate', 'car-inspection'),
  ('emissions-test', 'car-inspection'), ('exhaust-repair', 'engine-repair');

-- the survivor must be a live term of the same vertical (a merge never crosses verticals, and never points at a merged term)
do $$
declare bad text;
begin
  select string_agg(m.dropped, ', ') into bad from _merge m
    left join place_terms d on d.slug = m.dropped left join place_terms k on k.slug = m.keep
   where d.slug is null or k.slug is null or d.vertical <> k.vertical or k.canonical_slug is not null or m.keep in (select dropped from _merge);
  if bad is not null then raise exception 'merge list does not match place_terms: %', bad; end if;
end $$;

-- fold: the survivor gets the merged term's note (while it fits the 600 characters) and the FAQ answers it does not have yet
do $$
declare r record; q jsonb;
begin
  for r in select m.keep, d.slug, d.intent_note, d.faq from _merge m join place_terms d on d.slug = m.dropped order by m.keep, d.slug loop
    update place_terms k set intent_note = k.intent_note || ' ' || r.intent_note
     where k.slug = r.keep and r.intent_note <> '' and position(r.intent_note in k.intent_note) = 0
       and char_length(k.intent_note) + char_length(r.intent_note) + 1 <= 600;
    for q in select e from jsonb_array_elements(r.faq) e loop
      update place_terms k set faq = k.faq || jsonb_build_array(q)
       where k.slug = r.keep and not exists (select 1 from jsonb_array_elements(k.faq) x where x ->> 'question' = q ->> 'question');
    end loop;
  end loop;
end $$;

-- the merge itself: the triggers re-point any synonym of a merged term to the survivor
update place_terms d set canonical_slug = m.keep from _merge m where d.slug = m.dropped;

-- the notices Admin shows for the page counts follow the new term count by themselves (app.vpage_tier_counts counts the live terms)
