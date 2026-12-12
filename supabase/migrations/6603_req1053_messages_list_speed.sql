-- 6603 (REQ-1053; follows REQ-561, REQ-940, REQ-941; Dec 12): the Messages list (6490, REQ-982) took 5.9 s to read for an
-- Admin and 32.8 s for a Sales member (live db-load, Dec 12 03:40 UTC: 806 conversations), and the Messages badge on the
-- staff top bar read the whole list every 30 seconds in every open staff tab. server_msg used 4.3 to 4.9 s of database
-- time a call and the staff reads beside it (live chat inbox, live map, booking pages) waited and failed as "busy".
--
-- 1. app.msg_can_for: the rule of app.msg_can with the person's scope and Admin flag (and field flag, when known) given,
--    so a list checks each conversation without working the person's roles out again for each one (the Sales cost).
--    app.msg_can keeps its signature and calls it: one rule.
-- 2. app.msg_summary: a conversation's last item, last reply, first unanswered message and unread count from ONE read
--    of its last 60 items (app.msg_list_rows read them five times a conversation).
-- 3. app.msg_list_rows uses both. Same rows and columns; a team chat with no posts stays listed (6493).
-- 4. The badge ('unread') keeps its count 30 seconds per person (msg_badge), so ten open tabs cost one read. The person's
--    own actions (read, mute, reply, post) clear it at once; what other people do shows within 30 seconds.
-- 5. The list and server_msg run without JIT (see the end).
set local check_function_bodies = off;

-- ================================================================ 1. the access rule, with the person's facts given
create function app.msg_can_for(p_user uuid, p_convo text, p_list boolean, p_scope text, p_admin boolean, p_field boolean default null)
returns boolean
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  k text := split_part(p_convo, ':', 1);
  v_id uuid;
begin
  if p_convo !~ '^[rolpcg]:[0-9a-f-]{36}$' then return false; end if;
  v_id := split_part(p_convo, ':', 2)::uuid;
  if k = 'g' then return app.msg_in_group(p_user, v_id) or (p_admin and not p_list); end if;
  if p_scope = 'none' then return false; end if;
  if p_scope = 'all' then return true; end if;
  if exists (select 1 from msg_assignments a where a.convo = p_convo and a.user_id = p_user) then return true; end if;
  if k = 'l' then
    return p_scope = 'sales' and exists (select 1 from leads l where l.id = v_id and (l.assigned_to = p_user or (l.assigned_to is null and l.status not in ('closed', 'converted', 'spam'))));
  elsif k = 'c' then
    return exists (select 1 from chat_conversations c left join leads l on l.id = c.lead_id left join bookings b on b.id = c.booking_id where c.id = v_id and (
      (p_scope = 'sales' and (c.assigned_to = p_user or l.assigned_to = p_user or (l.id is not null and l.assigned_to is null and l.status not in ('closed', 'converted', 'spam'))))
      or (coalesce(p_field, app.user_is_field(p_user)) and b.status::text in ('confirmed', 'on_rent') and exists (select 1 from field_jobs j where j.booking_id = b.id and j.assigned_to = p_user and j.status <> 'cancelled'))));
  elsif k = 'r' then
    return (coalesce(p_field, app.user_is_field(p_user)) and exists (select 1 from bookings b join field_jobs j on j.booking_id = b.id
              where b.renter_id = v_id and b.status::text in ('confirmed', 'on_rent') and j.assigned_to = p_user and j.status <> 'cancelled'))
        or (p_scope = 'sales' and exists (select 1 from leads l join bookings b on b.id = l.won_booking_id where b.renter_id = v_id and l.assigned_to = p_user));
  end if;
  return false;
end $$;

create or replace function app.msg_can(p_user uuid, p_convo text, p_list boolean default false) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.msg_can_for(p_user, p_convo, p_list, app.inbox_scope(p_user), app.user_is_admin(p_user), null)
$$;

-- ================================================================ 2. one read of a conversation's last items
-- last_by, not by: the list's own column names stay as they were
create function app.msg_summary(p_convo text, p_read timestamptz)
returns table (body text, at timestamptz, dir text, last_by text, last_out timestamptz, first_in_after timestamptz, unread integer)
language sql stable security definer set search_path = public, app, pg_temp as $$
  with q as materialized (select i.body, i.at, i.dir, i.by from app.msg_items(p_convo, 60) i),
       o as (select max(q.at) as last_out from q where q.dir = 'out'),
       l as (select q.body, q.at, q.dir, q.by from q order by q.at desc limit 1)
  select l.body, l.at, l.dir, l.by, o.last_out,
         (select min(q.at) from q where q.dir = 'in' and q.at > coalesce(o.last_out, '-infinity'::timestamptz)),
         (select count(*)::int from q where q.dir = 'in'
             and q.at > greatest(coalesce(p_read, '-infinity'::timestamptz), coalesce(o.last_out, '-infinity'::timestamptz), app.msg_epoch()))
    from o left join l on true
$$;

-- ================================================================ 3. the list
create or replace function app.msg_list_rows(p_user uuid, p_q text default null) returns table (
  convo text, kind text, title text, sub text, last_body text, last_at timestamptz, last_dir text, last_by text,
  unread integer, waiting_since timestamptz, pinned boolean, muted boolean, assigned_name text, typing boolean, ref text)
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_since timestamptz := now() - interval '30 days';
  v_q text := nullif(btrim(coalesce(p_q, '')), '');
  v_like text := '%' || replace(replace(coalesce(v_q, ''), '%', ''), '_', '') || '%';
  v_scope text := app.inbox_scope(p_user);
  v_admin boolean := app.user_is_admin(p_user);
  v_field boolean := app.user_is_field(p_user);
begin
  return query
  with keys as (
    select 'r:' || m.renter_id as k from messages m where m.occurred_at >= v_since and m.renter_id is not null and m.channel in ('email', 'portal', 'whatsapp') and m.related_table is distinct from 'tasks'
    union select 'r:' || a.renter_id from phone_activity a where a.started_at >= v_since and a.renter_id is not null
    union select 'o:' || m.owner_id from messages m where m.occurred_at >= v_since and m.owner_id is not null and m.renter_id is null and m.channel in ('email', 'portal', 'whatsapp')
    union select 'o:' || a.owner_id from phone_activity a where a.started_at >= v_since and a.owner_id is not null and a.renter_id is null
    union select 'l:' || a.lead_id from phone_activity a where a.started_at >= v_since and a.lead_id is not null and a.renter_id is null and a.owner_id is null
    union select 'l:' || l.id from leads l where l.created_at >= v_since and l.status not in ('closed', 'converted', 'spam') and l.merged_into is null
    union select 'p:' || t.id from phone_threads t where t.last_at >= v_since and not t.automated and t.match_kind <> 'staff'
                and t.renter_id is null and t.owner_id is null and t.lead_id is null and t.staff_user_id is null
    union select 'c:' || c.id from chat_conversations c where c.last_message_at >= now() - interval '7 days'
    union select 'g:' || g.id from msg_groups g where app.msg_in_group(p_user, g.id)
    union select s.convo from msg_state s where s.user_id = p_user and s.pinned
    union select a.convo from msg_assignments a where a.user_id = p_user
  ), mine as (
    select k.k from keys k where app.msg_can_for(p_user, k.k, true, v_scope, v_admin, v_field)
  ), items as (
    select x.k, x.title, x.sub, x.ref, i.body, i.at, i.dir, i.last_by as by, i.last_out, i.first_in_after, i.unread as unread_in, y.read_at, y.pinned, y.muted
      from (
        select k.k, split_part(k.k, ':', 1) as kind, split_part(k.k, ':', 2)::uuid as id, s.read_at, s.pinned, s.muted
          from mine k left join msg_state s on s.user_id = p_user and s.convo = k.k
      ) y
      cross join lateral (
        select y.k,
          case y.kind
            when 'r' then (select r.legal_name from renters r where r.id = y.id)
            when 'o' then (select coalesce(o.corporation_name, o.legal_name) from owners o where o.id = y.id)
            when 'l' then (select coalesce(nullif(btrim(l.name), ''), nullif(btrim(l.business_name), ''), 'Lead') from leads l where l.id = y.id)
            when 'p' then (select coalesce(nullif(btrim(t.name), ''), 'Unknown number') from phone_threads t where t.id = y.id)
            when 'c' then (select coalesce(nullif(btrim(c.name), ''), 'Visitor ' || c.number) from chat_conversations c where c.id = y.id)
            when 'g' then (select case when g.kind = 'direct' then (select u.full_name from msg_group_members m join users u on u.id = m.user_id where m.group_id = g.id and m.user_id <> p_user limit 1) else g.name end from msg_groups g where g.id = y.id)
          end as title,
          case y.kind
            when 'r' then 'Renter'
            when 'o' then 'Owner'
            when 'l' then (select 'Lead' || coalesce(' · ' || nullif(l.vehicle_text, ''), '') from leads l where l.id = y.id)
            when 'p' then 'Texts and calls'
            when 'c' then 'Live chat'
            when 'g' then (select case g.kind when 'team' then 'Team group' when 'direct' then 'Direct chat' else 'Group' end from msg_groups g where g.id = y.id)
          end as sub,
          case y.kind
            when 'r' then (select b.booking_number from bookings b where b.renter_id = y.id order by b.pickup_at desc limit 1)
            when 'c' then (select c.number from chat_conversations c where c.id = y.id)
          end as ref
      ) x
      -- 6493: a team chat with no posts yet is listed (no last item)
      left join lateral app.msg_summary(y.k, y.read_at) i on true
  )
  select it.k, split_part(it.k, ':', 1), coalesce(it.title, 'Unknown'), it.sub, it.body, it.at, it.dir, it.by,
         case when split_part(it.k, ':', 1) = 'g'
              then (select count(*)::int from msg_posts p where p.group_id = split_part(it.k, ':', 2)::uuid and p.author_id is distinct from p_user
                      and p.created_at > greatest(coalesce(it.read_at, '-infinity'::timestamptz), app.msg_epoch()))
              else coalesce(it.unread_in, 0) end,
         case when it.dir = 'in' and split_part(it.k, ':', 1) <> 'g' then it.first_in_after end,
         coalesce(it.pinned, false), coalesce(it.muted, false),
         (select u.full_name from msg_assignments a join users u on u.id = a.user_id where a.convo = it.k),
         exists (select 1 from msg_typing t where t.convo = it.k and t.user_id <> p_user and t.at > now() - interval '6 seconds')
           or (split_part(it.k, ':', 1) = 'c' and exists (select 1 from chat_conversations c where c.id = split_part(it.k, ':', 2)::uuid and c.visitor_typing_at > now() - interval '6 seconds')),
         it.ref
    from items it
   where v_q is null
      or it.title ilike v_like or coalesce(it.ref, '') ilike v_like
      or exists (select 1 from app.msg_items(it.k, 200) q where q.body ilike v_like)
      or (split_part(it.k, ':', 1) = 'r' and exists (select 1 from bookings b join vehicles v on v.id = b.vehicle_id where b.renter_id = split_part(it.k, ':', 2)::uuid
            and (b.booking_number ilike v_like or (v.make || ' ' || v.model) ilike v_like or coalesce(v.plate, '') ilike v_like)));
end $$;

-- ================================================================ 4. the badge, kept 30 seconds per person
create table msg_badge (
  user_id  uuid primary key references users (id) on delete cascade,
  n        integer not null,
  at       timestamptz not null default now()
);
comment on table msg_badge is 'The Messages badge per staff member (REQ-1053): conversations with something unread, kept 30 seconds so every open tab shares one read. Cleared when the person reads, mutes or replies.';
alter table msg_badge enable row level security;
create policy admin_all on msg_badge for all to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on msg_badge from public, anon, authenticated;
grant all on msg_badge to service_role;
-- a count that changes every 30 seconds records nothing: not audited (as msg_typing)

create function app.msg_unread_badge(p_user uuid) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v integer;
begin
  select b.n into v from msg_badge b where b.user_id = p_user and b.at > now() - interval '30 seconds';
  if found then return v; end if;
  v := (select count(*) from app.msg_list_rows(p_user) r where r.unread > 0 and not r.muted);
  begin
    insert into msg_badge (user_id, n, at) values (p_user, v, now()) on conflict (user_id) do update set n = excluded.n, at = excluded.at;
  exception when read_only_sql_transaction then null; -- a read-only caller still gets the count, uncached
  end;
  return v;
end $$;

-- server_msg: the badge reads the kept count; every call of the person's except the reads and typing clears it
create function pg_temp.patch_fn(p_sig regprocedure, p_old text[], p_new text[]) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  for n in 1 .. array_length(p_old, 1) loop
    if position(p_old[n] in d) = 0 then raise exception '6603: the text to change was not found in %: %', p_sig, left(p_old[n], 120); end if;
    d := replace(d, p_old[n], p_new[n]);
  end loop;
  execute d;
end $$;

select pg_temp.patch_fn('public.server_msg(uuid, text, jsonb)'::regprocedure,
  array[
    'return jsonb_build_object(''n'', (select count(*) from app.msg_list_rows(p_user) r where r.unread > 0 and not r.muted));',
    E'begin\n  if not app.msg_staff(p_user) then'],
  array[
    'return jsonb_build_object(''n'', app.msg_unread_badge(p_user));',
    E'begin\n  if p_call not in (''list'', ''unread'', ''quick_replies'', ''people'', ''reply_target'', ''file_get'', ''typing'') then delete from msg_badge where user_id = p_user; end if;\n  if not app.msg_staff(p_user) then']);

revoke all on function app.msg_can_for(uuid, text, boolean, text, boolean, boolean), app.msg_summary(text, timestamptz), app.msg_unread_badge(uuid),
  app.msg_can(uuid, text, boolean), app.msg_list_rows(uuid, text) from public, anon, authenticated;
grant execute on function app.msg_can_for(uuid, text, boolean, text, boolean, boolean), app.msg_summary(text, timestamptz), app.msg_unread_badge(uuid),
  app.msg_can(uuid, text, boolean), app.msg_list_rows(uuid, text) to service_role;

-- 5. no JIT: the list's estimated cost (functions per row) passes the JIT limits, and compiling took 1.6 s of a 1.7 s read
--    on a database holding nine conversations (as 1080 found for the live map)
alter function app.msg_list_rows(uuid, text) set jit = off;
alter function public.server_msg(uuid, text, jsonb) set jit = off;
