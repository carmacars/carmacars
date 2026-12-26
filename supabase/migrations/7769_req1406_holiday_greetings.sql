-- 7769 (REQ-1406, the owner Dec 25 2026): "Send an email blast on every holiday that says Merry Christmas or Happy New Year,
-- stuff like that, and offers them a small discount, as well as points on their profile."
--   1. holiday_greetings: the holidays, each with its greeting. holiday_greeting_dates: their days to the end of 2036. A
--      moon-sighted day (Ramadan, Eid) follows the calculated calendar of the Fiqh Council of North America; an Admin can move
--      it. Passover, Rosh Hashanah and Hanukkah are greeted the day before, as they begin at sunset.
--   2. On the day, from the marketing hours' start, one campaign (kind greeting) to the marketing audience. Two holidays on one
--      day: the first by sort. It never goes on a later day: who was not reached by the end of the hours is skipped.
--   3. The offer: the promo calendar's code of that holiday while it runs (no second discount), else a code of its own: a small
--      percent with a cap and a last day, once per renter. A booking takes one code, so nothing adds up.
--   4. The points: the reward action "holiday", once per renter and holiday (the ledger's unique source_key), to a renter with a
--      login, when their email is queued. They never count toward a tier (Gold opens Instant Book) and send no second email.
--   5. A day of mourning or remembrance has the words only: no code, no points, no button.
-- Nothing is sent by this migration: the job (carmacars-holiday-greetings) looks at the day and the hours. The promo and new-car
-- emails were counted twice in the day's marketing allowance (job_marketing v_used); each now counts once, as the weekly one does.
-- No applied migration is edited: functions are patched from their live definition.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7769: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

create table holiday_greetings (
  code       text primary key check (code ~ '^[a-z][a-z0-9_]{1,30}$'),
  name       text not null check (length(btrim(name)) between 2 and 60),
  greeting   text not null check (length(btrim(greeting)) between 3 and 80),
  message    text not null check (length(btrim(message)) between 10 and 400),
  is_solemn  boolean not null default false,
  enabled    boolean not null default true,
  sort       integer not null,
  updated_by uuid,
  updated_at timestamptz not null default now()
);
comment on table holiday_greetings is 'REQ-1406 (7769): the holidays we greet people on. is_solemn: the words only, never a discount or points.';

create table holiday_greeting_dates (
  code    text not null references holiday_greetings (code) on delete cascade,
  on_date date not null,
  primary key (code, on_date)
);
create index holiday_greeting_dates_day_idx on holiday_greeting_dates (on_date);

create table holiday_greeting_settings (
  singleton          boolean primary key default true check (singleton),
  enabled            boolean not null default true,
  discount_bps       integer not null default 500 check (discount_bps between 0 and 2000),
  max_discount_cents bigint not null default 5000 check (max_discount_cents between 100 and 50000),
  valid_days         integer not null default 14 check (valid_days between 1 and 60),
  updated_by         uuid,
  updated_at         timestamptz not null default now()
);
insert into holiday_greeting_settings default values;

insert into holiday_greetings (code, name, greeting, message, is_solemn, sort) values
  ('new_year', 'New Year''s Day', 'Happy New Year', 'thank you for being part of our year. We wish you a safe, healthy and happy new one, with good roads ahead.', false, 1),
  ('christmas', 'Christmas Day', 'Merry Christmas', 'from all of us at CarmaCars, we wish you a warm and peaceful Christmas with the people you love.', false, 2),
  ('boxing_day', 'Boxing Day', 'Merry Christmas and happy Boxing Day', 'from all of us at CarmaCars, we hope your holidays are warm, restful and full of good company.', false, 3),
  ('eid_al_fitr', 'Eid al-Fitr', 'Eid Mubarak', 'to you and everyone celebrating Eid al-Fitr, we wish you a joyful day with family, friends and plenty of good food.', false, 4),
  ('eid_al_adha', 'Eid al-Adha', 'Eid Mubarak', 'to you and everyone celebrating Eid al-Adha, we wish you a blessed day with your family and community.', false, 5),
  ('ramadan', 'Ramadan', 'Ramadan Mubarak', 'to you and everyone observing Ramadan, we wish you a peaceful and blessed month.', false, 6),
  ('diwali', 'Diwali', 'Happy Diwali', 'to you and everyone celebrating, we wish you a festival full of light, sweets and family.', false, 7),
  ('lunar_new_year', 'Lunar New Year', 'Happy Lunar New Year', 'to you and everyone celebrating, we wish you health, luck and happiness in the new year.', false, 8),
  ('rosh_hashanah', 'Rosh Hashanah', 'Shana Tova', 'to you and everyone celebrating Rosh Hashanah, we wish you a sweet and happy new year.', false, 9),
  ('passover', 'Passover', 'Happy Passover', 'to you and everyone celebrating, we wish you a happy Passover around a full table.', false, 10),
  ('hanukkah', 'Hanukkah', 'Happy Hanukkah', 'to you and everyone lighting the first candle, we wish you eight bright and happy nights.', false, 11),
  ('easter', 'Easter Sunday', 'Happy Easter', 'to you and everyone celebrating, we wish you a bright and happy Easter with your family.', false, 12),
  ('vaisakhi', 'Vaisakhi', 'Happy Vaisakhi', 'to you and everyone celebrating, we wish you a joyful Vaisakhi with family and community.', false, 13),
  ('nowruz', 'Nowruz', 'Happy Nowruz', 'to you and everyone celebrating, we wish you a fresh start and a spring full of good days.', false, 14),
  ('family_day', 'Family Day', 'Happy Family Day', 'we hope you get to spend today with the people who matter most to you.', false, 15),
  ('victoria_day', 'Victoria Day', 'Happy Victoria Day', 'the long weekend is here. We wish you sunshine and an easy drive wherever you are going.', false, 16),
  ('canada_day', 'Canada Day', 'Happy Canada Day', 'from our team in Toronto, we wish you a great day of fireworks, food and friends.', false, 17),
  ('civic_holiday', 'Civic Holiday', 'Happy August long weekend', 'we hope you have a restful long weekend and make the most of the summer.', false, 18),
  ('labour_day', 'Labour Day', 'Happy Labour Day', 'thank you for the work you do. We hope today is a day off well spent.', false, 19),
  ('thanksgiving', 'Thanksgiving', 'Happy Thanksgiving', 'we are thankful for you. We wish you a full table and a good long weekend.', false, 20),
  ('valentines_day', 'Valentine''s Day', 'Happy Valentine''s Day', 'we hope today brings you good company, wherever you spend it.', false, 21),
  ('mothers_day', 'Mother''s Day', 'Happy Mother''s Day', 'to every mother, and everyone who cares like one, thank you. We hope today is a special one.', false, 22),
  ('fathers_day', 'Father''s Day', 'Happy Father''s Day', 'to every father, and everyone who cares like one, thank you. We hope today is a good one.', false, 23),
  ('truth_reconciliation', 'National Day for Truth and Reconciliation', 'Today we reflect', 'on the National Day for Truth and Reconciliation we honour the children who never returned home, the survivors of residential schools, their families and their communities.', true, 24),
  ('remembrance_day', 'Remembrance Day', 'Lest we forget', 'today we remember everyone who served and everyone who gave their life for the peace we live in.', true, 25);

insert into holiday_greeting_dates (code, on_date)
select v.code, d from (values
  ('new_year', '{2027-01-01,2028-01-01,2029-01-01,2030-01-01,2031-01-01,2032-01-01,2033-01-01,2034-01-01,2035-01-01,2036-01-01}'::date[]),
  ('lunar_new_year', '{2027-02-06,2028-01-26,2029-02-13,2030-02-03,2031-01-23,2032-02-11,2033-01-31,2034-02-19,2035-02-08,2036-01-28}'::date[]),
  ('valentines_day', '{2027-02-14,2028-02-14,2029-02-14,2030-02-14,2031-02-14,2032-02-14,2033-02-14,2034-02-14,2035-02-14,2036-02-14}'::date[]),
  ('family_day', '{2027-02-15,2028-02-21,2029-02-19,2030-02-18,2031-02-17,2032-02-16,2033-02-21,2034-02-20,2035-02-19,2036-02-18}'::date[]),
  ('ramadan', '{2027-02-08,2028-01-28,2029-01-16,2030-01-05,2030-12-26,2031-12-16,2032-12-04,2033-11-23,2034-11-12,2035-11-01,2036-10-21}'::date[]),
  ('eid_al_fitr', '{2027-03-09,2028-02-26,2029-02-14,2030-02-04,2031-01-24,2032-01-14,2033-01-03,2033-12-23,2034-12-12,2035-12-01,2036-11-19}'::date[]),
  ('nowruz', '{2027-03-20,2028-03-20,2029-03-20,2030-03-20,2031-03-20,2032-03-20,2033-03-20,2034-03-20,2035-03-20,2036-03-20}'::date[]),
  ('easter', '{2027-03-28,2028-04-16,2029-04-01,2030-04-21,2031-04-13,2032-03-28,2033-04-17,2034-04-09,2035-03-25,2036-04-13}'::date[]),
  ('vaisakhi', '{2027-04-14,2028-04-14,2029-04-14,2030-04-14,2031-04-14,2032-04-14,2033-04-14,2034-04-14,2035-04-14,2036-04-14}'::date[]),
  ('passover', '{2027-04-21,2028-04-10,2029-03-30,2030-04-17,2031-04-07,2032-03-26,2033-04-13,2034-04-03,2035-04-23,2036-04-11}'::date[]),
  ('mothers_day', '{2027-05-09,2028-05-14,2029-05-13,2030-05-12,2031-05-11,2032-05-09,2033-05-08,2034-05-14,2035-05-13,2036-05-11}'::date[]),
  ('victoria_day', '{2027-05-24,2028-05-22,2029-05-21,2030-05-20,2031-05-19,2032-05-24,2033-05-23,2034-05-22,2035-05-21,2036-05-19}'::date[]),
  ('eid_al_adha', '{2027-05-16,2028-05-05,2029-04-24,2030-04-13,2031-04-02,2032-03-22,2033-03-12,2034-03-01,2035-02-19,2036-02-08}'::date[]),
  ('fathers_day', '{2027-06-20,2028-06-18,2029-06-17,2030-06-16,2031-06-15,2032-06-20,2033-06-19,2034-06-18,2035-06-17,2036-06-15}'::date[]),
  ('canada_day', '{2027-07-01,2028-07-01,2029-07-01,2030-07-01,2031-07-01,2032-07-01,2033-07-01,2034-07-01,2035-07-01,2036-07-01}'::date[]),
  ('civic_holiday', '{2027-08-02,2028-08-07,2029-08-06,2030-08-05,2031-08-04,2032-08-02,2033-08-01,2034-08-07,2035-08-06,2036-08-04}'::date[]),
  ('labour_day', '{2027-09-06,2028-09-04,2029-09-03,2030-09-02,2031-09-01,2032-09-06,2033-09-05,2034-09-04,2035-09-03,2036-09-01}'::date[]),
  ('rosh_hashanah', '{2027-10-01,2028-09-20,2029-09-09,2030-09-27,2031-09-17,2032-09-05,2033-09-23,2034-09-13,2035-10-03,2036-09-21}'::date[]),
  ('truth_reconciliation', '{2027-09-30,2028-09-30,2029-09-30,2030-09-30,2031-09-30,2032-09-30,2033-09-30,2034-09-30,2035-09-30,2036-09-30}'::date[]),
  ('thanksgiving', '{2027-10-11,2028-10-09,2029-10-08,2030-10-14,2031-10-13,2032-10-11,2033-10-10,2034-10-09,2035-10-08,2036-10-13}'::date[]),
  ('diwali', '{2027-10-29,2028-10-17,2029-11-05,2030-10-26,2031-11-14,2032-11-02,2033-10-22,2034-11-10,2035-10-30,2036-10-18}'::date[]),
  ('remembrance_day', '{2027-11-11,2028-11-11,2029-11-11,2030-11-11,2031-11-11,2032-11-11,2033-11-11,2034-11-11,2035-11-11,2036-11-11}'::date[]),
  ('hanukkah', '{2027-12-24,2028-12-12,2029-12-01,2030-12-20,2031-12-09,2032-11-27,2033-12-16,2034-12-06,2035-12-25,2036-12-13}'::date[]),
  ('christmas', '{2027-12-25,2028-12-25,2029-12-25,2030-12-25,2031-12-25,2032-12-25,2033-12-25,2034-12-25,2035-12-25,2036-12-25}'::date[]),
  ('boxing_day', '{2026-12-26,2027-12-26,2028-12-26,2029-12-26,2030-12-26,2031-12-26,2032-12-26,2033-12-26,2034-12-26,2035-12-26,2036-12-26}'::date[])
) v(code, days), unnest(v.days) d;

insert into reward_actions (code, label, detail, points, enabled, limit_text, sort)
values ('holiday', 'A holiday gift', 'Points with our greeting email on a holiday. They do not count toward your tier.', 100, true, 'Each holiday we send one', 13)
on conflict (code) do nothing;

-- who gets a greeting: the marketing rules (consent, unsubscribed, bounced, test, a car out or money owed), and never a renter
-- whose rentals were all an insurer's, or one with a booking marked do_not_email
create function app.greeting_may_email(p_email text) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.marketing_can_email(p_email) and not app.is_test_email(p_email)
    and not exists (select 1 from users u where lower(u.email) = lower(btrim(p_email)) and u.is_test) and not exists (
    select 1 from renters r left join users u on u.id = r.user_id join bookings b on b.renter_id = r.id
     where lower(btrim(p_email)) in (lower(btrim(r.email)), lower(btrim(u.email)))
    having coalesce(bool_or(b.do_not_email), false) or coalesce(bool_and(app.booking_bills_insurer(b)), false))
$$;

-- the words and the offer of one greeting. p_make: make the code (the real send); without it only what the code would be (a test).
create function app.greeting_payload(g holiday_greetings, p_on date, p_now timestamptz, p_make boolean) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  s holiday_greeting_settings := (select x from holiday_greeting_settings x);
  v_code text;
  v_offer text;
  v_ends date;
begin
  if not g.is_solemn then
    -- the promo calendar's code of this holiday, while it runs past today
    select pc.code, app.promo_discount_text(c), app.promo_last_day(pc) into v_code, v_offer, v_ends
      from promo_calendar c join promo_codes pc on pc.id = c.promo_code_id
     where c.holiday_code = g.code and c.is_active and pc.is_active and pc.valid_from <= p_now and pc.valid_until >= app.local_midnight(p_on + 1);
    if v_code is null and s.discount_bps > 0 then
      v_code := upper(replace(g.code, '_', '')) || 'GIFT' || to_char(p_on, 'YY');
      -- a holiday that falls twice in one year (Eid in 2033): the second one's code carries its month
      if exists (select 1 from promo_codes where code = v_code) then v_code := v_code || to_char(p_on, 'MM'); end if;
      v_ends := p_on + s.valid_days;
      v_offer := app.fmt_pct(s.discount_bps) || ' off the rental charge, up to ' || app.marketing_price(s.max_discount_cents);
      if p_make then
        insert into promo_codes (code, description, percent_bps, max_discount_cents, valid_from, valid_until, source, once_per_renter, is_active)
        values (v_code, g.name || ' greeting', s.discount_bps, s.max_discount_cents, p_now, app.local_midnight(v_ends + 1), 'holiday_greeting', true, true)
        on conflict (code) do nothing;
        -- a code made by hand under this name is not ours to offer: the greeting goes with the points alone
        if not found then v_code := null; end if;
      end if;
    end if;
  end if;
  return jsonb_build_object('holiday_name', g.name, 'greeting', g.greeting, 'message', g.message,
    'preheader_text', case when v_code is null then 'From all of us at CarmaCars.' else 'A small gift from us: ' || v_offer || '.' end,
    'has_offer', v_code is not null, 'promo_code', coalesce(v_code, ''), 'discount_text', case when v_code is null then '' else v_offer end,
    'ends_text', case when v_code is null then '' else app.fmt_day(v_ends) end, 'has_points', false, 'points_text', '');
end $$;

-- the points of one person's greeting: added once per renter and holiday, and told in their email only when they were
create function app.greeting_gift(p_campaign uuid, p_email text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  m marketing_campaigns;
  g holiday_greetings;
  v_renter uuid;
  v_pts integer := 0;
begin
  select * into m from marketing_campaigns where id = p_campaign;
  select * into g from holiday_greetings where code = m.greeting_code;
  if g.code is null or g.is_solemn then return '{}'::jsonb; end if;
  select r.id into v_renter from marketing_contacts c join renters r on r.id = c.renter_id
   where c.email = p_email and r.user_id is not null and app.rewards_notice_renter_ok(r.id) and not app.renter_is_test(r.id);
  if v_renter is not null then
    v_pts := app.rewards_award(v_renter, 'holiday', 'holiday:' || g.code || ':' || m.greeting_on || ':' || v_renter, null, null, g.name || ': a gift from CarmaCars');
  end if;
  return jsonb_build_object('has_points', v_pts > 0, 'points_text', case when v_pts > 0 then app.rewards_fmt_points(v_pts) || ' points' else '' end);
end $$;

create function app.job_holiday_greetings(p_now timestamptz default now()) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  s program_settings := app.settings(app.local_date(p_now));
  v_today date := app.local_date(p_now);
  v_time time := (p_now at time zone 'America/Toronto')::time;
  g holiday_greetings;
  v_id uuid;
  n integer;
begin
  -- a greeting never goes late: whoever was not reached in the day's hours is skipped
  update marketing_campaign_sends w set status = 'skipped', reason = 'the holiday was over before its turn'
    from marketing_campaigns m
   where m.id = w.campaign_id and m.kind = 'greeting' and w.status = 'waiting' and (m.greeting_on < v_today or v_time >= s.notify_marketing_until);
  -- switched off during the day (all greetings, this holiday or its email): the rest are not sent
  update marketing_campaign_sends w set status = 'skipped', reason = 'the greeting was switched off'
    from marketing_campaigns m join holiday_greetings h on h.code = m.greeting_code
   where m.id = w.campaign_id and m.kind = 'greeting' and w.status = 'waiting'
     and (not h.enabled or not (select x.enabled from holiday_greeting_settings x)
          or not coalesce((select c.is_enabled from notification_catalogue c where c.code = 'marketing_greeting'), false));
  update notification_outbox set status = 'skipped', status_reason = 'the holiday was over before it was sent'
   where code = 'marketing_greeting' and status in ('queued', 'delayed') and created_at < app.local_midnight(v_today);
  if not (select x.enabled from holiday_greeting_settings x) then return 'off'; end if;
  if v_time < s.notify_marketing_from or v_time >= s.notify_marketing_until then return 'outside the hours'; end if;
  select h.* into g from holiday_greeting_dates d join holiday_greetings h on h.code = d.code
   where d.on_date = v_today and h.enabled order by h.is_solemn desc, h.sort limit 1; -- a day of remembrance always wins
  if g.code is null then return 'no holiday today'; end if;
  -- one greeting a day, and one a holiday (a day moved after its email went does not send again)
  if exists (select 1 from marketing_campaigns m where m.kind = 'greeting'
              and (m.greeting_on = v_today or (m.greeting_code = g.code and m.greeting_on > v_today - 20))) then return 'sent'; end if;
  if not coalesce((select c.is_enabled from notification_catalogue c where c.code = 'marketing_greeting'), false) then return 'the email is switched off'; end if;
  perform app.marketing_audience_refresh(p_now);
  insert into marketing_campaigns (kind, code, greeting_code, greeting_on, payload, created_at)
  values ('greeting', 'marketing_greeting', g.code, v_today, app.greeting_payload(g, v_today, p_now, true), p_now)
  returning id into v_id;
  insert into marketing_campaign_sends (campaign_id, email, created_at)
  select v_id, m.email, p_now from marketing_contacts m where app.greeting_may_email(m.email);
  get diagnostics n = row_count;
  update marketing_campaigns set audience = n, status = case when n = 0 then 'done' else 'sending' end, finished_at = case when n = 0 then p_now end where id = v_id;
  return format('%s: %s people', g.code, n);
end $$;

-- ------------------------------------------------------------------ Admin
create function app.holiday_greetings_list() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object(
    'settings', (select to_jsonb(s) - 'singleton' - 'updated_by' from holiday_greeting_settings s)
                || jsonb_build_object('points', (select a.points from reward_actions a where a.code = 'holiday' and a.enabled)),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('code', h.code, 'name', h.name, 'greeting', h.greeting, 'message', h.message,
                'is_solemn', h.is_solemn, 'enabled', h.enabled, 'next_on', n.on_date,
                'last', (select jsonb_build_object('on', m.greeting_on, 'status', m.status, 'audience', m.audience,
                                  'sent', (select count(*) from marketing_campaign_sends w join notification_outbox o on o.event_id = w.event_id
                                            where w.campaign_id = m.id and o.status = 'sent'))
                           from marketing_campaigns m where m.kind = 'greeting' and m.greeting_code = h.code order by m.greeting_on desc limit 1))
              order by n.on_date nulls last, h.sort)
       from holiday_greetings h left join lateral (select min(d.on_date) as on_date from holiday_greeting_dates d where d.code = h.code and d.on_date >= app.today()) n on true), '[]'::jsonb))
$$;

create function app.holiday_greetings_do(p_by uuid, p_name text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  g holiday_greetings;
  v_next date;
  v_new date := nullif(p ->> 'next_on', '')::date;
  v_email text;
begin
  perform app.assert_admin(p_by);
  if p_name = 'holiday_greeting_settings_save' then
    if (p ->> 'points')::integer not between 0 and 1000 then raise exception 'Points: 0 to 1,000' using errcode = '22023'; end if;
    update holiday_greeting_settings set enabled = coalesce((p ->> 'enabled')::boolean, enabled), discount_bps = coalesce((p ->> 'discount_bps')::integer, discount_bps),
           max_discount_cents = coalesce((p ->> 'max_discount_cents')::bigint, max_discount_cents), valid_days = coalesce((p ->> 'valid_days')::integer, valid_days),
           updated_by = p_by, updated_at = now() where singleton;
    if nullif(p ->> 'points', '') is not null then
      update reward_actions set points = (p ->> 'points')::integer, enabled = true, updated_at = now() where code = 'holiday';
    end if;
  else
    select * into g from holiday_greetings where code = p ->> 'code' for update;
    if g.code is null then raise exception 'Holiday not found' using errcode = 'P0002'; end if;
    select min(d.on_date) into v_next from holiday_greeting_dates d where d.code = g.code and d.on_date >= app.today();
    if p_name = 'holiday_greeting_test' then
      -- a copy to the Admin who asks: no code is made and no points are given
      select u.email into v_email from users u where u.id = p_by;
      perform app.emit_event('marketing_greeting', 'marketing_campaign', gen_random_uuid(),
        app.greeting_payload(g, coalesce(v_next, app.today()), now(), false)
          || case when g.is_solemn then '{}'::jsonb else coalesce((select jsonb_build_object('has_points', a.points > 0, 'points_text', app.rewards_fmt_points(a.points) || ' points')
                                                             from reward_actions a where a.code = 'holiday' and a.enabled), '{}'::jsonb) end
          || jsonb_build_object('_to_email', v_email, '_to_name', coalesce((select nullif(split_part(btrim(u.full_name), ' ', 1), '') from users u where u.id = p_by), 'there')),
        'greeting_test:' || gen_random_uuid());
      return jsonb_build_object('ok', true, 'to', v_email);
    end if;
    if v_new is not null and v_new is distinct from v_next then
      if v_next is null or abs(v_new - v_next) > 7 then raise exception 'Move the day by 7 days at most' using errcode = '22023'; end if;
      if v_new < app.today() then raise exception 'That day is over' using errcode = '22023'; end if;
      update holiday_greeting_dates set on_date = v_new where code = g.code and on_date = v_next;
    end if;
    update holiday_greetings set enabled = coalesce((p ->> 'enabled')::boolean, enabled), greeting = coalesce(nullif(btrim(p ->> 'greeting'), ''), greeting),
           message = coalesce(nullif(btrim(p ->> 'message'), ''), message), updated_by = p_by, updated_at = now() where code = g.code;
  end if;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after) values (p_by, p_name, 'holiday_greetings', coalesce(g.code, 'settings'), p);
  return jsonb_build_object('ok', true);
end $$;

select pg_temp.patch_fn('app.door_pre5825(uuid, text, text, text, jsonb)'::regprocedure, $o$  if p_call = 'admin_do' and p_name = 'promo_calendar_save' then$o$,
$n$  if p_call = 'admin_do' and p_name in ('holiday_greeting_save', 'holiday_greeting_settings_save', 'holiday_greeting_test') then   -- 7769 (REQ-1406)
    perform app.door_begin(p_user, p_aal);
    return app.holiday_greetings_do(p_user, p_name, coalesce(p, '{}'::jsonb) - '_va');
  end if;
  if p_call = 'admin_do' and p_name = 'promo_calendar_save' then$n$);
select pg_temp.patch_fn('app.promo_calendar_list(uuid)'::regprocedure, $o$return jsonb_build_object('can_edit', app.user_is_admin(p_by),$o$,
  $n$return jsonb_build_object('can_edit', app.user_is_admin(p_by), 'greetings', app.holiday_greetings_list(),$n$);

-- ------------------------------------------------------------------ sending: before every other campaign, on its day
select pg_temp.patch_fn('app.job_marketing(timestamptz)'::regprocedure, $o$o.code not in ('marketing_weekly', 'marketing_new_vehicle')$o$,
  $n$o.code not in ('marketing_weekly', 'marketing_new_vehicle', 'marketing_new_vehicles', 'marketing_promo', 'marketing_greeting')$n$);
select pg_temp.patch_fn('app.job_marketing(timestamptz)'::regprocedure, $o$order by case when m.kind in ('new_vehicle', 'new_vehicles') then 0$o$,
  $n$order by case when m.kind = 'greeting' then -1 when m.kind in ('new_vehicle', 'new_vehicles') then 0$n$);
select pg_temp.patch_fn('app.job_marketing(timestamptz)'::regprocedure, $o$if not app.marketing_can_email(x.email) then$o$,
  $n$if not (case when x.kind = 'greeting' then app.greeting_may_email(x.email) else app.marketing_can_email(x.email) end) then$n$);
-- a greeting is for its day, so yesterday's campaign does not hold it back; the others still wait a day after it
select pg_temp.patch_fn('app.job_marketing(timestamptz)'::regprocedure, $o$      if exists (select 1 from marketing_campaign_sends y where y.email = x.email and y.status = 'queued'$o$,
  $n$      if x.kind <> 'greeting' and exists (select 1 from marketing_campaign_sends y where y.email = x.email and y.status = 'queued'$n$);
select pg_temp.patch_fn('app.job_marketing(timestamptz)'::regprocedure, $o$coalesce(nullif(x.first_name, ''), 'there')),$o$,
  $n$coalesce(nullif(x.first_name, ''), 'there'))
                            || case when x.kind = 'greeting' then app.greeting_gift(x.campaign_id, x.email) else '{}'::jsonb end,$n$);

-- the layer of notification_recipients that holds this rule has another name on the live database, so it is found by its text
do $$
declare
  v_text constant text := $o$if p_c.code in ('marketing_new_vehicles', 'marketing_promo')$o$;
  f regprocedure[] := array(select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'app'::regnamespace and p.proname like 'notification\_recipients%' and position(v_text in p.prosrc) > 0);
begin
  if cardinality(f) <> 1 then raise exception '7769: % layers of notification_recipients hold the promo rule, not one', cardinality(f); end if;
  perform pg_temp.patch_fn(f[1], v_text, $n$if p_c.code in ('marketing_new_vehicles', 'marketing_promo', 'marketing_greeting')$n$);
end $$;
-- between holidays nothing goes: that is no fault
select pg_temp.patch_fn('app.marketing_email_report(timestamptz)'::regprocedure, $o$when c.made_7d = 0 and c.sent_before > 0 then$o$,
  $n$when c.made_7d = 0 and c.sent_before > 0 and c.code <> 'marketing_greeting' then$n$);
select pg_temp.patch_fn('public.server_marketing_emails(uuid)'::regprocedure, $o$                                   when 'promo' then$o$,
  $n$                                   when 'greeting' then coalesce((select g.name from holiday_greetings g where g.code = m.greeting_code), 'Holiday') || ' greeting, ' || app.fmt_day(m.greeting_on)
                                   when 'promo' then$n$);

-- the points: not toward a tier, no sign of activity (or a greeting a month would keep every balance from lapsing), and
-- told in the greeting itself
select pg_temp.patch_fn('app.rewards_last_activity(uuid)'::regprocedure, $o$and points <> 0$o$, $n$and points <> 0 and action is distinct from 'holiday'$n$);
select pg_temp.patch_fn('app.rewards_points_12m(uuid)'::regprocedure, $o$and kind = 'earn' and points > 0$o$, $n$and kind = 'earn' and action is distinct from 'holiday' and points > 0$n$);
select pg_temp.patch_fn('app.rewards_ledger_notice()'::regprocedure, $o$coalesce(new.action, '') not like 'social\_%'$o$,
  $n$coalesce(new.action, '') not like 'social\_%' and new.action is distinct from 'holiday'$n$);

-- CATALOGUE 7769 START (generated by supabase/seed/gen-catalogue.mjs; do not edit by hand)
insert into notification_catalogue (code, audience, also_sent_to, category, is_digest, digest_slot, from_address, reply_to,
    subject, preheader, timing, trigger_text, replaces_template, link_path, variables, template_html, template_text) values
  ('marketing_greeting', 'renter', '{}'::text[], 'marketing', false, null, 'CarmaCars <hello@carmacars.ca>', 'contact@carmacars.ca', '{{greeting}}', '{{preheader_text}}', 'On each holiday, in the marketing hours', 'Holiday greeting (7769, REQ-1406, app.job_holiday_greetings): on the day of each holiday in Admin > Marketing > Promo calendar, Holiday greetings. Once per holiday to every address in the marketing audience, minus anyone unsubscribed, bounced or suppressed, with a car out or money owed, insurer renters and do-not-email bookings. With a small discount code and reward points; on a day of remembrance the words only.', null, '/cars', '[{"name":"company_address","type":"string","global":true},{"name":"discount_text","type":"string"},{"name":"ends_text","type":"string"},{"name":"first_name","type":"string"},{"name":"greeting","type":"string"},{"name":"has_offer","type":"boolean"},{"name":"has_points","type":"boolean"},{"name":"holiday_name","type":"string"},{"name":"instagram_url","type":"url","global":true},{"name":"message","type":"string"},{"name":"points_text","type":"string"},{"name":"preheader_text","type":"string"},{"name":"promo_code","type":"string"},{"name":"reply_time","type":"string","global":true},{"name":"tiktok_url","type":"url","global":true},{"name":"unsubscribe_url","type":"url"}]'::jsonb, 'templates/marketing_greeting.html', 'templates/marketing_greeting.txt')
on conflict (code) do update set
  audience = excluded.audience, also_sent_to = excluded.also_sent_to, category = excluded.category,
  is_digest = excluded.is_digest, digest_slot = excluded.digest_slot, from_address = excluded.from_address,
  reply_to = excluded.reply_to, subject = excluded.subject, preheader = excluded.preheader, timing = excluded.timing,
  trigger_text = excluded.trigger_text, replaces_template = excluded.replaces_template, link_path = excluded.link_path,
  variables = excluded.variables, template_html = excluded.template_html, template_text = excluded.template_text,
  in_catalogue = true, updated_at = now();
select app.notification_catalogue_refresh();
-- CATALOGUE 7769 END
update notification_catalogue set pref_type = (select p.pref_type from notification_catalogue p where p.code = 'marketing_promo'),
       emitted_by = 'app.job_holiday_greetings (7769), sent by app.job_marketing' where code = 'marketing_greeting';

revoke all on function app.greeting_may_email(text), app.greeting_payload(holiday_greetings, date, timestamptz, boolean), app.greeting_gift(uuid, text),
  app.job_holiday_greetings(timestamptz), app.holiday_greetings_list(), app.holiday_greetings_do(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function app.greeting_may_email(text), app.greeting_payload(holiday_greetings, date, timestamptz, boolean), app.greeting_gift(uuid, text),
  app.job_holiday_greetings(timestamptz), app.holiday_greetings_list(), app.holiday_greetings_do(uuid, text, jsonb) to service_role;

do $$
declare t text;
begin
  foreach t in array array['holiday_greetings', 'holiday_greeting_dates', 'holiday_greeting_settings'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy admin_all on %I for all to authenticated using (app.is_admin()) with check (app.is_admin())', t);
    execute format('revoke all on %I from public, anon, authenticated', t);
    execute format('grant all on %I to service_role', t);
  end loop;
  -- just before job_marketing (3,18,33,48), which queues what this opens
  if to_regclass('cron.job') is not null then
    perform cron.schedule('carmacars-holiday-greetings', '1,16,31,46 * * * *', $q$select app.job_holiday_greetings()$q$);
  end if;
end $$;

alter table marketing_campaigns
  add column greeting_code text references holiday_greetings (code),
  add column greeting_on date,
  drop constraint marketing_campaigns_kind_check,
  add constraint marketing_campaigns_kind_check check (kind in ('weekly', 'new_vehicle', 'new_vehicles', 'promo', 'greeting')),
  add constraint marketing_campaigns_greeting check ((kind = 'greeting') = (greeting_code is not null and greeting_on is not null));
create unique index marketing_campaigns_greeting_key on marketing_campaigns (greeting_code, greeting_on) where kind = 'greeting';
create unique index marketing_campaigns_greeting_day_key on marketing_campaigns (greeting_on) where kind = 'greeting';

-- every change of the words, the days and the gift is in the audit log (after the rows above, so they are not logged one by one)
create trigger audit_holiday_greetings after insert or update or delete on holiday_greetings for each row execute function app.audit_row();
create trigger audit_holiday_greeting_dates after insert or update or delete on holiday_greeting_dates for each row execute function app.audit_row();
create trigger audit_holiday_greeting_settings after insert or update or delete on holiday_greeting_settings for each row execute function app.audit_row();
