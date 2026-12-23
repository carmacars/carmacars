-- 7429_req1247_alerts_joined_by_person.sql
-- REQ-1247 (Abbas Dec 16): "alerts should be combined by person". 7353 joined alerts about the same record only (one chat, one
-- lead), so a person who browsed, wrote in the chat and asked for a car was still three cards. Each alert of the feed now says
-- who it is about in every way we know them: app.alert_who gives the marks of a visitor, a chat, an unfinished form, a lead, a
-- booking (and its changes and extensions), a renter or a phone conversation. Two alerts that share a mark are one person
-- (web/src/features/alerts/person.ts groupPerson). A mark is a hash,
-- and the website drops the marks once it has joined the cards: they never reach a browser.
create function app.alert_who(p_entity text, p_id uuid) returns text[]
language sql stable security definer set search_path = public, app, pg_temp as $$
  with src as (
    -- (visitor, renter, email, phone) of the record itself
    select p_id visitor_id, null::uuid renter_id, null::text email, null::text phone where p_entity = 'visitor'
    union all select c.visitor_id, c.renter_id, c.email, c.phone from chat_conversations c where p_entity = 'chat_conversation' and c.id = p_id
    union all select c.visitor_id, c.renter_id, c.email, c.phone from contact_captures c where p_entity = 'contact_capture' and c.id = p_id
    union all select null, null, l.email, l.phone from leads l where p_entity = 'lead' and l.id = p_id
    union all select t.visitor_id, t.renter_id, null, t.number from phone_threads t where p_entity = 'phone_thread' and t.id = p_id
    union all select null, p_id, null, null where p_entity = 'renter'
    union all select null, b.renter_id, null, null from bookings b where p_entity = 'booking' and b.id = p_id
    union all select null, b.renter_id, null, null from booking_change_requests q join bookings b on b.id = q.booking_id where p_entity = 'booking_change_request' and q.id = p_id
    union all select null, b.renter_id, null, null from booking_extensions q join bookings b on b.id = q.booking_id where p_entity = 'booking_extension' and q.id = p_id
  ), seen as (
    -- the browser's own visits and forms name the person behind a visitor
    select v.renter_id, lower(btrim(v.known_email)) email, null::text phone from src s cross join lateral
      (select x.renter_id, x.known_email from visitor_sessions x where x.visitor_id = s.visitor_id order by x.started_at desc limit 20) v
    union all select v.renter_id, lower(btrim(v.email)), app.phone_e164(v.phone) from src s cross join lateral
      (select x.renter_id, x.email, x.phone from contact_captures x where x.visitor_id = s.visitor_id limit 20) v
  ), browser as (
    -- a browser that named two people (a partner's desk, a family computer) says nothing about who this is
    select count(distinct nullif(email, '')) < 2 and count(distinct phone) < 2 and count(distinct renter_id) < 2 as one_person from seen
  ), more as (
    select case when p_entity = 'visitor' or b.one_person then s.visitor_id end visitor_id, s.renter_id, s.email, s.phone from src s, browser b
    union all select null, e.renter_id, e.email, e.phone from seen e, browser b where b.one_person
  ), people as (
    select * from more
    union all select null, null, r.email, r.mobile from renters r where r.id in (select renter_id from more)
  )
  select array_agg(distinct md5(k)) from people p cross join lateral
    (values ('v:' || p.visitor_id::text), ('r:' || p.renter_id::text), ('e:' || nullif(lower(btrim(p.email)), '')),
            ('p:' || nullif(app.phone_e164(p.phone), app.phone_e164(app.phone_our_number())))) m(k)
   where k is not null
$$;
comment on function app.alert_who(text, uuid) is 'REQ-1247 (7429): the hashed marks (browser, renter, email, phone) of the person an alert is about; null when it is about nobody.';
revoke all on function app.alert_who(text, uuid) from public, anon, authenticated;
grant execute on function app.alert_who(text, uuid) to service_role;

do $$
declare
  f regprocedure := 'app.server_alert_feed(uuid, integer, text)'::regprocedure;
  d text := pg_get_functiondef(f);
  o text := '''entity'', n.entity, ''entity_id'', n.entity_id,';
begin
  if position(o in d) = 0 then raise exception '7429: the text to change was not found in %', f; end if;
  execute replace(d, o, o || ' ''who'', app.alert_who(n.entity, n.entity_id),');
end $$;
