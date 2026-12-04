-- 5822 (REQ-262, Nov 12 and the Dec 4 audit): the new-car email batches a day's new cars, and never announces a partner's
-- existing fleet.
-- The owner, Nov 12: "Every single person should also be emailed every single time we add a new vehicle to the fleet".
-- Rule: several cars in one day are batched. The owner on 01 Motors: "Those exotic cars weren't added last night, they were
-- always there and they're 01 cars." Rule: 01 Motors cars that already existed never trigger the new-car email.
--   1. A new campaign kind 'new_vehicles' (code marketing_new_vehicles): the cars first listed on earlier Toronto days and
--      not announced yet, all in one email, started by the job's first run of the day (one a day at most). The car list
--      is kept in marketing_campaign_vehicles, so a car is never announced twice. Cars announced one by one before this
--      migration (kind 'new_vehicle') count as announced.
--   2. A partner car that came from the partner's own fleet (its price sheet row, partner_sheet_name, or its CRM or feed,
--      partner_crm_inbound) existed before it reached us: it is never announced. A partner car staff add by hand is.
--   3. The kind 'promo' (code marketing_promo) for the promo calendar (5823, REQ-669): one campaign per promo and start
--      date. app.marketing_campaign_open starts either kind.
-- 2520's switch (marketing_new_vehicle_enabled) and pacing are unchanged. app.job_marketing is patched from its live
-- definition.
set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $f$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_new in d) > 0 then return; end if;
  if position(p_old in d) = 0 then raise exception '5822: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $f$;

-- ================================================================ 1. the campaign kinds
alter table marketing_campaigns drop constraint if exists marketing_campaigns_kind_check;
alter table marketing_campaigns add constraint marketing_campaigns_kind_check check (kind in ('weekly', 'new_vehicle', 'new_vehicles', 'promo'));
alter table marketing_campaigns
  add column if not exists batch_day date,
  add column if not exists promo_id uuid,
  add column if not exists promo_on date;
alter table marketing_campaigns add constraint marketing_campaigns_batch_day check ((kind = 'new_vehicles') = (batch_day is not null));
alter table marketing_campaigns add constraint marketing_campaigns_promo check ((kind = 'promo') = (promo_id is not null and promo_on is not null));
create unique index if not exists marketing_campaigns_batch_key on marketing_campaigns (batch_day) where kind = 'new_vehicles';
create unique index if not exists marketing_campaigns_promo_key on marketing_campaigns (promo_id, promo_on) where kind = 'promo';
comment on column marketing_campaigns.batch_day is 'REQ-262 (5822): the Toronto day a new-cars email was started; one a day.';
comment on column marketing_campaigns.promo_id is 'REQ-669 (5823): the promo calendar row of a promo email (promo_calendar).';
comment on column marketing_campaigns.promo_on is 'REQ-669 (5823): the start date of the promo this email is for; one email per promo and start date.';

create table marketing_campaign_vehicles (
  vehicle_id   uuid primary key references vehicles (id) on delete cascade,
  campaign_id  uuid not null references marketing_campaigns (id) on delete cascade,
  created_at   timestamptz not null default now()
);
create index marketing_campaign_vehicles_campaign_idx on marketing_campaign_vehicles (campaign_id);
comment on table marketing_campaign_vehicles is 'REQ-262 (5822): each car announced in a new-cars email, once.';
alter table marketing_campaign_vehicles enable row level security;
revoke all on marketing_campaign_vehicles from public, anon, authenticated;
grant all on marketing_campaign_vehicles to service_role;
create policy admin_all on marketing_campaign_vehicles for all to authenticated using (app.is_admin()) with check (app.is_admin());
create trigger audit_marketing_campaign_vehicles after insert or update or delete on marketing_campaign_vehicles for each row execute function app.audit_row();

-- ================================================================ 2. which cars are new
-- a partner car from the partner's own fleet list (price sheet or CRM feed) existed before it reached us
create function app.marketing_car_preexisting(p_vehicle uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce((select v.supply_type::text = 'partner'
                          and (v.partner_sheet_name is not null or exists (select 1 from partner_crm_inbound i where i.vehicle_id = v.id))
                     from vehicles v where v.id = p_vehicle), false)
$$;

create function app.marketing_new_cars_due(p_now timestamptz default now())
returns table (vehicle_id uuid, slug text, name text, daily_rate_cents bigint, seats smallint, transmission text, published_at timestamptz)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select l.vehicle_id, l.slug, l.name, l.daily_rate_cents, l.seats, l.transmission, l.published_at
    from app.marketing_listed_cars() l
   where l.published_at >= app.marketing_new_vehicle_since()
     and app.local_date(l.published_at) < app.local_date(p_now)
     and not app.marketing_car_preexisting(l.vehicle_id)
     and not exists (select 1 from marketing_campaign_vehicles x where x.vehicle_id = l.vehicle_id)
     and not exists (select 1 from marketing_campaigns m where m.kind = 'new_vehicle' and m.vehicle_id = l.vehicle_id)
   order by l.published_at, l.name
$$;

-- ================================================================ 3. starting a campaign of any kind
create function app.marketing_campaign_open(p_kind text, p_payload jsonb, p_now timestamptz default now(),
                                            p_batch_day date default null, p_promo uuid default null, p_promo_on date default null) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_id uuid;
  n integer;
begin
  if p_kind not in ('new_vehicles', 'promo') then raise exception 'marketing_campaign_open starts new_vehicles or promo' using errcode = '22023'; end if;
  insert into marketing_campaigns (kind, code, batch_day, promo_id, promo_on, payload, created_at)
  values (p_kind, case p_kind when 'new_vehicles' then 'marketing_new_vehicles' else 'marketing_promo' end, p_batch_day, p_promo, p_promo_on, p_payload, p_now)
  on conflict do nothing returning id into v_id;
  if v_id is null then return null; end if;
  insert into marketing_campaign_sends (campaign_id, email, created_at)
  select v_id, m.email, p_now from marketing_contacts m where app.marketing_can_email(m.email);
  get diagnostics n = row_count;
  update marketing_campaigns set audience = n, status = case when n = 0 then 'done' else 'sending' end,
         finished_at = case when n = 0 then p_now end where id = v_id;
  return v_id;
end $$;

-- one email with every new car not announced yet (the cars of earlier days); at most one a day
create function app.marketing_new_cars_batch(p_now timestamptz default now()) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  s program_settings := app.settings(app.local_date(p_now));
  v_n integer;
  v_min bigint;
  v_first text;
  v_cars jsonb;
  v_id uuid;
begin
  if exists (select 1 from marketing_campaigns m where m.kind = 'new_vehicles' and m.batch_day = app.local_date(p_now)) then return null; end if;
  select count(*), min(c.daily_rate_cents), min(c.name), coalesce(jsonb_agg(jsonb_build_object(
           'name', c.name,
           'meta', concat_ws(' ', 'From ' || app.marketing_price(c.daily_rate_cents) || ' a day.',
                             case when c.seats is not null or nullif(c.transmission, '') is not null
                                  then concat_ws(', ', c.seats || ' seats', lower(nullif(c.transmission, ''))) || '.' end),
           'url', s.notify_base_url || '/cars/' || c.slug) order by c.published_at, c.name), '[]'::jsonb)
    into v_n, v_min, v_first, v_cars
    from app.marketing_new_cars_due(p_now) c;
  if v_n = 0 then return null; end if;
  v_id := app.marketing_campaign_open('new_vehicles', jsonb_build_object(
            'headline', case when v_n = 1 then 'New in the fleet: the ' || v_first else v_n || ' new cars in the fleet' end,
            'preheader_text', 'From ' || app.marketing_price(v_min) || ' a day. Ready to book now.',
            'cars', v_cars), p_now, app.local_date(p_now));
  if v_id is not null then
    insert into marketing_campaign_vehicles (vehicle_id, campaign_id, created_at)
    select c.vehicle_id, v_id, p_now from app.marketing_new_cars_due(p_now) c on conflict do nothing;
  end if;
  return v_id;
end $$;

-- ================================================================ 4. the job: the batch replaces one email per car
select pg_temp.patch_fn('app.job_marketing(timestamptz)'::regprocedure,
$o$    for c in select l.vehicle_id from app.marketing_listed_cars() l
              where l.published_at >= app.marketing_new_vehicle_since()
                and not exists (select 1 from marketing_campaigns m where m.kind = 'new_vehicle' and m.vehicle_id = l.vehicle_id)
              order by l.published_at loop
      if app.marketing_campaign_start('new_vehicle', c.vehicle_id, null, app.marketing_new_vehicle_payload(c.vehicle_id), p_now) is not null then
        v_new := v_new + 1;
      end if;
    end loop;$o$,
$n$    -- REQ-262 (5822): the cars of earlier days in one email a day; never a partner's existing fleet
    if app.marketing_new_cars_batch(p_now) is not null then
      v_new := v_new + 1;
    end if;$n$);

-- a new-cars email whose cars are all off the site by now is not sent (as 2520 does for one car)
select pg_temp.patch_fn('app.job_marketing(timestamptz)'::regprocedure,
$o$      if x.kind = 'new_vehicle' and not exists (select 1 from app.marketing_listed_cars() l where l.vehicle_id = x.vehicle_id) then$o$,
$n$      if (x.kind = 'new_vehicle' and not exists (select 1 from app.marketing_listed_cars() l where l.vehicle_id = x.vehicle_id))
         or (x.kind = 'new_vehicles' and not exists (select 1 from marketing_campaign_vehicles cv join app.marketing_listed_cars() l on l.vehicle_id = cv.vehicle_id
                                                      where cv.campaign_id = x.campaign_id)) then$n$);

-- the order of the queue: new cars first (as one car before), then a promo, then the weekly email
select pg_temp.patch_fn('app.job_marketing(timestamptz)'::regprocedure,
$o$order by case m.kind when 'new_vehicle' then 0 else 1 end,$o$,
$n$order by case when m.kind in ('new_vehicle', 'new_vehicles') then 0 when m.kind = 'promo' then 1 else 2 end,$n$);

-- ================================================================ 5. who receives the new campaign emails: the address queued
alter function app.notification_recipients(app_events, notification_catalogue) rename to notification_recipients_pre5822;
create function app.notification_recipients(p_event app_events, p_c notification_catalogue)
returns table (audience text, user_id uuid, email text, name text, renter_id uuid, owner_id uuid, immediate boolean)
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if p_c.code in ('marketing_new_vehicles', 'marketing_promo') then
    return query select 'renter'::text, null::uuid, p_event.payload ->> '_to_email', p_event.payload ->> '_to_name',
                        null::uuid, null::uuid, true
                  where nullif(p_event.payload ->> '_to_email', '') is not null;
    return;
  end if;
  return query select * from app.notification_recipients_pre5822(p_event, p_c);
end $$;
select pg_temp.copy_grants('app.notification_recipients(app_events, notification_catalogue)'::regprocedure,
                           'app.notification_recipients_pre5822(app_events, notification_catalogue)'::regprocedure);

-- ================================================================ 6. the catalogue rows
-- CATALOGUE 5822 START (generated by supabase/seed/5822_gen_catalogue.mjs; do not edit by hand)
insert into notification_catalogue (code, audience, also_sent_to, category, is_digest, digest_slot, from_address, reply_to,
    subject, preheader, timing, trigger_text, replaces_template, link_path, variables, template_html, template_text) values
  ('marketing_new_vehicles', 'renter', '{}'::text[], 'marketing', false, null, 'CarmaCars <hello@carmacars.ca>', 'contact@carmacars.ca', '{{headline}}', '{{preheader_text}}', 'The day after new cars are listed', 'New cars campaign (5822, REQ-262, app.job_marketing): the cars whose listing went live on one Toronto day (published, bookable, not a sample car, not a partner car that came from the partner''s own fleet list), in one email the next day. To every address in the marketing audience, minus anyone unsubscribed, bounced, complained or suppressed. Queued at the marketing priority and spread over the days within the free email budgets. Switch: marketing_new_vehicle_enabled.', null, '/cars', '[{"name":"cars","type":"list","fields":["name","meta","url"]},{"name":"company_address","type":"string","global":true},{"name":"contact_email","type":"string","global":true},{"name":"first_name","type":"string"},{"name":"headline","type":"string"},{"name":"instagram_url","type":"url","global":true},{"name":"opening_hours","type":"string","global":true},{"name":"preheader_text","type":"string"},{"name":"reply_time","type":"string","global":true},{"name":"support_phone","type":"string","global":true},{"name":"tiktok_url","type":"url","global":true},{"name":"unsubscribe_url","type":"url"}]'::jsonb, 'templates/marketing_new_vehicles.html', 'templates/marketing_new_vehicles.txt'),
  ('marketing_promo', 'renter', '{}'::text[], 'marketing', false, null, 'CarmaCars <hello@carmacars.ca>', 'contact@carmacars.ca', '{{headline}}', '{{preheader_text}}', 'Before each holiday, sale and event on the promo calendar', 'Promo calendar campaign (5825, REQ-669, app.job_promo_calendar): a holiday, sale or GTA event promo whose discount, reward and end date an Admin has filled in, from its start (the email lead days before the promo starts). Once per promo and year, to every address in the marketing audience, minus anyone unsubscribed, bounced, complained or suppressed. Queued at the marketing priority and spread over the days within the free email budgets.', null, null, '[{"name":"company_address","type":"string","global":true},{"name":"contact_email","type":"string","global":true},{"name":"deal_url","type":"url"},{"name":"discount_text","type":"string"},{"name":"ends_text","type":"string"},{"name":"first_name","type":"string"},{"name":"has_reward","type":"boolean"},{"name":"headline","type":"string"},{"name":"instagram_url","type":"url","global":true},{"name":"lead_text","type":"string"},{"name":"opening_hours","type":"string","global":true},{"name":"preheader_text","type":"string"},{"name":"promo_code","type":"string"},{"name":"promo_name","type":"string"},{"name":"reply_time","type":"string","global":true},{"name":"reward_text","type":"string"},{"name":"support_phone","type":"string","global":true},{"name":"tiktok_url","type":"url","global":true},{"name":"unsubscribe_url","type":"url"}]'::jsonb, 'templates/marketing_promo.html', 'templates/marketing_promo.txt')
on conflict (code) do update set
  audience = excluded.audience, also_sent_to = excluded.also_sent_to, category = excluded.category,
  is_digest = excluded.is_digest, digest_slot = excluded.digest_slot, from_address = excluded.from_address,
  reply_to = excluded.reply_to, subject = excluded.subject, preheader = excluded.preheader, timing = excluded.timing,
  trigger_text = excluded.trigger_text, replaces_template = excluded.replaces_template, link_path = excluded.link_path,
  variables = excluded.variables, template_html = excluded.template_html, template_text = excluded.template_text,
  in_catalogue = true, updated_at = now();
select app.notification_catalogue_refresh();
-- CATALOGUE 5822 END
update notification_catalogue
   set emitted_by = case code when 'marketing_new_vehicles' then 'app.job_marketing through app.marketing_new_cars_batch (5822)'
                              else 'app.job_promo_calendar through app.marketing_campaign_open (5823)' end,
       no_text = true, consent_rule = 'implied'
 where code in ('marketing_new_vehicles', 'marketing_promo');

-- ================================================================ 7. privileges
revoke all on function app.marketing_car_preexisting(uuid), app.marketing_new_cars_due(timestamptz),
  app.marketing_campaign_open(text, jsonb, timestamptz, date, uuid, date), app.marketing_new_cars_batch(timestamptz),
  app.notification_recipients_pre5822(app_events, notification_catalogue) from public, anon, authenticated;
grant execute on function app.marketing_car_preexisting(uuid), app.marketing_new_cars_due(timestamptz),
  app.marketing_campaign_open(text, jsonb, timestamptz, date, uuid, date), app.marketing_new_cars_batch(timestamptz),
  app.notification_recipients_pre5822(app_events, notification_catalogue) to service_role;
