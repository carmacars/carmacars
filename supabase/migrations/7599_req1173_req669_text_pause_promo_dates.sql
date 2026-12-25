-- 7599 (REQ-1173, REQ-1145, REQ-669; tests: 99_req556_manager_invite_door.sql, 99_phone_gate.sql, 99_r50_heal.sql).
-- REQ-1173: Quo refused every text on Dec 24 (no prepaid credits), and the reply channel page still showed Text as connected, while
--   a customer's text whose automatic answer only waited in the queue counted as answered. Now, while Quo is paused:
--   1. app.reply_channel_matrix shows Text as not connected and names what is missing.
--   2. app.lead_unanswered (the 10 minute alert to a person) does not count a text that only waits in the queue as an answer.
-- REQ-669:
--   3. The promo email wrote every name in small letters ("our christmas day offer is on"). A holiday or an event keeps its
--      capitals; a sale stays "our holiday sale offer".
--   4. Eleven GTA events had no promo dates and nobody was told to enter them: the To do lists a promo only once its email day is
--      known. An event without dates now joins that To do 120 days before the month it is usually held in.
-- SCHEMA_MARKER 7599. No applied migration is edited: functions are patched from their own definition.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7599: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1. the matrix
select pg_temp.patch_fn('app.reply_channel_matrix(timestamptz)'::regprocedure,
  $o$when 'instagram' then v_meta else true end,$o$,
  $n$when 'instagram' then v_meta when 'sms' then not app.quo_paused(p_now) else true end,$n$);
select pg_temp.patch_fn('app.reply_channel_matrix(timestamptz)'::regprocedure,
  $o$'missing', case when$o$,
  $n$'missing', case when c.ch = 'sms' and app.quo_paused(p_now) then 'Quo refuses every text, usually because its prepaid credits ran out (Quo, Settings, Billing)' when$n$);

-- 2. who is still waiting
select pg_temp.patch_fn('app.lead_unanswered(timestamptz, integer)'::regprocedure,
  $o$and o.status in ('queued', 'sending', 'sent'))$o$,
  $n$and (o.status in ('sending', 'sent') or (o.status = 'queued' and not app.quo_paused(p_now))))$n$);

-- 3. the promo email's words
select pg_temp.patch_fn('app.promo_go(promo_calendar, timestamptz)'::regprocedure,
  $o$'our ' || lower(p.name) || ' offer is on.$o$,
  $n$'our ' || case when p.kind = 'sale' then lower(p.name) else p.name end || ' offer is on.$n$);

-- 4. the next time an event's usual month starts (this month counts); null when the text names no month ("through the year")
create function app.event_month_next(p_months text, p_today date) returns date
language sql immutable set search_path = pg_catalog as $$
  select case when d < date_trunc('month', p_today)::date then (d + interval '1 year')::date else d end
    from (select make_date(extract(year from p_today)::integer,
            array_position(array['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
                           substring(p_months from '(January|February|March|April|May|June|July|August|September|October|November|December)')), 1) d) x
$$;
revoke all on function app.event_month_next(text, date) from public, anon, authenticated;
grant execute on function app.event_month_next(text, date) to service_role;
select pg_temp.patch_fn('app.job_promo_calendar(timestamptz)'::regprocedure,
  $o$and (c.kind = 'sale' or $o$,
  $n$and (c.kind = 'sale'
          or (c.kind = 'event' and st ->> 'starts_on' is null
              and (select app.event_month_next(e.usual_months, v_today) from seo_events e where e.slug = c.event_slug) <= v_today + 120)
          or $n$);
