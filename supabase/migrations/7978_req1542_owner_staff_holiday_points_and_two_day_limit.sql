-- 7978 (REQ-1542, REQ-1543, REQ-1544, the owner Jan 1 2027). "mention like points to their account, like for rewards for
-- renters and staff and owners" and "don't send 2 emails in 2 days".
--   1. The renter holiday emails take the lines he approved, and Good Friday joins the holidays (REQ-1543).
--   2. On the holidays owners and staff are greeted, each gets the same holiday points as a renter, on a rewards account under
--      their own login, once per person per holiday (REQ-1542). get_renter_rewards says the day they were last given, so the
--      greeting sent by hand or by a task names points only to somebody who has them.
--   3. No address gets two marketing emails within two days (REQ-1544). Booking, payment and pickup emails are not marketing.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7978: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ------------------------------------------------------------------ 1. the words
insert into holiday_greetings (code, name, greeting, message, is_solemn, sort) values
  ('good_friday', 'Good Friday', 'Good Friday', 'wishing you a peaceful Good Friday.', false, 9);   -- before Passover and Vaisakhi: a shared day is Good Friday's
insert into holiday_greeting_dates (code, on_date)
select 'good_friday', d from unnest('{2027-03-26,2028-04-14,2029-03-30,2030-04-19,2031-04-11,2032-03-26,2033-04-15,2034-04-07,2035-03-23,2036-04-11}'::date[]) d;

update holiday_greetings h set message = v.message, updated_at = now() from (values
  ('new_year', 'a new year is like a full tank: what matters is where you take it. Wishing you and your family a year of good health and open roads.'),
  ('eid_al_fitr', 'after a month of discipline, may the road ahead be smooth. Wishing you and your family a joyful Eid.'),
  ('family_day', 'the best seats in any car are filled with the people you love. Enjoy the day together.'),
  ('good_friday', 'wishing you a peaceful Good Friday. Some days are for slowing down and taking the scenic route.'),
  ('easter', 'spring is nature''s fresh start, no jump cables needed. Wishing you and your family a bright day.'),
  ('eid_al_adha', 'what we give with an open heart always finds its way back. Wishing you and your family a blessed Eid.'),
  ('canada_day', 'a big country is a good excuse for a long drive. Enjoy the day and the fireworks.'),
  ('labour_day', 'even the hardest working engine needs to cool down. Enjoy the day off.'),
  ('thanksgiving', 'gratitude is the one thing that gets better mileage the more you use it. We''re thankful for you.'),
  ('christmas', 'the best gifts don''t fit in a trunk. Wishing you and your family a warm and peaceful day.')
) v(code, message) where h.code = v.code;

-- ------------------------------------------------------------------ 2. the points of owners and staff
-- the holidays owners and staff are greeted on (the texts he approved)
create function app.holiday_team_day(p_code text) returns boolean language sql immutable as $$
  select p_code in ('new_year', 'eid_al_fitr', 'family_day', 'good_friday', 'easter', 'eid_al_adha', 'canada_day', 'labour_day', 'thanksgiving', 'christmas')
$$;

-- current owners in the program and active staff; Admins (the two partners and the agents) are not given points
create function app.holiday_team_points(p_code text, p_on date) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  g holiday_greetings;
  x record;
  v_renter uuid;
  n integer := 0;
begin
  select * into g from holiday_greetings where code = p_code;
  if g.code is null or g.is_solemn or not app.holiday_team_day(p_code) then return 0; end if;
  for x in
    select u.id, coalesce(nullif(btrim(u.full_name), ''), o.legal_name) as name, u.email, coalesce(u.phone, o.phone) as phone
      from users u
      left join lateral (select w.legal_name, w.phone from owners w where w.user_id = u.id and w.kind = 'program'
                            and w.status in ('lead', 'active') and not w.is_test
                            and exists (select 1 from vehicles v where v.owner_id = w.id) order by w.created_at limit 1) o on true
     where not u.is_test and u.status <> 'closed' and not app.user_is_admin(u.id) and (o.legal_name is not null or app.staff_is_member(u.id))
  loop
    begin
      select r.id into v_renter from renters r where r.user_id = x.id and r.merged_into is null
       order by r.is_owner_account, r.created_at limit 1;
      if v_renter is null then
        insert into renters (user_id, legal_name, email, mobile) values (x.id, coalesce(x.name, x.email), x.email, x.phone)
        returning id into v_renter;
      else
        -- a record made only for an owner's own bookings shows no Rewards page: open it, so the points can be seen and used
        update renters set is_owner_account = false where id = v_renter and is_owner_account;
      end if;
      if app.rewards_notice_renter_ok(v_renter) and app.rewards_award(v_renter, 'holiday', 'holiday:' || g.code || ':' || p_on || ':' || v_renter,
           null, null, g.name || ': a gift from CarmaCars') > 0 then
        n := n + 1;
      end if;
    exception when others then
      raise warning '7978: holiday points not given to user %: %', x.id, sqlerrm;   -- one person's record never stops the rest
    end;
  end loop;
  return n;
end $$;

select pg_temp.patch_fn('app.job_holiday_greetings(timestamptz)'::regprocedure,
  $o$  if g.code is null then return 'no holiday today'; end if;$o$,
  $n$  if g.code is null then return 'no holiday today'; end if;
  perform app.holiday_team_points(g.code, v_today);   -- 7978 (REQ-1542): before any greeting goes; a second run gives nothing$n$);

select pg_temp.patch_fn('app.comms_renter_rewards(uuid, jsonb)'::regprocedure,
  $o$'instant_book', app.instant_book_check(v_r));$o$,
  $n$'instant_book', app.instant_book_check(v_r),
    'holiday_points_on', (select max(app.local_date(l.created_at)) from reward_ledger l where l.renter_id = v_r and l.action = 'holiday' and l.points > 0));$n$);

-- an owner or staff member who also rents already has the day's points when the email is made: it still says so
select pg_temp.patch_fn('app.greeting_gift(uuid, text)'::regprocedure,
  $o$  return jsonb_build_object('has_points', v_pts > 0,$o$,
  $n$  if v_renter is not null and v_pts = 0 then   -- 7978
    select l.points into v_pts from reward_ledger l where l.source_key = 'holiday:' || g.code || ':' || m.greeting_on || ':' || v_renter;
    v_pts := coalesce(v_pts, 0);
  end if;
  return jsonb_build_object('has_points', v_pts > 0,$n$);

-- a staff member who never booked is not a customer because of the record made for their points
select pg_temp.patch_fn('app.marketing_audience_refresh(timestamptz)'::regprocedure,
  $o$     where coalesce(u.status, 'active') <> 'closed'$o$,
  $n$     where coalesce(u.status, 'active') <> 'closed'
       and not (exists (select 1 from user_roles ur where ur.user_id = r.user_id and ur.role::text in ('admin', 'va', 'field'))
                and not exists (select 1 from bookings b where b.renter_id = r.id))$n$);

-- ------------------------------------------------------------------ 3. two days between marketing emails

create index notification_outbox_marketing_lower_idx on notification_outbox (lower(to_address), created_at) where category = 'marketing';

create function app.marketing_emailed_since(p_email text, p_since timestamptz) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from notification_outbox o where o.category = 'marketing' and lower(o.to_address) = lower(btrim(p_email))
                   and o.created_at > p_since and o.status not in ('skipped', 'suppressed', 'failed', 'merged'))
$$;

-- a campaign waits its turn (a greeting whose day passes while it waits is skipped, as before)
select pg_temp.patch_fn('app.job_marketing(timestamptz)'::regprocedure,
  $o$if x.kind <> 'greeting' and exists (select 1 from marketing_campaign_sends y where y.email = x.email and y.status = 'queued' and y.queued_at > p_now - interval '20 hours') then$o$,
  $n$if exists (select 1 from marketing_campaign_sends y where y.email = x.email and y.status = 'queued' and y.queued_at > p_now - interval '48 hours' and y.queued_at <= p_now)
         or app.marketing_emailed_since(x.email, p_now - interval '48 hours') then$n$);

-- every other marketing email (rewards, come back, reviews) is checked when it is about to be sent, and waits when one went
-- to that address in the two days before. Admins are left out: their tests.
-- The follow-up to somebody who asked for a car does not wait. A code's ending warning is skipped, never sent late.
select pg_temp.patch_fn('app.outbox_claim_0018(integer, timestamptz)'::regprocedure,
  $o$    elsif (not app.cf_email_available(p_now)$o$,
  $n$    elsif r.category = 'marketing' and r.audience = 'renter'
          and r.code not in ('sales_form_follow_up', 'renter_recovery_request')   -- answers to somebody who asked for a car
          and exists (select 1 from notification_outbox y
              where y.category = 'marketing' and lower(y.to_address) = lower(r.to_address) and y.id <> r.id and y.status in ('sent', 'sending')
                and coalesce(y.sent_at, y.locked_at) > p_now - interval '48 hours')
          and not exists (select 1 from users u where lower(u.email) = lower(r.to_address) and app.user_is_admin(u.id)) then
      -- a code's ending warning is no use late: it is dropped, the rest wait
      update notification_outbox o set status = case when r.code like 'renter_promo_expiry%' then 'skipped' else 'delayed' end,
             status_reason = 'another marketing email in the last 2 days',
             send_after = case when r.code like 'renter_promo_expiry%' then o.send_after else p_now + interval '12 hours' end where o.id = r.id;
    elsif (not app.cf_email_available(p_now)$n$);

revoke all on function app.holiday_team_day(text), app.holiday_team_points(text, date), app.marketing_emailed_since(text, timestamptz) from public, anon, authenticated;
grant execute on function app.holiday_team_day(text), app.holiday_team_points(text, date), app.marketing_emailed_since(text, timestamptz) to service_role;
