-- REQ-1529: messages to renters that were wrong or late. The owner: "do a full audit of all of the automated texts, emails, alerts."
--  1. a renter who asked to cancel their own request was told "We cannot fill this request"
--  2. "your rental has started" went out after the car was back (it was recorded late)
--  3. "Your tier: Gold ... 900 more points make you Gold": the tier given for a complete profile was also the next one to earn
--  4. "ends in 1 minutes"
--  5. the automatic answer on texts, WhatsApp and email read each message alone, so "Jan 9 to 11" forgot the car asked about a minute before
create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '7973: % does not hold the text once: %', p_fn, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;

-- ---------------------------------------------------------------- 1. closed because they asked
create or replace function app.renter_asked_to_close(p_note text) returns boolean language sql immutable set search_path = pg_catalog as $$
  select coalesce(p_note, '') ~* '(^\s*(the )?(renter|customer|client)( has)? (asked (us )?to (cancel|withdraw)|wants? to (cancel|withdraw)|cancel+ed|withdrew|changed (their|his|her) mind|no longer (needs?|wants?) )|(at|by) (the )?(renter|customer|client)(.s)? request|cancel+ed by (the )?(renter|customer|client))' $$;
revoke all on function app.renter_asked_to_close(text) from public, anon, authenticated;
grant execute on function app.renter_asked_to_close(text) to service_role;

select pg_temp.patch_fn('app.ntf_payload_base(text,app_events,jsonb)'::regprocedure,
  $q$    x := jsonb_build_object('decline_reason', coalesce(nullif(p ->> 'note', ''), 'The car is not available for these dates.'));$q$,
  $q$    x := case when app.renter_asked_to_close(p ->> 'note') then   -- 7973
           jsonb_build_object('closed_title', 'Your request is cancelled', 'has_decline_reason', false, 'decline_reason', '',
             'closed_line', format('You asked us to cancel your request for the %s. It is done, and nothing was charged.', coalesce(app.vehicle_name(b.vehicle_id), 'car')),
             'closed_text', format('your request for the %s is cancelled, as you asked. Nothing was charged. Need a car later?', coalesce(app.vehicle_name(b.vehicle_id), 'car')))
         else
           jsonb_build_object('closed_title', 'We cannot fill your request', 'has_decline_reason', true, 'decline_reason', coalesce(nullif(p ->> 'note', ''), 'The car is not available for these dates.'),
             'closed_line', format('Sorry, we are not able to offer the %s for your dates. Nothing was booked or charged.', coalesce(app.vehicle_name(b.vehicle_id), 'car')),
             'closed_text', format('we could not do the %s for those dates. Pick another car here:', coalesce(app.vehicle_name(b.vehicle_id), 'car'))) end;$q$);
update sms_templates set body = 'Hi {{first_name}}, {{closed_text}} {{link}} CarmaCars', updated_at = now() where code = 'renter_request_declined' and updated_by is null;

-- the subject comes from the catalogue, the body from the built email
update notification_catalogue set subject = '{{closed_title}} for {{pickup_date}}', preheader = 'Nothing was charged. Here is what you can do next.',
  trigger_text = 'Booking status changes from requested to declined. Staff choose a reason; it fills decline_reason. When the reason says the renter asked to cancel, the email says their request is cancelled as they asked (7973).',
  variables = variables || '[{"name": "closed_title", "type": "string"}, {"name": "closed_line", "type": "string"}, {"name": "has_decline_reason", "type": "boolean"}]'::jsonb
 where code = 'renter_request_declined';

-- ---------------------------------------------------------------- 2. over once the car is back
update notification_catalogue set over_when = 'return' where code in ('renter_trip_started', 'renter_rental_started');

-- ---------------------------------------------------------------- 3. the next tier is above the one they have
select pg_temp.patch_fn('app.rewards_state_pre3001(uuid)'::regprocedure, 'where x.active and x.code <> ''member'' and x.min_points > v_pts order by x.min_points limit 1;',
  'where x.active and x.code <> ''member'' and x.min_points > greatest(v_pts, coalesce(t.min_points, 0)) order by x.min_points limit 1;   -- 7973');
select pg_temp.patch_fn('app.rewards_notice_values(uuid)'::regprocedure, 'where x.active and x.code <> ''member'' and x.min_points > v_pts order by x.min_points limit 1;',
  'where x.active and x.code <> ''member'' and x.min_points > greatest(v_pts, coalesce((app.rewards_tier_of(p_renter)).min_points, 0)) order by x.min_points limit 1;   -- 7973');

-- ---------------------------------------------------------------- 4. the time left, in words
create or replace function app.time_left_words(p_left interval) returns text language sql immutable set search_path = pg_catalog as $$
  select case when p_left >= interval '2 hours' then floor(extract(epoch from p_left) / 3600)::integer || ' hours'
              when p_left >= interval '55 minutes' then 'about an hour' when p_left >= interval '10 minutes' then (round(extract(epoch from p_left) / 300) * 5)::integer || ' minutes'
              else 'a few minutes' end $$;
revoke all on function app.time_left_words(interval) from public, anon, authenticated;
grant execute on function app.time_left_words(interval) to service_role;
select pg_temp.patch_fn('app.notify_reminders_pre0970(timestamptz)'::regprocedure, $q$case when r.expires_at - p_now >= interval '2 hours'
                                                                  then floor(extract(epoch from (r.expires_at - p_now)) / 3600)::integer || ' hours'
                                                                  else greatest(ceil(extract(epoch from (r.expires_at - p_now)) / 60), 1)::integer || ' minutes' end$q$,
  'app.time_left_words(r.expires_at - p_now)');
select pg_temp.patch_fn('app.ntf_payload_base(text,app_events,jsonb)'::regprocedure, $q$coalesce(p ->> 'time_left',
           greatest(round(extract(epoch from (b.offer_expires_at - now())) / 3600), 1) || ' hours')$q$, $q$coalesce(p ->> 'time_left', app.time_left_words(b.offer_expires_at - now()))$q$);
-- a reminder with less than ten minutes left is no reminder
select pg_temp.patch_fn('app.notify_reminders_pre0970(timestamptz)'::regprocedure, 'if p_now >= r.expires_at - v_lead then', 'if p_now >= r.expires_at - v_lead and p_now < r.expires_at - interval ''10 minutes'' then   -- 7973');

-- ---------------------------------------------------------------- 5. what was said before on the same channel
create or replace function public.server_channel_history(p jsonb) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with r as (select a.created_at at, a.question q, case when a.status in ('sent', 'queued') then a.answer end a from auto_replies a
              where a.channel = p ->> 'channel' and a.sender = left(btrim(coalesce(p ->> 'sender', '')), 200) and a.created_at > now() - interval '3 days'
              order by a.created_at desc limit 8)
  select coalesce(jsonb_agg(jsonb_build_object('sender', t.who, 'body', left(t.body, 1000)) order by r.at, t.n), '[]'::jsonb)
    from r cross join lateral (values (1, 'visitor', r.q), (2, 'ai', r.a)) t(n, who, body) where nullif(btrim(t.body), '') is not null $$;
revoke all on function public.server_channel_history(jsonb) from public, anon, authenticated;
grant execute on function public.server_channel_history(jsonb) to service_role;
