-- REQ-805 (staff bug list, Dec 6): the lead page (/admin/sales-leads/<id>, /staff/sales-leads/<id>) took 4 to 9 s.
-- Cause, measured on a local database with production-sized tables (300 000 calls and texts, 100 000 chats): lead_context
-- reads app.person_phone and app.person_sessions, and both put app.pk_uuids(k, 'leads') and app.pk_texts(...) inside one
-- OR over every row, so the database ran the jsonb parse once per row of phone_activity (2.8 s) and of chat_conversations.
-- No row changes: the same rows come back, found by the existing indexes (lead, renter, thread, chat) after the person's
-- keys are read once. Two expression indexes serve the two lower(email) lookups that had none.
-- No applied migration is edited: both functions are replaced with the same signature and result.

create or replace function app.person_sessions(k jsonb, p_days integer default 365) returns setof visitor_sessions
language sql stable security definer set search_path = public, app as $$
  with p as materialized (
    select (k ->> 'renter_id')::uuid as renter, (k ->> 'user_id')::uuid as uid,
           app.pk_uuids(k, 'leads') as leads, app.pk_texts(k, 'emails') as emails)
  select s.* from visitor_sessions s
   where s.started_at > now() - make_interval(days => p_days)
     and s.id in (
           select x.id from visitor_sessions x, p where p.renter is not null and x.renter_id = p.renter
           union
           select x.id from visitor_sessions x, p where p.uid is not null and x.user_id = p.uid
           union
           select x.id from visitor_sessions x, p where lower(x.known_email) = any (p.emails)
           union
           select x.id from visitor_sessions x
            where x.visitor_id in (select c.visitor_id from chat_conversations c, p
                                    where c.visitor_id is not null
                                      and (c.lead_id = any (p.leads) or (p.renter is not null and c.renter_id = p.renter))))
$$;

create or replace function app.person_phone(k jsonb, p_days integer default 365) returns setof phone_activity
language sql stable security definer set search_path = public, app as $$
  with p as materialized (
    select (k ->> 'renter_id')::uuid as renter, app.pk_uuids(k, 'leads') as leads, app.pk_texts(k, 'phones') as phones),
  th as (
    select t.id from phone_threads t, p where t.number = any (p.phones)
    union
    select t.id from phone_threads t, p where p.renter is not null and t.renter_id = p.renter
    union
    select t.id from phone_threads t, p where t.lead_id = any (p.leads))
  select a.* from phone_activity a
   where a.started_at > now() - make_interval(days => p_days)
     and a.id in (
           select x.id from phone_activity x, p where p.renter is not null and x.renter_id = p.renter
           union
           select x.id from phone_activity x, p where x.lead_id = any (p.leads)
           union
           select x.id from phone_activity x where x.thread_id in (select id from th))
$$;

create index if not exists visitor_sessions_known_email_idx on visitor_sessions (lower(known_email)) where known_email is not null;
create index if not exists messages_inbound_email_from_idx on messages (lower(from_address)) where direction = 'inbound' and channel = 'email';

-- The duplicates list of a lead built a whole lead row for each duplicate (sl_row), and that row counts that duplicate's own
-- duplicates: 13 duplicates cost 0.6 s. The list only shows the phone, which sl_row takes from app.sl_phone (no later layer
-- changes it; the number is masked once, on the outermost door).
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then
    raise exception '6100: the text to change was not found in %: %', p_sig, left(p_old, 120);
  end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.sales_lead_pre5770(uuid, jsonb)'::regprocedure,
  $o$'phone', app.sl_row(o, p_by) ->> 'phone'$o$, $n$'phone', app.sl_phone(o)$n$);
