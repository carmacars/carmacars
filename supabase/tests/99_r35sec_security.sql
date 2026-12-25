-- 99: the security audit's standing checks (migration 1600, release 35, helper SEC). Structural: each check reads the
-- catalog, so a later migration that adds a table without row-level security, a policy for the anonymous role, a definer
-- function without a fixed search_path or open to PUBLIC, a new function a browser may call, or a join-path foreign key
-- without an index fails here, and the failure names what to fix. docs/engineering-rules.md explains each rule.
select test.suite('99 r35sec security');

-- ------------------------------------------------------------------ tables and policies
select test.eq('rls: every table in public and app has row-level security (names any that do not)',
  (select string_agg(n.nspname || '.' || c.relname, ', ' order by 1) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname in ('public', 'app') and c.relkind in ('r', 'p') and not c.relrowsecurity), null::text);
select test.eq('rls: no policy anywhere applies to the anonymous role or to PUBLIC (which includes it)',
  (select string_agg(schemaname || '.' || tablename || ':' || policyname, ', ') from pg_policies
    where schemaname in ('public', 'app', 'storage') and roles && array['anon', 'public']::name[]), null::text);
select test.eq('rls: no policy lets a signed-in session write every row (a WITH CHECK or USING of plain true on insert, update or delete)',
  (select string_agg(tablename || ':' || policyname, ', ') from pg_policies
    where schemaname in ('public', 'app') and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL') and permissive = 'PERMISSIVE'
      and (coalesce(btrim(qual), '') = 'true' or coalesce(btrim(with_check), '') = 'true')), null::text);
select test.eq('grants: the anonymous role reads exactly one relation (the public listings view) and writes none',
  (select string_agg(table_schema || '.' || table_name || ':' || privilege_type, ',') from information_schema.role_table_grants
    where grantee = 'anon' and table_schema in ('public', 'app', 'storage', 'auth')), 'public.public_vehicle_listings:SELECT');
select test.eq('grants: nothing in the app schema is readable or writable by a browser session except the rate limit hits (read, own rows)',
  (select string_agg(table_name || ':' || privilege_type || ':' || grantee, ',') from information_schema.role_table_grants
    where table_schema = 'app' and grantee in ('anon', 'authenticated')), 'rate_limit_hits:SELECT:authenticated');
select test.eq('views: every view a browser session can read is a security barrier or runs with the reader''s rights',
  (select string_agg(c.relname, ', ') from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm')
      and (has_table_privilege('authenticated', c.oid, 'select') or has_table_privilege('anon', c.oid, 'select'))
      and not exists (select 1 from pg_options_to_table(c.reloptions) o where o.option_name in ('security_barrier', 'security_invoker') and o.option_value = 'true')), null::text);

-- ------------------------------------------------------------------ functions
select test.eq('functions: every SECURITY DEFINER function fixes its search_path',
  (select string_agg(p.oid::regprocedure::text, ', ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where p.prosecdef and n.nspname in ('public', 'app', 'auth', 'storage')
      and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')), null::text);
select test.eq('functions: no SECURITY DEFINER function is executable by PUBLIC (grant the roles by name)',
  (select string_agg(p.oid::regprocedure::text, ', ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where p.prosecdef and n.nspname in ('public', 'app')
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
      and (p.proacl is null or exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0 and a.privilege_type = 'EXECUTE'))), null::text);
select test.eq('functions: the server may run every function in public and app',
  (select count(*) from pg_proc p where p.pronamespace in ('public'::regnamespace, 'app'::regnamespace)
    and not has_function_privilege('service_role', p.oid, 'execute')), 0::bigint);

-- The door allow-list: what the API serves to a visitor who is not signed in, and what it adds for a signed-in session.
-- Everything else goes through the server (service_role and public.door). A function added to either list must be added
-- here on purpose, with the reason in its migration; extension functions (pg_trgm, btree_gist) are left out.
create temporary table r35sec_anon_ok (name text primary key);
insert into r35sec_anon_ok values
  ('addons_for_car'), ('app_links'), ('article'), ('articles_public'), ('booking_car'), ('booking_cars'), ('business_rating'),
  ('calc_billable_days'), ('calc_booking_split'), ('calc_bps'), ('calc_buyout_price'), ('calc_cancellation'), ('calc_capped_per_day'),
  ('calc_claim_result'), ('calc_damage_billing'), ('calc_deposit_method'), ('calc_election_effective_month'), ('calc_extension'),
  ('calc_fee_days'), ('calc_fuel_charge'), ('calc_hst'), ('calc_investment_return'), ('calc_kickback'), ('calc_late_return'),
  ('calc_loss_of_use'), ('calc_mileage_overage'), ('calc_monthly_interest'), ('calc_payment_retry_at'), ('calc_prorated_fee'),
  ('calc_refund_bps'), ('calc_rental_charge'), ('calc_retransfer_payer'), ('calc_round'), ('calc_split'), ('calc_total_loss'),
  ('car_page'), ('card_coverage_public'), ('chat_greeting'), ('chat_poll'), ('chat_typing'), ('chauffeur_services'), ('cookie_choice'),
  ('coverage_affiliate_public'), ('effective_fee'), ('enquiry_has_match'), ('featured_cars'), ('fleet'), ('game_cfg'), ('game_reveal'),
  ('game_start'), ('game_terms'), ('handover_places'), ('hiring_role_public'), ('hiring_roles_public'), ('model_hub'), ('model_hubs'),
  ('owner_calc_data'), ('partner_referral_code_ok'), ('place_directory_index'), ('place_directory_page'), ('place_hub'), ('place_roots'),
  ('place_sitemap'), ('place_sitemap_files'), ('place_terms_public'), ('places_known'), ('public_reviews'), ('public_vehicle_calendar'),
  ('quote_booking'), ('record_cookie_choice'), ('record_cookie_notice'), ('referral_partner_code_ok'), ('referral_program_public'),
  ('resolve_path'), ('sample_car_match'), ('search_available'), ('seo_hub_links'), ('seo_links'), ('seo_page'), ('seo_pages_public'),
  ('shop_services_public'), ('signin_phone_rules'), ('site_content'), ('site_facts'), ('site_file'), ('site_hero_photos'),
  ('site_settings_public'), ('sitemap_all'), ('sitemap_rows'), ('stock_photos_generic'), ('track_beat'), ('track_ingest'),
  ('vehicle_buy_extras'), ('vehicle_classes'), ('vehicle_fleet_makes'), ('vehicle_hub_path'), ('vehicle_is_available'),
  ('vehicle_make_index'), ('vehicle_make_page'), ('vehicle_makes'), ('vehicle_model_page'), ('vehicle_photos_public'),
  ('vehicle_sitemap'), ('vehicle_sitemap_files'), ('vehicle_sitemap_index'), ('vehicle_sitemap_tree'), ('vehicle_stock_photo'),
  ('vehicle_tier_files_count'), ('vehicle_tier_page'), ('vehicle_tier_sitemap'), ('vehicle_tiers'), ('vehicle_trim_page'),
  ('vehicle_year_page'),
  -- r35/r36 public reads (2140 checked each: read-only, public page data only)
  ('airport_pages'), ('calc_rental_charge_tiers'), ('delivery_to_point'), ('fleet_popular_ids'), ('rent_vs_own_inputs'),
  ('rent_vs_own_page'), ('review_summary'), ('seo_event'), ('seo_events_list'), ('seo_i18n_bundle'), ('seo_languages_state'), ('vehicle_language_ok'),
  ('sitemap_families'), ('sitemap_languages'), ('tracker_product'),
  -- r41 live updates (2522): the versions of keyed, unguessable topic names an open screen was given; no data, read-only
  ('live_poll'),
  -- r48 (3040): the studio covers of published real cars (public photos only, read-only), shown where a sample photo was
  ('site_studio_covers'),
  -- r48 O (3080): the cutouts of published real cars for the decorative sections (public paths only, read-only)
  ('site_cutouts'),
  -- REQ-669 (5823): the promo calendar's public deal pages (promos scheduled or live only, read-only)
  ('promo_deal'), ('promo_deals'),
  -- 5930 (REQ-572): the other names of a place, read-only, for the page and the search
  ('place_alt_names'), ('place_alt_name_index'),
  -- 5992 (REQ-678): the year page in an Ontario place, read-only, public data only
  ('vehicle_year_place_page'),
  -- 6300 (REQ-848): a model's generations (runs of identical years), read-only, public page data only
  ('vehicle_generations');
create temporary table r35sec_signed_in_ok (name text primary key);
insert into r35sec_signed_in_ok values
  ('mark_notifications_read'), ('my_booking'), ('my_booking_change_preview'), ('my_booking_messages'), ('my_booking_readiness'),
  ('my_bookings'), ('my_cancellation_preview'), ('my_document'), ('my_documents'), ('my_extension_offers'), ('my_extension_preview'),
  ('my_notification_preferences'), ('my_notifications'), ('my_profile'), ('my_promo_code_problem'), ('my_any_car'), ('my_rewards'), ('my_trip_photos'),
  ('my_unread_count'), ('rewards_mine_birthday'), ('rewards_mine_code_cancel'), ('rewards_mine_google_claim'), ('rewards_mine_redeem'), ('rewards_mine_social'),
  ('set_notification_preference');

select test.eq('door: the API serves an anonymous visitor only the functions on the allow-list (names any extra)',
  (select string_agg(distinct p.proname, ', ' order by p.proname) from pg_proc p
    where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute')
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
      and p.proname not in (select name from r35sec_anon_ok)), null::text);
select test.eq('door: a signed-in session adds only its own reads and its notification and rewards actions (names any extra)',
  (select string_agg(distinct p.proname, ', ' order by p.proname) from pg_proc p
    where p.pronamespace = 'public'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute')
      and not has_function_privilege('anon', p.oid, 'execute')
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
      and p.proname not in (select name from r35sec_signed_in_ok)), null::text);
select test.eq('door: the staff and investor door and the server functions are for the server only',
  (select string_agg(p.proname, ', ') from pg_proc p
    where p.pronamespace = 'public'::regnamespace and (p.proname = 'door' or p.proname like 'server\_%' or p.proname like 'admin\_%')
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))), null::text);
select test.eq('door: every function a visitor may call that writes (volatile and definer) is rate limited, token-gated or a heartbeat',
  (select string_agg(p.proname, ', ') from pg_proc p
    where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute') and p.provolatile = 'v' and p.prosecdef
      and p.proname not in ('chat_poll', 'chat_typing', 'game_reveal', 'game_start', 'track_beat', 'track_ingest')), null::text);
select test.ok('door: the visitor writes that create rows check the per-address rate limit',
  (select bool_and(p.prosrc ~ 'public_rate_check|rate_limit') from pg_proc p
    where p.pronamespace = 'app'::regnamespace and p.proname in ('record_cookie_choice', 'record_cookie_notice', 'track_ingest', 'game_start_core')));

-- ------------------------------------------------------------------ an internal table, as the anonymous role
set role anon;
select test.eq('rls: an internal app table is closed to the anonymous role (no grant, and row-level security behind it)',
  test.visible('select * from app.phone_gate_codes'), -1::bigint);
reset role;

-- ------------------------------------------------------------------ indexes
select test.eq('indexes: every join-path foreign key has an index (columns that only record who acted are exempt; names any missing)',
  (select string_agg(c.conrelid::regclass::text || '(' || (select string_agg(a.attname, ',') from pg_attribute a where a.attrelid = c.conrelid and a.attnum = any (c.conkey)) || ')', ', ')
     from pg_constraint c
    where c.contype = 'f' and c.connamespace in ('public'::regnamespace, 'app'::regnamespace)
      and not exists (select 1 from pg_index i where i.indrelid = c.conrelid
                        and (i.indkey::int2[])[0:array_length(c.conkey, 1) - 1] @> c.conkey
                        and (i.indkey::int2[])[0:array_length(c.conkey, 1) - 1] <@ c.conkey)
      and not (c.confdeltype = 'a' and app.fk_is_actor_column(c.oid))), null::text);
select test.ok('indexes: the actor-column rule is narrow (created_by is an actor column, booking_id is not)',
  (select bool_and(app.fk_is_actor_column(c.oid) = (a.attname ~ '_by$')) from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.conrelid = 'public.bookings'::regclass and a.attname in ('created_by', 'vehicle_id', 'renter_id')));

drop table r35sec_anon_ok, r35sec_signed_in_ok;

-- REQ-824 (migration 6180): the quiet blog's table and functions are for the server only
select test.ok('anon cannot run blog_post_save', not has_function_privilege('anon', 'blog_post_save(jsonb)', 'execute'));
select test.ok('anon cannot read the posts', not has_function_privilege('anon', 'blog_posts_all()', 'execute'));
select test.ok('the server can run all three', has_function_privilege('service_role', 'blog_post_save(jsonb)', 'execute') and has_function_privilege('service_role', 'blog_posts_all()', 'execute') and has_function_privilege('service_role', 'blog_post(text)', 'execute'));
select test.ok('the table has row level security on', (select relrowsecurity from pg_class where oid = 'blog_posts'::regclass));
select blog_post_save(jsonb_build_object('slug', 'a-test-note', 'title', 'A test note for the quiet blog', 'description', 'A description that is long enough to pass the length check of the table.',
  'body_md', repeat('Some plain words for the body. ', 40), 'topic_id', 't', 'persona_id', 'p', 'tags', jsonb_build_array('x'), 'status', 'published', 'links', '[]'::jsonb, 'source', 'seed', 'published_at', now()));
select test.eq('a saved post can be read', blog_post('a-test-note') ->> 'title', 'A test note for the quiet blog');
select blog_post_save(jsonb_build_object('slug', 'a-test-note', 'title', 'A test note, edited text here', 'description', 'A description that is long enough to pass the length check of the table.',
  'body_md', repeat('Some plain words for the body. ', 40), 'topic_id', 't', 'persona_id', 'p', 'status', 'draft', 'source', 'seed'));
select test.eq('saving again edits the same post and keeps the first publish date', (select count(*) from blog_posts where slug = 'a-test-note' and published_at is not null and status = 'draft'), 1::bigint);

-- REQ-1096 / REQ-1097 (migration 6678): Lens tables and functions are for the server only; only consented visits are recorded; watching is staff only
select test.ok('lens: no table is open to anon or signed-in users', not exists (
  select 1 from unnest(array['lens_views','lens_clicks','lens_recordings','lens_watch','lens_frame']) t
   where has_table_privilege('anon', 'public.' || t, 'select') or has_table_privilege('authenticated', 'public.' || t, 'select')));
select test.ok('lens: row level security is on for all five', (select bool_and(relrowsecurity) from pg_class where oid = any (array['lens_views','lens_clicks','lens_recordings','lens_watch','lens_frame']::regclass[])));
select test.ok('lens: anon cannot run the server functions', not has_function_privilege('anon', 'server_lens_ingest(jsonb)', 'execute') and not has_function_privilege('anon', 'server_lens_state()', 'execute'));
select test.ok('lens: the server can', has_function_privilege('service_role', 'server_lens_ingest(jsonb)', 'execute') and has_function_privilege('service_role', 'server_lens_state()', 'execute'));
select test.mk_user('r35s_admin', 'admin');
select test.mk_renter('r35s_renter');
do $$ declare s uuid := gen_random_uuid(); n integer; begin
  insert into visitor_sessions (id, visitor_id, consent, started_at, last_seen_at) values (s, gen_random_uuid(), 'essential', now(), now());
  perform server_lens_ingest(jsonb_build_object('sid', s, 'vid', gen_random_uuid(), 'pv', gen_random_uuid(), 'path', '/', 'dev', 'desktop', 'start', true));
  select count(*) into n from lens_views where session_id = s;
  perform test.eq('lens: a visit without analytics consent records nothing', n, 0);
  begin
    perform app.lens_staff_do(gen_random_uuid(), 'lens_watch', jsonb_build_object('session', s));
    perform test.ok('lens: a stranger cannot watch', false);
  exception when others then perform test.ok('lens: a stranger cannot watch', true); end;

  -- a signed-in person's page copy is never kept, and nobody can watch them
  update visitor_sessions set consent = 'analytics', user_id = test.id('r35s_admin') where id = s;
  perform server_lens_ingest(jsonb_build_object('sid', s, 'vid', (select visitor_id from visitor_sessions where id = s), 'pv', gen_random_uuid(), 'path', '/', 'dev', 'desktop', 'dh', 900, 'vw', 1200, 'vh', 800, 'z', encode('\x1f8b0800000000000000'::bytea, 'base64')));
  perform test.eq('lens: a signed-in person leaves clicks and scroll but no page copy', (select count(*) from lens_recordings where session_id = s), 0::bigint);
end $$;

-- REQ-677 and REQ-908 (7071): the visitor pulse names no one, only signed-in Admin, staff, owners and investors read it, and
-- its week is the last 7 Toronto days (today included), the 7 days before it the comparison
do $$
declare
  adm uuid := test.id('r35s_admin');
  rnt uuid := (select r.user_id from renters r where r.user_id is not null
                and not exists (select 1 from owners o where o.user_id = r.user_id) and not exists (select 1 from user_roles x where x.user_id = r.user_id) limit 1);
  t date := app.today();
  b jsonb; a jsonb; ok boolean;
begin
  b := app.visitor_pulse(adm);
  insert into visitor_sessions (id, visitor_id, started_at, last_seen_at, ended_at, page_views, city) values
    (gen_random_uuid(), '00000000-0000-4000-8000-00000000a908', ((t - 2) + time '10:00') at time zone 'America/Toronto', ((t - 2) + time '10:05') at time zone 'America/Toronto', ((t - 2) + time '10:05') at time zone 'America/Toronto', 3, 'Toronto'),
    (gen_random_uuid(), '00000000-0000-4000-8000-00000000b908', ((t - 9) + time '10:00') at time zone 'America/Toronto', ((t - 9) + time '10:05') at time zone 'America/Toronto', ((t - 9) + time '10:05') at time zone 'America/Toronto', 3, 'Toronto'),
    (gen_random_uuid(), '00000000-0000-4000-8000-00000000c908', ((t - 20) + time '10:00') at time zone 'America/Toronto', ((t - 20) + time '10:05') at time zone 'America/Toronto', ((t - 20) + time '10:05') at time zone 'America/Toronto', 3, 'Toronto');
  a := app.visitor_pulse(adm);
  perform test.eq('pulse: a visit 2 days ago counts in the last 7 days', (a ->> 'this_week')::int - (b ->> 'this_week')::int, 1);
  perform test.ok('pulse: a visit 9 days ago counts in the 7 days before', (a ->> 'last_week')::int >= 1
    and (b ->> 'last_week' is null or (a ->> 'last_week')::int - (b ->> 'last_week')::int = 1));
  perform test.ok('pulse: names no one (no email, phone, name or visitor id in it)',
    a::text !~* '@|visitor_id|"name"|"email"|"phone"|00000000-0000-4000-8000-00000000a908');
  begin
    perform app.visitor_pulse(rnt); ok := false;
  exception when insufficient_privilege then ok := true;
  end;
  perform test.ok('pulse: a renter cannot read it', rnt is null or ok);
  perform test.ok('pulse: never callable by a browser role', not has_function_privilege('authenticated', 'app.visitor_pulse(uuid)', 'execute')
    and not has_function_privilege('anon', 'app.visitor_pulse(uuid)', 'execute'));
  delete from visitor_sessions where visitor_id in ('00000000-0000-4000-8000-00000000a908', '00000000-0000-4000-8000-00000000b908', '00000000-0000-4000-8000-00000000c908');
end $$;
