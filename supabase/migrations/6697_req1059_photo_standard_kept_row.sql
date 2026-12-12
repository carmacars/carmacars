-- REQ-1059 (Dec 12 2026, Abbas: "It should be at 0"): the Admin connector's photo_standard answered Bad Gateway. Measured
-- live (vps-ops photo-check): the fleet read took 21.6 s for 164 cars, past the API's 8 s statement timeout, about 130 ms a
-- car; 10 cars 1.6 s, 50 cars 5.8 s. Most of it: each car computed its public listing row live twice (2896's cover, 3700's
-- studio cover), about 85 ms each. Both now read the kept row (app.public_listing_row: app.listing_row_cache, refreshed
-- every ten minutes and when its time passes; it falls back to the live row when the kept one is missing or out of date).
-- Starts from the live definitions (2896 body now app.photo_standard_car_pre3030; 3700 is app.photo_standard_car).
-- Tests: supabase/tests/99_req288_no_blip_rollback.sql. Re-run safe.
set local check_function_bodies = off;

create or replace function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $f$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_new in d) > 0 then return; end if;
  if position(p_old in d) = 0 then raise exception 'REQ-1059: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $f$;

select pg_temp.patch_fn('app.photo_standard_car_pre3030(uuid)'::regprocedure,
  'row_ as (select app.public_listing_row_live(p_vehicle) r)',
  'row_ as (select app.public_listing_row(p_vehicle) r)');
select pg_temp.patch_fn('app.photo_standard_car(uuid)'::regprocedure,
  'rw := app.public_listing_row_live(p_vehicle);',
  'rw := app.public_listing_row(p_vehicle);');

-- ================================================================ partner website cars that match two cars on file
-- REQ-1059: the partner CRM job logged "ambiguous 10" as a server error on every run (REQ-910 kept those runs in the
-- site's errors). A tie (the same model twice on file, no colour in the website's title) is a person's choice, not a
-- failure of the site: it is now one Admin To do per partner that names the cars, updated each run, closed by itself once
-- every website car matches one car on file.
insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, procedure_no, completion_rule, description)
values ('partner_site_ambiguous', 'admin', 'Partner website cars match two cars', 'normal', 'none', null, null, null,
        'Cars on a partner''s website match two cars on file equally, so their photos were not copied. Add the colour to one car''s name on file, or retire the duplicate. It closes by itself once each website car matches one car')
on conflict (task_type) do nothing;

create or replace function public.server_partner_site_ambiguous(p_partner uuid, p_titles jsonb) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_key text := 'partner_site_ambiguous:' || p_partner;
  v_titles text[] := array(select distinct t from jsonb_array_elements_text(coalesce(p_titles, '[]'::jsonb)) t where btrim(t) <> '' order by 1);
  v_detail text;
  v_id uuid;
begin
  if cardinality(v_titles) = 0 then
    update tasks set status = 'done', completed_at = now(), completion_note = 'Closed by itself: each car on the partner''s website matches one car on file'
     where dedupe_key = v_key and status in ('open', 'in_progress', 'waiting');
    return 0;
  end if;
  v_detail := left(format('%s: %s car(s) on the website match two cars on file equally, so their photos were not copied: %s.',
                          coalesce((select business_name from partners where id = p_partner), 'Partner'), cardinality(v_titles), array_to_string(v_titles, '; ')), 1000);
  v_id := app.raise_task(p_type => 'partner_site_ambiguous', p_title => 'Partner website cars match two cars', p_detail => v_detail,
                         p_dedupe => v_key, p_queue => 'admin');
  update tasks set detail = v_detail where id = v_id and detail is distinct from v_detail;
  return cardinality(v_titles);
end $$;
revoke all on function public.server_partner_site_ambiguous(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.server_partner_site_ambiguous(uuid, jsonb) to service_role;
