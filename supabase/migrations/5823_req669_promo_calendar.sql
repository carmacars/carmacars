-- 5823 (REQ-669, Nov 29, Nov 30, Dec 1; owner answer Dec 4 10:15): the promo calendar.
-- The owner: "we need to do Black Friday sales and email every single contact we have and tell them about our sale. And not
-- only that, we have to give them extra rewards into their accounts, and we have to create SEO pages, AEO and GEO pages ...
-- Sure, yeah, you can call it a holiday sale or something. ... add in that you should be setting up promos for all future
-- holidays and all future sales as well, and all future events". Dec 4: skip unsubscribed.
--   1. promo_calendar: one row per promo. Holidays come from reward_holidays (their dates from its rules), GTA events from
--      seo_events (their dates once the organiser announces them), sales are added by an Admin (the first: Holiday sale).
--      The job adds a row for every holiday and event that has none, so future ones get a promo too.
--   2. The amounts are the Admin's: the discount (a percent or an amount), the reward credited to each renter account
--      (0 for none) and the end date (the last day the code works). All start empty and the promo does not go until they
--      are filled; a sale also needs its start date. Admin > Marketing > Promo calendar says what is missing, and one
--      To do names the promos whose email day is within the reward notice days (rewards_settings.holiday_notice_days)
--      and still blocked.
--   3. When a promo goes live (a holiday or event: holiday_notice_days before it starts; a sale: on its start date) the
--      job app.job_promo_calendar, once per promo and start date: makes the public code (until the end date), credits the
--      reward to every renter account as a personal code (Rewards, My discounts; never a test account), writes a social
--      post draft for staff to approve (the content calendar), and starts the email campaign to every contact who may
--      be emailed (unsubscribed, bounced and suppressed addresses are left out: app.marketing_can_email). The campaign
--      goes through 2520's paced sending.
--   4. The landing page /deals/<slug> and the hub /deals (public.promo_deals, public.promo_deal): only promos that are
--      scheduled or live, also in the sitemap (public.sitemap_families). The visitor door gains these two read functions
--      (no write).
set local check_function_bodies = off;

-- ================================================================ 1. the table
create table promo_calendar (
  id               uuid primary key default gen_random_uuid(),
  slug             text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 80),
  name             text not null check (length(btrim(name)) between 3 and 80),
  kind             text not null check (kind in ('holiday', 'sale', 'event')),
  holiday_code     text unique references reward_holidays (code) on delete cascade,
  event_slug       text unique references seo_events (slug) on delete cascade,
  starts_on        date,
  ends_on          date,
  discount_bps     integer check (discount_bps between 1 and 9000),
  discount_cents   bigint check (discount_cents > 0),
  reward_cents     bigint check (reward_cents >= 0),
  is_active        boolean not null default true,
  promo_code_id    uuid references promo_codes (id) on delete set null,
  social_draft_id  uuid references social_drafts (id) on delete set null,
  updated_by       uuid references users (id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check ((kind = 'holiday') = (holiday_code is not null)),
  check ((kind = 'event') = (event_slug is not null)),
  check (num_nonnulls(discount_bps, discount_cents) <= 1),
  check (kind = 'sale' or starts_on is null)
);
create index promo_calendar_code_idx on promo_calendar (promo_code_id) where promo_code_id is not null;
create index promo_calendar_draft_idx on promo_calendar (social_draft_id) where social_draft_id is not null;
comment on table promo_calendar is 'REQ-669 (5823): a promo for every holiday, sale and GTA event. The discount, reward and end date are the Admin''s and start empty; the promo goes (code, rewards, social draft, email to every contact not unsubscribed, the /deals page) only once they are filled.';
comment on column promo_calendar.ends_on is 'The last day the promo code works (Toronto). Empty or passed: the promo waits for the Admin.';
comment on column promo_calendar.reward_cents is 'The reward credited to every renter account when the promo goes live (a personal code). 0: no reward. Empty: not set yet.';
comment on column promo_calendar.starts_on is 'A sale only: the day the sale starts and its email goes. Holidays and events take their dates from reward_holidays and seo_events.';
create trigger promo_calendar_updated before update on promo_calendar for each row execute function app.set_updated_at();
alter table promo_calendar enable row level security;
revoke all on promo_calendar from public, anon, authenticated;
grant all on promo_calendar to service_role;
create policy admin_all on promo_calendar for all to authenticated using (app.is_admin()) with check (app.is_admin());
create trigger audit_promo_calendar after insert or update or delete on promo_calendar for each row execute function app.audit_row();

alter table marketing_campaigns add constraint marketing_campaigns_promo_fk foreign key (promo_id) references promo_calendar (id) on delete cascade;
create index if not exists marketing_campaigns_promo_idx on marketing_campaigns (promo_id) where promo_id is not null;

-- ================================================================ 2. the rows: every holiday and event, and the holiday sale
create function app.promo_calendar_fill() returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer := 0; k integer;
begin
  insert into promo_calendar (slug, name, kind, holiday_code)
  select replace(h.code, '_', '-'), h.name, 'holiday', h.code from reward_holidays h
   where not exists (select 1 from promo_calendar p where p.holiday_code = h.code)
  on conflict do nothing;
  get diagnostics k = row_count; n := n + k;
  insert into promo_calendar (slug, name, kind, event_slug)
  select e.slug, left(e.name, 80), 'event', e.slug from seo_events e
   where e.is_active and not exists (select 1 from promo_calendar p where p.event_slug = e.slug)
  on conflict do nothing;
  get diagnostics k = row_count; n := n + k;
  return n;
end $$;
select app.promo_calendar_fill();
insert into promo_calendar (slug, name, kind) values ('holiday-sale', 'Holiday sale', 'sale') on conflict do nothing;

-- ================================================================ 3. where a promo stands
-- the next dates of the promo (holiday window, announced event dates, the sale's start), when its email goes, what is
-- missing, and its status: off, needs_settings, scheduled, live or ended
create function app.promo_state(p promo_calendar, p_today date default null) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_today date := coalesce(p_today, app.today());
  v_lead integer := coalesce((select r.holiday_notice_days from rewards_settings r limit 1), 0);
  v_from date;
  v_to date;
  v_email date;
  v_missing text[] := '{}';
  v_status text;
begin
  if p.kind = 'holiday' then
    select h.w_from, h.w_to into v_from, v_to from app.reward_holidays_between(v_today, v_today + 400) h
     where h.code = p.holiday_code and h.w_to >= least(v_today, coalesce(p.ends_on, v_today)) order by h.w_from limit 1;
    if v_from is null then v_missing := v_missing || 'the holiday is switched off in Rewards'::text; end if;
  elsif p.kind = 'event' then
    select e.starts_on, coalesce(e.ends_on, e.starts_on) into v_from, v_to from seo_events e
     where e.slug = p.event_slug and e.starts_on is not null and coalesce(e.ends_on, e.starts_on) >= least(v_today, coalesce(p.ends_on, v_today));
    if v_from is null then v_missing := v_missing || 'the event dates (set them on Event pages once the organiser announces them)'::text; end if;
  else
    v_from := p.starts_on;
    v_to := p.ends_on;
    if v_from is null then v_missing := v_missing || 'the start date'::text; end if;
  end if;
  v_email := case when p.kind = 'sale' then v_from else v_from - v_lead end;
  if p.discount_bps is null and p.discount_cents is null then v_missing := v_missing || 'the discount'::text; end if;
  if p.reward_cents is null then v_missing := v_missing || 'the reward (0 for none)'::text; end if;
  if p.ends_on is null then v_missing := v_missing || 'the end date'::text;
  elsif p.ends_on < v_today and not exists (select 1 from marketing_campaigns m where m.promo_id = p.id and m.promo_on = v_from) then
    v_missing := v_missing || 'a new end date (the last one passed)'::text;
  elsif v_from is not null and p.ends_on < v_from then v_missing := v_missing || 'an end date on or after the start'::text; end if;
  v_status := case when not p.is_active then 'off'
                   when cardinality(v_missing) > 0 then 'needs_settings'
                   when v_today < v_email then 'scheduled'
                   when v_today <= p.ends_on then 'live'
                   else 'ended' end;
  return jsonb_build_object('status', v_status, 'missing', to_jsonb(v_missing), 'starts_on', v_from, 'until', v_to,
                            'email_on', v_email, 'ends_on', p.ends_on);
end $$;

-- the offer in words
create function app.promo_discount_text(p promo_calendar) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when p.discount_bps is not null then app.fmt_pct(p.discount_bps) || ' off the rental charge'
              when p.discount_cents is not null then app.marketing_price(p.discount_cents) || ' off the rental charge' end
$$;

-- the public code of one occurrence: the slug's letters and the year, at most 40 characters
create function app.promo_code_text(p promo_calendar, p_on date) returns text
language sql immutable as $$
  select left(upper(regexp_replace(p.slug, '[^a-z0-9]', '', 'g')), 36) || to_char(p_on, 'YY')
$$;

-- ================================================================ 4. the job
create function app.promo_go(p promo_calendar, p_now timestamptz default now()) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  st jsonb := app.promo_state(p, app.local_date(p_now));
  s program_settings := app.settings(app.local_date(p_now));
  v_on date := (st ->> 'starts_on')::date;
  v_until timestamptz := app.local_midnight(p.ends_on + 1);
  v_code text := app.promo_code_text(p, v_on);
  v_url text := s.notify_base_url || '/deals/' || p.slug;
  v_offer text := app.promo_discount_text(p);
  v_pc uuid;
  v_draft uuid;
  v_id uuid;
begin
  if st ->> 'status' <> 'live' then return null; end if;
  if exists (select 1 from marketing_campaigns m where m.promo_id = p.id and m.promo_on = v_on) then return null; end if;
  -- the public code: made, or brought up to date while it is still active. A code an Admin switched off by hand stays off,
  -- and then the promo does not go (no email or post for a code that does not work).
  insert into promo_codes (code, description, percent_bps, amount_cents, valid_from, valid_until, source, once_per_renter, is_active)
  values (v_code, p.name, p.discount_bps, p.discount_cents, p_now, v_until, 'promo_calendar', true, true)
  on conflict (code) do update set description = excluded.description, percent_bps = excluded.percent_bps, amount_cents = excluded.amount_cents,
         valid_until = excluded.valid_until
   where promo_codes.is_active
  returning id into v_pc;
  if v_pc is null then return null; end if;
  -- the reward in every renter account (a personal code), never a test account or a closed one
  if p.reward_cents > 0 then
    insert into promo_codes (code, description, amount_cents, valid_from, valid_until, max_uses, once_per_renter, renter_id, source, is_active)
    select 'RW' || to_char(v_on, 'YY') || upper(substr(md5(p.id::text || r.id::text), 1, 10)), p.name || ' reward', p.reward_cents, p_now, v_until, 1, true, r.id, 'promo_reward', true
      from renters r left join users u on u.id = r.user_id
     where coalesce(u.status, 'active') <> 'closed' and not app.renter_is_test(r.id)
    on conflict (code) do nothing;
  end if;
  -- the social post, a draft for staff to approve on the content calendar
  insert into social_drafts (slot_date, kind, channels, caption, link, status, source)
  values (app.local_date(p_now), 'seasonal', array['instagram', 'facebook_page'],
          left(format('%s at CarmaCars: %s with code %s until %s. Delivered across the GTA or picked up in Toronto. Request with no payment: %s',
                      p.name, v_offer, v_code, app.fmt_day(p.ends_on), v_url), 2200), v_url, 'draft', 'auto')
  returning id into v_draft;
  -- the email to every contact who may be emailed
  v_id := app.marketing_campaign_open('promo', jsonb_build_object(
            'promo_name', p.name,
            'headline', p.name || ': ' || v_offer,
            'preheader_text', 'Use code ' || v_code || ' until ' || app.fmt_day(p.ends_on) || '.',
            'lead_text', 'our ' || lower(p.name) || ' offer is on. Use the code below on any car.',
            'promo_code', v_code, 'discount_text', v_offer, 'ends_text', app.fmt_day(p.ends_on),
            'has_reward', p.reward_cents > 0,
            'reward_text', case when p.reward_cents > 0 then 'Have a CarmaCars account? We added a ' || app.marketing_price(p.reward_cents)
                                 || ' reward to it. See it under Rewards when you sign in.' else '' end,
            'deal_url', v_url), p_now, null, p.id, v_on);
  update promo_calendar set promo_code_id = v_pc, social_draft_id = v_draft where id = p.id;
  return v_id;
end $$;

create function app.job_promo_calendar(p_now timestamptz default now()) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_today date := app.local_date(p_now);
  v_lead integer := coalesce((select r.holiday_notice_days from rewards_settings r limit 1), 0);
  v_added integer := app.promo_calendar_fill();
  v_went integer := 0;
  v_blocked text;
  p promo_calendar;
begin
  for p in select * from promo_calendar where is_active order by created_at loop
    if app.promo_go(p, p_now) is not null then v_went := v_went + 1; end if;
  end loop;
  -- one Admin To do for the promos whose email day is near and that still miss a setting
  select string_agg(format('%s (email %s): %s', c.name, coalesce(app.fmt_day((st ->> 'email_on')::date), 'date unknown'),
                           (select string_agg(m, ', ') from jsonb_array_elements_text(st -> 'missing') m)), '; ' order by (st ->> 'email_on')::date nulls last)
    into v_blocked
    from promo_calendar c, lateral app.promo_state(c, v_today) st
   where c.is_active and st ->> 'status' = 'needs_settings'
     and (c.kind = 'sale' or ((st ->> 'email_on')::date is not null and (st ->> 'email_on')::date <= v_today + v_lead));
  if v_blocked is not null then
    insert into tasks (queue, task_type, title, detail, priority, status, dedupe_key)
    values ('admin', 'promo_calendar_settings', 'Fill in the promos coming up',
            left('These promos cannot go until you fill them in (Admin > Marketing > Promo calendar): ' || v_blocked, 2000),
            'high', 'open', 'promo_calendar_settings')
    on conflict do nothing;
  else
    update tasks set status = 'done', completed_at = p_now, completion_note = 'Every promo coming up is filled in.'
     where dedupe_key = 'promo_calendar_settings' and status in ('open', 'in_progress', 'waiting');
  end if;
  return format('promos added %s, gone live %s', v_added, v_went);
end $$;

-- ================================================================ 5. Admin and Sales
create function app.promo_calendar_list(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if not (app.user_is_admin(p_by) or app.user_va_has(p_by, 'sales')) then raise exception 'Admin or Sales only' using errcode = '42501'; end if;
  return jsonb_build_object('can_edit', app.user_is_admin(p_by),
    'lead_days', (select r.holiday_notice_days from rewards_settings r limit 1),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'slug', c.slug, 'name', c.name, 'kind', c.kind, 'is_active', c.is_active,
               'starts_on_set', c.starts_on, 'discount_bps', c.discount_bps, 'discount_cents', c.discount_cents, 'reward_cents', c.reward_cents,
               'offer', app.promo_discount_text(c), 'state', st,
               'code', (select pc.code from promo_codes pc where pc.id = c.promo_code_id),
               'campaign', (select jsonb_build_object('status', m.status, 'audience', m.audience, 'created_at', m.created_at,
                                                      'sent', (select count(*) from marketing_campaign_sends w join notification_outbox o on o.event_id = w.event_id
                                                                where w.campaign_id = m.id and o.status = 'sent'))
                              from marketing_campaigns m where m.promo_id = c.id order by m.created_at desc limit 1),
               'rewards', (select count(*) from promo_codes pc where pc.source = 'promo_reward' and pc.description = c.name || ' reward'
                             and pc.valid_from >= coalesce((select max(m.created_at) from marketing_campaigns m where m.promo_id = c.id), 'infinity'::timestamptz) - interval '1 minute'))
             order by case st ->> 'status' when 'live' then 0 when 'needs_settings' then 1 when 'scheduled' then 2 else 3 end,
                      (st ->> 'email_on')::date nulls last, c.name)
               from promo_calendar c, lateral app.promo_state(c) st), '[]'::jsonb));
end $$;

create function app.promo_calendar_save(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  c promo_calendar;
  v_name text := nullif(btrim(coalesce(p ->> 'name', '')), '');
  v_slug text;
begin
  if not app.user_is_admin(p_by) then raise exception 'Only an Admin sets a promo' using errcode = '42501'; end if;
  if nullif(p ->> 'discount_bps', '') is not null and nullif(p ->> 'discount_cents', '') is not null then
    raise exception 'Give a percent or an amount off, not both' using errcode = '22023';
  end if;
  if v_id is null then
    -- a new sale
    if v_name is null then raise exception 'Name the sale' using errcode = '22023'; end if;
    v_slug := trim(both '-' from regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g'));
    if exists (select 1 from promo_calendar where slug = v_slug) then raise exception 'A promo with that name exists' using errcode = '23505'; end if;
    insert into promo_calendar (slug, name, kind, updated_by) values (v_slug, v_name, 'sale', p_by) returning * into c;
  else
    select * into c from promo_calendar where id = v_id for update;
    if c.id is null then raise exception 'Promo not found' using errcode = 'P0002'; end if;
  end if;
  update promo_calendar set
    name = coalesce(v_name, name),
    starts_on = case when kind = 'sale' and p ? 'starts_on' then nullif(p ->> 'starts_on', '')::date else starts_on end,
    ends_on = case when p ? 'ends_on' then nullif(p ->> 'ends_on', '')::date else ends_on end,
    discount_bps = case when p ? 'discount_bps' or p ? 'discount_cents' then nullif(p ->> 'discount_bps', '')::integer else discount_bps end,
    discount_cents = case when p ? 'discount_bps' or p ? 'discount_cents' then nullif(p ->> 'discount_cents', '')::bigint else discount_cents end,
    reward_cents = case when p ? 'reward_cents' then nullif(p ->> 'reward_cents', '')::bigint else reward_cents end,
    is_active = case when p ? 'is_active' then coalesce((p ->> 'is_active')::boolean, true) else is_active end,
    updated_by = p_by
   where id = c.id returning * into c;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (p_by, 'promo_calendar_save', 'promo_calendar', c.id::text, null, to_jsonb(c));
  return jsonb_build_object('ok', true, 'id', c.id, 'state', app.promo_state(c));
end $$;

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5823;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call = 'admin_do' and p_name = 'promo_calendar_save' then
    perform app.door_begin(p_user, p_aal);
    return app.promo_calendar_save(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
  if p_call in ('admin_read', 'va_read', 'ops_read') and p_name = 'promo_calendar' then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return app.promo_calendar_list(p_user);
  end if;
  return app.door_pre5823(p_user, p_aal, p_call, p_name, p);
end $$;
do $$
declare g text;
begin
  execute 'revoke all on function app.door(uuid, text, text, text, jsonb) from public, anon, authenticated';
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, 'app.door_pre5823(uuid, text, text, text, jsonb)'::regprocedure, 'execute') then
      execute format('grant execute on function app.door(uuid, text, text, text, jsonb) to %I', g);
    end if;
  end loop;
end $$;

-- ================================================================ 6. the public pages (/deals, /deals/<slug>): read only
create function public.promo_deals() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(x order by x ->> 'starts_on', x ->> 'name'), '[]'::jsonb) from (
    select jsonb_build_object('slug', c.slug, 'name', c.name, 'kind', c.kind, 'offer', app.promo_discount_text(c),
             'status', st ->> 'status', 'starts_on', st ->> 'starts_on', 'until', st ->> 'until', 'email_on', st ->> 'email_on', 'ends_on', c.ends_on,
             'code', case when st ->> 'status' = 'live' then (select pc.code from promo_codes pc where pc.id = c.promo_code_id and pc.is_active) end,
             'reward_cents', nullif(c.reward_cents, 0),
             'event', (select jsonb_build_object('venue', e.venue, 'city', e.city) from seo_events e where e.slug = c.event_slug)) as x
      from promo_calendar c, lateral app.promo_state(c) st
     where st ->> 'status' in ('scheduled', 'live')) q
$$;
create function public.promo_deal(p_slug text) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select x from jsonb_array_elements(public.promo_deals()) x where x ->> 'slug' = p_slug limit 1
$$;

-- the deal pages in the sitemap (the hub, and each promo scheduled or live)
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $f$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_new in d) > 0 then return; end if;
  if position(p_old in d) = 0 then raise exception '5823: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $f$;
select pg_temp.patch_fn('public.sitemap_families()'::regprocedure, $o$unnest(array['/events', '/airport-car-rental', '/rent-vs-own']) x$o$,
                        $n$unnest(array['/events', '/airport-car-rental', '/rent-vs-own', '/deals']) x$n$);
select pg_temp.patch_fn('public.sitemap_families()'::regprocedure, $o$union all select * from ev union all$o$,
                        $n$union all select * from ev union all select '/deals/' || (d ->> 'slug'), null::timestamptz from jsonb_array_elements(public.promo_deals()) d union all$n$);

-- ================================================================ 7. privileges and the schedule
revoke all on function app.promo_calendar_fill(), app.promo_state(promo_calendar, date), app.promo_discount_text(promo_calendar),
  app.promo_code_text(promo_calendar, date), app.promo_go(promo_calendar, timestamptz), app.job_promo_calendar(timestamptz),
  app.promo_calendar_list(uuid), app.promo_calendar_save(uuid, jsonb), app.door_pre5823(uuid, text, text, text, jsonb),
  public.promo_deals(), public.promo_deal(text) from public, anon, authenticated;
grant execute on function app.promo_calendar_fill(), app.promo_state(promo_calendar, date), app.promo_discount_text(promo_calendar),
  app.promo_code_text(promo_calendar, date), app.promo_go(promo_calendar, timestamptz), app.job_promo_calendar(timestamptz),
  app.promo_calendar_list(uuid), app.promo_calendar_save(uuid, jsonb), app.door_pre5823(uuid, text, text, text, jsonb) to service_role;
-- the visitor door: two read-only functions for the public deal pages
grant execute on function public.promo_deals(), public.promo_deal(text) to anon, authenticated, service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('carmacars-promo-calendar', '7 * * * *', $q$select app.job_promo_calendar()$q$);
  end if;
end $$;
