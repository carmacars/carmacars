-- 8041 (REQ-1534, REQ-1542, the owner Jan 1 2027: "make sure this gets automated in the future for all holidays that are major").
-- On each of the ten holidays he approved the words for (REQ-1543), the holiday job greets every current owner and active staff member once:
--   1. An owner with a WhatsApp group (owners.whatsapp_group_name, its exact name) is greeted there, in the approved words, by the poster that
--      already posts in the partners' groups. Staff get the holiday email: the same words, never a code. An
--      owner without a group gets that email only once holiday_greeting_settings.email_owners is on (off: the owner has not agreed to it yet).
--   2. The holiday points (7978) are named only to somebody who has them.
--   3. None of them is in that day's renter greeting, which carries a code.
--   4. A post that did not go by an hour before the email hours end (WhatsApp unlinked, no group of that name) becomes the email the same day.
--      After the day nothing goes.
-- Nothing is sent by this migration: only the job sends, in the marketing hours of a holiday. Every owner starts without a group name.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '8041: the text to change is not in % once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

update notification_catalogue set trigger_text = trigger_text || ' Active staff (and, once switched on, owners without a WhatsApp group) get the approved words and their points, never a code, on the ten holidays of REQ-1534.'
 where code = 'marketing_greeting';

-- ------------------------------------------------------------------ 1. the words, apart from the renter's: a sale written into those never reaches an owner
alter table holiday_greetings add column team_message text check (length(btrim(team_message)) between 10 and 400);
comment on column holiday_greetings.team_message is 'REQ-1534 (8041): the approved words to owners and staff. Empty: they are not greeted on this day.';
-- the words are written by the same kind of lock as the column: no update runs while the table is locked
alter table holiday_greetings alter column team_message type text using case code
  when 'new_year' then 'Happy New Year! 🎉 A new year is like a full tank: what matters is where you take it. Wishing you and your family a year of good health and open roads.'
  when 'eid_al_fitr' then 'Eid Mubarak! 🌙 After a month of discipline, may the road ahead be smooth. Wishing you and your family a joyful Eid.'
  when 'family_day' then 'Happy Family Day! The best seats in any car are filled with the people you love. Enjoy the day together.'
  when 'good_friday' then 'Wishing you a peaceful Good Friday. Some days are for slowing down and taking the scenic route.'
  when 'easter' then 'Happy Easter! 🐣 Spring is nature''s fresh start, no jump cables needed. Wishing you and your family a bright day.'
  when 'eid_al_adha' then 'Eid Mubarak! 🌙 What we give with an open heart always finds its way back. Wishing you and your family a blessed Eid.'
  when 'canada_day' then 'Happy Canada Day! 🇨🇦 A big country is a good excuse for a long drive. Enjoy the day and the fireworks.'
  when 'labour_day' then 'Happy Labour Day! Even the hardest working engine needs to cool down. Enjoy the day off.'
  when 'thanksgiving' then 'Happy Thanksgiving! 🍂 Gratitude is the one thing that gets better mileage the more you use it. We''re thankful for you.'
  when 'christmas' then 'Merry Christmas! 🎄 The best gifts don''t fit in a trunk. Wishing you and your family a warm and peaceful day.'
end;

-- ------------------------------------------------------------------ 2. the group of an owner, and a message to a group in the WhatsApp queue
alter table owners add column whatsapp_group_name text check (length(btrim(whatsapp_group_name)) between 1 and 100);
comment on column owners.whatsapp_group_name is 'REQ-1534 (8041): the exact name of this owner''s own WhatsApp group with us (the CarmaCars number is in it). Empty: greeted by email.';
select pg_temp.patch_fn('app.api_fields(text)'::regprocedure, $o$'notify_channel', 'signing_officer_name'$o$, $n$'notify_channel', 'whatsapp_group_name', 'signing_officer_name'$n$);

alter table agent_wa_outbox alter column to_phone drop not null, add column to_group text,
  add constraint agent_wa_outbox_one_place check (num_nonnulls(to_phone, to_group) = 1);
comment on column agent_wa_outbox.to_group is 'REQ-1534 (8041): a holiday greeting to an owner''s group (ref greet:holiday:day:people). Handed to the poster by server_partner_wa_pending.';
select pg_temp.patch_fn('app.agent_wa_pending(timestamptz)'::regprocedure, $o$from agent_wa_outbox x where x.sent_at is null$o$, $n$from agent_wa_outbox x where x.to_phone is not null and x.sent_at is null$n$);
select pg_temp.patch_fn('app.agent_activity(uuid,jsonb)'::regprocedure, $o$where k.phone = w.to_phone limit 1), 'an Admin')$o$, $n$where k.phone = w.to_phone limit 1), w.to_group, 'an Admin')$n$);
-- a greeting of today is not old news when the number is linked again
select pg_temp.patch_fn('public.server_wa_relay_linked(boolean, timestamptz)'::regprocedure, $o$and failed_at is null and created_at < p_new_link_at$o$,
  $n$and failed_at is null and to_group is null and created_at < p_new_link_at$n$);

-- the greetings the poster may post now: only on their day, until 75 minutes before the email hours end (the job turns the rest into emails 15
-- minutes later), and at most 8 an hour, so a question to a partner never waits behind them (the poster takes 12 an hour)
create function app.greeting_wa_pending(p_now timestamptz) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'group', q.to_group, 'text', q.body, 'quiet', true) order by q.created_at, q.ref), '[]'::jsonb)
    from (select o.* from agent_wa_outbox o join holiday_greetings h on h.code = split_part(o.ref, ':', 2) and h.enabled
           where o.to_group is not null and o.ref like 'greet:%' and o.sent_at is null and o.failed_at is null and o.next_try_at <= p_now
             and split_part(o.ref, ':', 3) = app.local_date(p_now)::text
             and (p_now at time zone 'America/Toronto')::time < (app.settings(app.local_date(p_now))).notify_marketing_until - interval '75 minutes'
             and (select s.enabled from holiday_greeting_settings s)
           order by o.created_at, o.ref
           limit least(3, greatest(0, 8 - (select count(*) from agent_wa_outbox x where x.to_group is not null and x.sent_at > p_now - interval '1 hour')))) q
$$;
select pg_temp.patch_fn('public.server_partner_wa_pending()'::regprocedure, $o$order by q.created_at), '[]'::jsonb)$o$, $n$order by q.created_at), '[]'::jsonb) || app.greeting_wa_pending(now())$n$);
select pg_temp.patch_fn('public.server_partner_wa_done(uuid, boolean, text, text, text)'::regprocedure, $o$begin
  if p_ok then$o$, $n$begin
  -- 8041: a greeting in an owner's group; one that failed 3 times becomes an email
  update agent_wa_outbox set sent_at = case when p_ok then now() end, tries = tries + 1, last_error = case when not p_ok then left(coalesce(p_error, 'not sent'), 200) end,
         next_try_at = now() + interval '5 minutes', failed_at = case when p_ok then null when tries + 1 >= 3 then coalesce(failed_at, now()) else failed_at end
   where id = p_id and to_group is not null and sent_at is null;
  if found then return; end if;
  if p_ok then$n$);

-- ------------------------------------------------------------------ 3. who is greeted, and how
alter table holiday_greeting_settings add column email_owners boolean not null default false;
comment on column holiday_greeting_settings.email_owners is 'REQ-1534 (8041): owners without a WhatsApp group get the holiday greeting by email. Off until the owner of the business agrees.';

-- the same people as the holiday points (app.holiday_team_points), and an owner without a sign-in. One row a person.
create function app.holiday_team_people(p_code text, p_on date)
returns table (person text, user_id uuid, email text, first_name text, group_name text, points integer, is_owner boolean)
language sql stable security definer set search_path = public, app, pg_temp as $$
  with own as (
    select distinct on (coalesce(u.id, w.id)) coalesce(u.id, w.id) as id, u.id as uid, coalesce(u.email, w.email) as mail,
           coalesce(nullif(btrim(w.first_name), ''), case when w.owner_type::text = 'individual' then split_part(btrim(coalesce(u.full_name, w.legal_name)), ' ', 1) end) as first,
           nullif(btrim(w.whatsapp_group_name), '') as grp, true as own
      from owners w left join users u on u.id = w.user_id
     where w.kind = 'program' and w.status in ('lead', 'active') and not w.is_test and exists (select 1 from vehicles v where v.owner_id = w.id)
       and (u.id is null or (not u.is_test and u.status <> 'closed' and not app.user_is_admin(u.id)))
     order by coalesce(u.id, w.id), nullif(btrim(w.whatsapp_group_name), '') nulls last, w.created_at
  ), team as (
    select * from own
    union all
    select u.id, u.id, u.email, split_part(btrim(u.full_name), ' ', 1), null, false from users u
     where not u.is_test and app.staff_is_member(u.id) and not exists (select 1 from own o where o.uid = u.id)
  )
  select t.id::text, t.uid, lower(nullif(btrim(t.mail), '')), coalesce(nullif(t.first, ''), 'there'), t.grp,
         coalesce((select sum(l.points)::integer from renters r join reward_ledger l on l.source_key = 'holiday:' || p_code || ':' || p_on || ':' || r.id
                    where r.user_id = t.uid and l.points > 0), 0), t.own
    from team t
$$;

-- one greeting a person a holiday; the job calls it every 15 minutes of the day's hours, and a second call greets nobody twice
create function app.holiday_team_greet(p_code text, p_on date, p_now timestamptz) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  g holiday_greetings;
  v_until time := (app.settings(p_on)).notify_marketing_until;
  v_time time := (p_now at time zone 'America/Toronto')::time;
  v_pre text := 'greet:' || p_code || ':' || p_on || ':';
  v_mail text := 'greeting_team:' || p_code || ':' || p_on || ':';
  v_title text;
  x record;
  w agent_wa_outbox;
  n integer := 0;
begin
  select * into g from holiday_greetings where code = p_code;
  if g.team_message is null or not g.enabled then return 0; end if;
  -- a holiday moved after its greeting went, or a second holiday moved onto this day: one greeting
  if exists (select 1 from marketing_campaigns m where m.kind = 'greeting'
              and (m.greeting_on = p_on and m.greeting_code <> p_code or m.greeting_code = p_code and m.greeting_on <> p_on and m.greeting_on > p_on - 20)) then return 0; end if;
  perform pg_advisory_xact_lock(hashtextextended('holiday_team_greet', 0));

  -- the groups: one post a group, also when two owners share it
  if v_time < v_until - interval '75 minutes' then
    insert into agent_wa_outbox (to_group, body, ref, created_at, next_try_at)
    select min(p.group_name), g.team_message || case when min(p.points) > 0 then E'\n\nWe added ' || app.rewards_fmt_points(min(p.points)) || ' points to your CarmaCars account.' else '' end,
           v_pre || string_agg(p.person, ',' order by p.person), p_now, p_now
      from app.holiday_team_people(p_code, p_on) p
     where p.group_name is not null
       and not exists (select 1 from agent_wa_outbox o where o.ref like v_pre || '%' and position(p.person in o.ref) > 0)
       and not exists (select 1 from app_events e where e.dedupe_key = v_mail || p.email)
     group by lower(p.group_name);
    get diagnostics n = row_count;
  end if;

  -- the email: no group, or the post did not go
  v_title := case when g.team_message like '%!%' then split_part(g.team_message, '!', 1) else g.name end;
  for x in select * from app.holiday_team_people(p_code, p_on) loop
    select * into w from agent_wa_outbox o where o.ref like v_pre || '%' and position(x.person in o.ref) > 0 order by o.sent_at nulls last limit 1;
    if x.is_owner and w.id is null and x.group_name is null and not coalesce((select hs.email_owners from holiday_greeting_settings hs limit 1), false) then continue; end if;
    if w.sent_at is not null or (w.id is not null and w.failed_at is null and v_time < v_until - interval '1 hour') then continue; end if;
    if w.id is not null and w.failed_at is null then
      update agent_wa_outbox set failed_at = p_now, last_error = coalesce(last_error, 'WhatsApp did not take it in time') || ': emailed' where id = w.id;
    end if;
    if x.email is null or app.email_suppressed(x.email, true) or app.is_test_email(x.email) or exists (select 1 from app_events e where e.dedupe_key = v_mail || x.email) then continue; end if;
    perform app.emit_event('marketing_greeting', 'marketing_campaign', gen_random_uuid(), jsonb_build_object(
      'holiday_name', g.name, 'greeting', v_title,
      -- after "Hi" and the name: the same words without the title
      'message', (select lower(left(m, 1)) || substr(m, 2) from (select case when g.team_message like '%!%' then regexp_replace(substr(g.team_message, strpos(g.team_message, '!') + 1), '^[^A-Za-z]+', '') else g.team_message end as m) s),
      'preheader_text', 'From all of us at CarmaCars.', 'has_offer', false, 'promo_code', '', 'discount_text', '', 'ends_text', '',
      'has_points', x.points > 0, 'points_text', case when x.points > 0 then app.rewards_fmt_points(x.points) || ' points' else '' end,
      '_to_email', x.email, '_to_name', x.first_name), v_mail || x.email);
    n := n + 1;
  end loop;
  return n;
end $$;

select pg_temp.patch_fn('app.job_holiday_greetings(timestamptz)'::regprocedure,
  $o$  -- one greeting a day, and one a holiday (a day moved after its email went does not send again)$o$,
  $n$  begin
    perform app.holiday_team_greet(g.code, v_today, p_now);   -- 8041 (REQ-1534): owners and staff, after their points
  exception when others then
    raise warning '8041: owners and staff not greeted: %', sqlerrm;   -- the renters' greeting still goes
  end;
  -- one greeting a day, and one a holiday (a day moved after its email went does not send again)$n$);
-- an owner or staff member who also rents has their own greeting that day, never the one with a code
select pg_temp.patch_fn('app.job_holiday_greetings(timestamptz)'::regprocedure,
  $o$from marketing_contacts m where app.greeting_may_email(m.email);$o$,
  $n$from marketing_contacts m where app.greeting_may_email(m.email)
     and not (g.team_message is not null and exists (select 1 from app.holiday_team_people(g.code, v_today) t where (t.email = m.email or t.user_id = m.user_id)
                       and (not t.is_owner or t.group_name is not null or coalesce((select hs.email_owners from holiday_greeting_settings hs limit 1), false))));$n$);


revoke all on function app.greeting_wa_pending(timestamptz), app.holiday_team_people(text, date), app.holiday_team_greet(text, date, timestamptz) from public, anon, authenticated;
grant execute on function app.greeting_wa_pending(timestamptz), app.holiday_team_people(text, date), app.holiday_team_greet(text, date, timestamptz) to service_role;
