-- 6490 (REQ-982, REQ-983; Mahad doc 2 edit 30, Abbas Dec 11 "implement the stuff in Mahad's artifact"): one Messages inbox
-- that works like iMessage and WhatsApp, for Admin, every staff role, the renter and the owner.
--
-- A conversation has a key, kind letter and id:
--   r:<renter id>   a renter: their emails, portal messages and WhatsApp (messages) and their texts and calls (phone_activity)
--   o:<owner id>    an owner or a partner company: the same sources by owner
--   l:<lead id>     a lead: the form they sent, their texts and calls
--   p:<thread id>   a number we cannot match to anyone: its texts and calls
--   c:<chat id>     a live chat on the site (its own take over and hand back stay: features/live)
--   g:<group id>    a staff chat: a team group (members from the staff roles), a named group or a direct chat
-- Nothing is copied: the customer conversations read the tables that already hold the messages, so every record stays
-- where it was (messages is append-only) and a reply goes back the way the person last wrote (the website picks the
-- channel from the thread's reply_by: text, portal and email, or the live chat).
--
-- Who sees what (the central inbox's rule, REQ-698, app.inbox_scope): an Admin and customer service, Finance and Fleet
-- see every customer conversation; Sales their leads (claimed, or open and not claimed), the renters of the leads they
-- won and the live chats given to them; field staff the renters of their confirmed or on-rent jobs. A conversation
-- handed to someone (msg_assignments) is theirs too. A staff chat is its members'; an Admin can open any by its key (the
-- dispute rule) but lists only their own.
--
-- New tables: msg_groups, msg_group_members, msg_posts, msg_files, msg_state (read, pin, mute per person), msg_typing,
-- msg_notes (staff only), msg_assignments (hand over, with a staff-only note), msg_quick_replies.
-- New functions: public.server_msg (staff), public.server_msg_renter, public.server_msg_owner (the customer side),
-- app.job_msg_unanswered (reminds the person a conversation was handed to when it waits, every 5 minutes).
-- Alerts (staff_alert_rules): msg_staff_post (a staff chat post, to members not muting it), msg_handover, msg_unanswered,
-- msg_owner_wrote. No applied migration is edited.
set local check_function_bodies = off;

-- the moment unread counting starts: what came before this release counts as read
do $$ begin
  execute format('create function app.msg_epoch() returns timestamptz language sql immutable set search_path = public, app, pg_temp as %L',
    format('select %L::timestamptz', now()));
end $$;
revoke all on function app.msg_epoch() from public, anon, authenticated;
grant execute on function app.msg_epoch() to service_role;

-- ================================================================ 1. tables
create table msg_groups (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('team', 'group', 'direct')),
  team        text unique check (team in ('all', 'cs', 'sales', 'fleet', 'finance', 'field')),
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  direct_key  text unique,
  created_by  uuid references users (id) on delete set null,
  created_at  timestamptz not null default now(),
  check ((kind = 'team') = (team is not null)),
  check ((kind = 'direct') = (direct_key is not null))
);
create index msg_groups_created_by_idx on msg_groups (created_by);
comment on table msg_groups is 'Staff chats (6490, REQ-983): team groups (members from the staff roles), named groups (members listed) and direct chats between two people (direct_key = the two user ids, sorted).';

create table msg_group_members (
  group_id  uuid not null references msg_groups (id) on delete cascade,
  user_id   uuid not null references users (id) on delete cascade,
  added_by  uuid references users (id) on delete set null,
  added_at  timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index msg_group_members_user_idx on msg_group_members (user_id);
create index msg_group_members_added_by_idx on msg_group_members (added_by);
comment on table msg_group_members is 'Members of a named group or a direct chat (6490). A team group has no rows: its members are the people holding the role.';

create table msg_files (
  id          uuid primary key default gen_random_uuid(),
  convo       text not null check (convo ~ '^[rolpcg]:[0-9a-f-]{36}$'),
  path        text not null unique,
  name        text not null check (char_length(name) between 1 and 200),
  type        text not null,
  bytes       integer not null check (bytes between 1 and 26214400),
  kind        text not null check (kind in ('photo', 'file', 'voice')),
  message_id  uuid references messages (id) on delete set null,
  uploaded_by uuid references users (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index msg_files_convo_idx on msg_files (convo, created_at desc);
create index msg_files_message_idx on msg_files (message_id) where message_id is not null;
create index msg_files_uploaded_by_idx on msg_files (uploaded_by);
comment on table msg_files is 'Photos, files and voice notes sent in Messages (6490): kept in the private documents bucket, opened only through /api/messages/file after the same check as the conversation. message_id: the portal message that carried it (messages is append-only, so the link lives here).';

create table msg_posts (
  id         bigint generated always as identity primary key,
  group_id   uuid not null references msg_groups (id) on delete cascade,
  author_id  uuid references users (id) on delete set null,
  body       text not null default '' check (char_length(body) <= 4000),
  file_id    uuid references msg_files (id) on delete set null,
  created_at timestamptz not null default now(),
  check (char_length(btrim(body)) > 0 or file_id is not null)
);
create index msg_posts_group_idx on msg_posts (group_id, id desc);
create index msg_posts_author_idx on msg_posts (author_id);
create index msg_posts_file_idx on msg_posts (file_id) where file_id is not null;
comment on table msg_posts is 'Posts in staff chats (6490, REQ-983). Kept: nobody edits or deletes a post (the record rule of edit 30).';

create table msg_state (
  user_id    uuid not null references users (id) on delete cascade,
  convo      text not null check (convo ~ '^[rolpcg]:[0-9a-f-]{36}$'),
  read_at    timestamptz,
  pinned     boolean not null default false,
  muted      boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, convo)
);
create index msg_state_convo_idx on msg_state (convo);
comment on table msg_state is 'Per person and conversation (6490): read up to read_at, pinned to the top, muted (no alerts).';

create table msg_typing (
  convo   text not null check (convo ~ '^[rolpcg]:[0-9a-f-]{36}$'),
  user_id uuid not null references users (id) on delete cascade,
  at      timestamptz not null default now(),
  primary key (convo, user_id)
);
create index msg_typing_user_idx on msg_typing (user_id);
comment on table msg_typing is 'Who is typing where (6490): shown for 6 seconds after the last key press.';

create table msg_notes (
  id         uuid primary key default gen_random_uuid(),
  convo      text not null check (convo ~ '^[rolpcg]:[0-9a-f-]{36}$'),
  author_id  uuid references users (id) on delete set null,
  body       text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index msg_notes_convo_idx on msg_notes (convo, created_at);
create index msg_notes_author_idx on msg_notes (author_id);
comment on table msg_notes is 'Staff-only notes in a customer conversation (6490): never shown or sent to the customer.';

create table msg_assignments (
  convo        text primary key check (convo ~ '^[rolpc]:[0-9a-f-]{36}$'),
  user_id      uuid not null references users (id) on delete cascade,
  note         text check (note is null or char_length(note) <= 1000),
  assigned_by  uuid references users (id) on delete set null,
  assigned_at  timestamptz not null default now(),
  reminded_at  timestamptz
);
create index msg_assignments_user_idx on msg_assignments (user_id);
create index msg_assignments_by_idx on msg_assignments (assigned_by);
comment on table msg_assignments is 'Who a customer conversation is handed to (6490), with the staff-only note. The person is reminded when it waits unanswered (app.job_msg_unanswered).';

create table msg_quick_replies (
  id         uuid primary key default gen_random_uuid(),
  label      text not null check (char_length(btrim(label)) between 1 and 60),
  body       text not null check (char_length(btrim(body)) between 1 and 1000),
  sort       integer not null default 100,
  created_by uuid references users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index msg_quick_replies_created_by_idx on msg_quick_replies (created_by);
comment on table msg_quick_replies is 'Quick replies in Messages (6490). Placeholders filled from the conversation: {first_name} {booking_number} {car} {pickup} {return} {total}.';

insert into msg_quick_replies (label, body, sort) values
  ('Thanks, on it', 'Thanks {first_name}, we are on it and will get back to you shortly.', 10),
  ('Booking details', 'Hi {first_name}, your booking {booking_number} for the {car}: pickup {pickup}, return {return}.', 20),
  ('Sign and pay', 'Hi {first_name}, to confirm booking {booking_number}, please sign and pay from your account: carmacars.ca/account', 30),
  ('Upload your licence', 'Hi {first_name}, please upload a photo of the front and back of your driver''s licence in your account under Documents.', 40),
  ('Pickup reminder', 'Hi {first_name}, a reminder that your {car} is ready for pickup {pickup}. Reply here if anything changes.', 50),
  ('Return reminder', 'Hi {first_name}, a reminder that the {car} is due back {return}. Reply here if you need more time.', 60),
  ('Call you back', 'Hi {first_name}, we tried to reach you. When is a good time to call you back?', 70);

insert into msg_groups (kind, team, name) values
  ('team', 'all', 'All staff'), ('team', 'cs', 'Customer service team'), ('team', 'sales', 'Sales team'),
  ('team', 'fleet', 'Fleet team'), ('team', 'finance', 'Finance team'), ('team', 'field', 'Field team');

do $$
declare t text;
begin
  foreach t in array array['msg_groups', 'msg_group_members', 'msg_files', 'msg_posts', 'msg_state', 'msg_typing', 'msg_notes', 'msg_assignments', 'msg_quick_replies'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy admin_all on %I for all to authenticated using (app.is_admin()) with check (app.is_admin())', t);
    execute format('revoke all on %I from public, anon, authenticated', t);
    execute format('grant all on %I to service_role', t);
    -- typing marks change every few seconds: not audited (they record nothing)
    if t <> 'msg_typing' then
      execute format('create trigger audit_%s after insert or update or delete on %I for each row execute function app.audit_row()', t, t);
    end if;
  end loop;
end $$;

-- the list reads the last 30 days of these by time
create index if not exists messages_occurred_idx on messages (occurred_at desc);
create index if not exists phone_activity_started_idx on phone_activity (started_at desc);
create index if not exists leads_created_idx on leads (created_at desc);

insert into staff_alert_rules (rule, label, grp, who, tier, topic, enabled, wired, hint, sort) values
  ('msg_staff_post', 'New message in a staff chat', 'Messages', '{assigned}', 'normal', 'messages', true, true, 'A colleague wrote in a team group or a direct chat you are in (not sent when you muted it).', 140),
  ('msg_handover', 'Conversation handed to you', 'Messages', '{assigned}', 'normal', 'messages', true, true, 'A customer conversation was handed to you in Messages, with a note.', 141),
  ('msg_unanswered', 'Your conversation waits for a reply', 'Messages', '{assigned}', 'normal', 'messages', true, true, 'A customer wrote in a conversation handed to you and nobody replied yet.', 142),
  ('msg_owner_wrote', 'An owner wrote in Messages', 'Messages', '{admin,on_duty:cs}', 'normal', 'messages', true, true, 'An owner or a partner company wrote from their portal''s Messages.', 143)
on conflict (rule) do nothing;

-- ================================================================ 2. who sees what
-- a member of a team group: the role is held now
create function app.msg_team_member(p_user uuid, p_team text) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case p_team
    when 'all' then app.user_is_admin(p_user) or app.user_is_field(p_user) or app.user_va_has(p_user, 'cs', 'fleet', 'finance', 'sales', 'growth')
    when 'field' then app.user_is_field(p_user)
    else app.user_va_has(p_user, p_team) end
$$;

-- every staff member (the people a direct chat or a group can include): active, not a test account
create function app.msg_staff(p_user uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.user_is_admin(p_user) or app.user_is_field(p_user) or app.user_va_has(p_user, 'cs', 'fleet', 'finance', 'sales', 'growth')
$$;

create function app.msg_in_group(p_user uuid, p_group uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from msg_groups g where g.id = p_group and (
    (g.kind = 'team' and app.msg_team_member(p_user, g.team))
    or exists (select 1 from msg_group_members m where m.group_id = g.id and m.user_id = p_user)))
$$;

-- may this staff member open this conversation? (p_list: for the list, where an Admin sees only their own staff chats)
create function app.msg_can(p_user uuid, p_convo text, p_list boolean default false) returns boolean
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  k text := split_part(p_convo, ':', 1);
  v_id uuid;
  v_scope text := app.inbox_scope(p_user);
  v_admin boolean := app.user_is_admin(p_user);
begin
  if p_convo !~ '^[rolpcg]:[0-9a-f-]{36}$' then return false; end if;
  v_id := split_part(p_convo, ':', 2)::uuid;
  if k = 'g' then return app.msg_in_group(p_user, v_id) or (v_admin and not p_list); end if;
  if v_scope = 'none' then return false; end if;
  if v_scope = 'all' then return true; end if;
  if exists (select 1 from msg_assignments a where a.convo = p_convo and a.user_id = p_user) then return true; end if;
  if k = 'l' then
    return v_scope = 'sales' and exists (select 1 from leads l where l.id = v_id and (l.assigned_to = p_user or (l.assigned_to is null and l.status not in ('closed', 'converted', 'spam'))));
  elsif k = 'c' then
    return exists (select 1 from chat_conversations c left join leads l on l.id = c.lead_id left join bookings b on b.id = c.booking_id where c.id = v_id and (
      (v_scope = 'sales' and (c.assigned_to = p_user or l.assigned_to = p_user or (l.id is not null and l.assigned_to is null and l.status not in ('closed', 'converted', 'spam'))))
      or (app.user_is_field(p_user) and b.status::text in ('confirmed', 'on_rent') and exists (select 1 from field_jobs j where j.booking_id = b.id and j.assigned_to = p_user and j.status <> 'cancelled'))));
  elsif k = 'r' then
    return (app.user_is_field(p_user) and exists (select 1 from bookings b join field_jobs j on j.booking_id = b.id
              where b.renter_id = v_id and b.status::text in ('confirmed', 'on_rent') and j.assigned_to = p_user and j.status <> 'cancelled'))
        or (v_scope = 'sales' and exists (select 1 from leads l join bookings b on b.id = l.won_booking_id where b.renter_id = v_id and l.assigned_to = p_user));
  end if;
  return false;
end $$;

-- ================================================================ 3. the conversation list
create function app.msg_first(p_name text) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select nullif(split_part(btrim(coalesce(p_name, '')), ' ', 1), '')
$$;

-- the conversations a person may list, one row each with its last item (30 days; pinned and staff chats always)
create function app.msg_list_rows(p_user uuid, p_q text default null) returns table (
  convo text, kind text, title text, sub text, last_body text, last_at timestamptz, last_dir text, last_by text,
  unread integer, waiting_since timestamptz, pinned boolean, muted boolean, assigned_name text, typing boolean, ref text)
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_since timestamptz := now() - interval '30 days';
  v_q text := nullif(btrim(coalesce(p_q, '')), '');
  v_like text := '%' || replace(replace(coalesce(v_q, ''), '%', ''), '_', '') || '%';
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
    select k.k from keys k where app.msg_can(p_user, k.k, true)
  ), items as (
    -- the last item and the waiting state of each conversation
    select x.k, x.title, x.sub, x.ref, i.body, i.at, i.dir, i.by, i.last_out, i.first_in_after
      from (
        select k.k, split_part(k.k, ':', 1) as kind, split_part(k.k, ':', 2)::uuid as id from mine k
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
      cross join lateral (
        select z.body, z.at, z.dir, z.by,
               (select max(q.at) from app.msg_items(y.k, 60) q where q.dir = 'out') as last_out,
               (select min(q.at) from app.msg_items(y.k, 60) q where q.dir = 'in' and q.at > coalesce((select max(q2.at) from app.msg_items(y.k, 60) q2 where q2.dir = 'out'), '-infinity'::timestamptz)) as first_in_after
          from app.msg_items(y.k, 1) z
      ) i
  )
  select it.k, split_part(it.k, ':', 1), coalesce(it.title, 'Unknown'), it.sub, it.body, it.at, it.dir, it.by,
         case when split_part(it.k, ':', 1) = 'g'
              then (select count(*)::int from msg_posts p where p.group_id = split_part(it.k, ':', 2)::uuid and p.author_id is distinct from p_user
                      and p.created_at > greatest(coalesce(s.read_at, '-infinity'::timestamptz), app.msg_epoch()))
              else (select count(*)::int from app.msg_items(it.k, 60) q where q.dir = 'in'
                      and q.at > greatest(coalesce(s.read_at, '-infinity'::timestamptz), coalesce(it.last_out, '-infinity'::timestamptz), app.msg_epoch())) end,
         case when it.dir = 'in' and split_part(it.k, ':', 1) <> 'g' then it.first_in_after end,
         coalesce(s.pinned, false), coalesce(s.muted, false),
         (select u.full_name from msg_assignments a join users u on u.id = a.user_id where a.convo = it.k),
         exists (select 1 from msg_typing t where t.convo = it.k and t.user_id <> p_user and t.at > now() - interval '6 seconds')
           or (split_part(it.k, ':', 1) = 'c' and exists (select 1 from chat_conversations c where c.id = split_part(it.k, ':', 2)::uuid and c.visitor_typing_at > now() - interval '6 seconds')),
         it.ref
    from items it
    left join msg_state s on s.user_id = p_user and s.convo = it.k
   where v_q is null
      or it.title ilike v_like or coalesce(it.ref, '') ilike v_like
      or exists (select 1 from app.msg_items(it.k, 200) q where q.body ilike v_like)
      or (split_part(it.k, ':', 1) = 'r' and exists (select 1 from bookings b join vehicles v on v.id = b.vehicle_id where b.renter_id = split_part(it.k, ':', 2)::uuid
            and (b.booking_number ilike v_like or (v.make || ' ' || v.model) ilike v_like or coalesce(v.plate, '') ilike v_like)));
end $$;

-- ================================================================ 4. the items of a conversation, oldest first (the last p_n)
-- dir: in (the customer, or a colleague in a staff chat), out (us, or me in a staff chat), note (staff only), sys
create function app.msg_items(p_convo text, p_n integer default 200) returns table (
  id text, dir text, channel text, body text, subject text, at timestamptz, by text, by_id uuid, status text, file_id uuid, booking text)
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  k text := split_part(p_convo, ':', 1);
  v_id uuid := nullif(split_part(p_convo, ':', 2), '')::uuid;
begin
  return query
  select * from (
    -- emails, portal messages and WhatsApp of a renter or an owner
    select 'm' || m.id::text, case when m.direction = 'inbound' then 'in' else 'out' end, m.channel, m.body, m.subject, m.occurred_at,
           case when m.direction = 'inbound' then null else app.sent_by_line(m.sent_by) end, m.sent_by, m.status,
           (select f.id from msg_files f where f.message_id = m.id limit 1), (select b.booking_number from bookings b where b.id = m.booking_id)
      from messages m
     where ((k = 'r' and m.renter_id = v_id) or (k = 'o' and m.owner_id = v_id and m.renter_id is null))
       and m.channel in ('email', 'portal', 'whatsapp') and m.related_table is distinct from 'tasks' and coalesce(m.template_code, '') <> 'T7'
    union all
    -- texts and calls
    select 't' || a.id::text, case when a.direction = 'in' then 'in' else 'out' end, case when a.kind = 'call' then 'call' else 'sms' end,
           case when a.kind = 'call' then case when a.missed then coalesce('Missed call. Voicemail: ' || a.voicemail_text, 'Missed call')
                                               else 'Call' || coalesce(', ' || (a.duration_seconds / 60) || ' min', '') || coalesce('. ' || a.ai_summary, '') end
                else a.body end,
           null::text, a.started_at, case when a.direction = 'in' then null else app.sent_by_line(a.sent_by) end, a.sent_by, a.status, null::uuid,
           (select b.booking_number from bookings b where b.id = a.booking_id)
      from phone_activity a
     where (k = 'r' and a.renter_id = v_id) or (k = 'o' and a.owner_id = v_id and a.renter_id is null)
        or (k = 'l' and a.lead_id = v_id and a.renter_id is null and a.owner_id is null) or (k = 'p' and a.thread_id = v_id)
    union all
    -- the form a lead sent
    select 'f' || l.id::text, 'in', 'form', nullif(btrim(coalesce(l.message, '')), ''), 'Form: ' || l.kind, l.created_at, null, null::uuid, null, null::uuid, null
      from leads l where k = 'l' and l.id = v_id and nullif(btrim(coalesce(l.message, '')), '') is not null
    union all
    -- a live chat
    select 'c' || cm.id::text, case when cm.sender = 'visitor' then 'in' when cm.sender = 'system' then 'sys' else 'out' end, 'chat', cm.body, null, cm.at,
           case when cm.sender = 'ai' then 'Assistant' when cm.sender = 'staff' then app.sent_by_line(cm.staff_id) else null end, cm.staff_id,
           case when cm.sender <> 'visitor' and cm.id <= c.visitor_read_id then 'read' else null end, null::uuid, null
      from chat_messages cm join chat_conversations c on c.id = cm.conversation_id
     where k = 'c' and cm.conversation_id = v_id and not coalesce((cm.meta ->> 'staff_only')::boolean, false)
    union all
    -- a staff chat (dir is set per reader by the caller: here 'in')
    select 'g' || p.id::text, 'in', 'staff', p.body, null, p.created_at, app.sent_by_line(p.author_id), p.author_id, null, p.file_id, null
      from msg_posts p where k = 'g' and p.group_id = v_id
    union all
    -- staff-only notes (never in a customer's view)
    select 'n' || n.id::text, 'note', 'note', n.body, null, n.created_at, app.sent_by_line(n.author_id), n.author_id, null, null::uuid, null
      from msg_notes n where n.convo = p_convo
    order by 6 desc
    limit greatest(1, least(coalesce(p_n, 200), 500))
  ) z (z_id, z_dir, z_channel, z_body, z_subject, z_at, z_by, z_by_id, z_status, z_file, z_booking) order by z_at;
end $$;

-- ================================================================ 5. staff: one door for every read and action
create function public.server_msg(p_user uuid, p_call text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_convo text := coalesce(p ->> 'key', '');
  k text := split_part(coalesce(p ->> 'key', ''), ':', 1);
  v_id uuid;
  v_admin boolean := app.user_is_admin(p_user);
  v_scope text := app.inbox_scope(p_user);
  v_body text := btrim(coalesce(p ->> 'body', ''));
  v_out jsonb;
  v_gid uuid;
  v_other uuid;
  v_file uuid := nullif(p ->> 'file_id', '')::uuid;
  v_post bigint;
  v_problem text;
  rcp record;
begin
  if not app.msg_staff(p_user) then raise exception 'Messages are for staff' using errcode = '42501'; end if;
  if v_convo <> '' and v_convo !~ '^[rolpcg]:[0-9a-f-]{36}$' then raise exception 'Unknown conversation' using errcode = '22023'; end if;
  if v_convo <> '' then v_id := split_part(v_convo, ':', 2)::uuid; end if;
  if v_convo <> '' and p_call not in ('direct') and not app.msg_can(p_user, v_convo) then raise exception 'This conversation is not yours to open' using errcode = '42501'; end if;
  if v_file is not null and not exists (select 1 from msg_files f where f.id = v_file and f.convo = v_convo and f.uploaded_by = p_user and f.message_id is null) then
    raise exception 'That file is not in this conversation' using errcode = '22023';
  end if;

  if p_call = 'list' then
    return jsonb_build_object('scope', v_scope, 'admin', v_admin, 'me', p_user,
      'rows', coalesce((select jsonb_agg(to_jsonb(x) order by x.pinned desc, x.last_at desc nulls last) from (
        select * from app.msg_list_rows(p_user, p ->> 'q') r
         where coalesce(p ->> 'filter', 'all') = 'all'
            or (p ->> 'filter' = 'unread' and r.unread > 0)
            or (p ->> 'filter' = 'waiting' and r.waiting_since is not null)
            or (p ->> 'filter' = 'staff' and r.kind = 'g')
            or (p ->> 'filter' = 'customers' and r.kind <> 'g')
            or (p ->> 'filter' = 'mine' and exists (select 1 from msg_assignments a where a.convo = r.convo and a.user_id = p_user))
         limit 300) x), '[]'::jsonb));

  elsif p_call = 'unread' then
    -- the menu badge: conversations with something unread (cheap: the list without search)
    return jsonb_build_object('n', (select count(*) from app.msg_list_rows(p_user) r where r.unread > 0 and not r.muted));

  elsif p_call = 'thread' then
    insert into msg_state (user_id, convo, read_at) values (p_user, v_convo, now())
      on conflict (user_id, convo) do update set read_at = now(), updated_at = now();
    return jsonb_build_object(
      'key', v_convo, 'kind', k, 'me', p_user, 'admin', v_admin,
      'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'dir', case when k = 'g' and i.by_id = p_user then 'out' else i.dir end,
          'channel', i.channel, 'body', i.body, 'subject', i.subject, 'at', i.at, 'by', i.by, 'status', i.status, 'booking', i.booking,
          'file', (select jsonb_build_object('id', f.id, 'name', f.name, 'type', f.type, 'kind', f.kind, 'bytes', f.bytes) from msg_files f where f.id = i.file_id),
          -- a staff chat post: how many other members have read it
          'seen', case when k = 'g' and i.by_id = p_user then (select count(*) from msg_state s where s.convo = v_convo and s.user_id <> p_user and s.read_at >= i.at) end)
          order by i.at) from app.msg_items(v_convo, coalesce((p ->> 'n')::int, 200)) i), '[]'::jsonb),
      'state', (select jsonb_build_object('pinned', s.pinned, 'muted', s.muted) from msg_state s where s.user_id = p_user and s.convo = v_convo),
      'assigned', (select jsonb_build_object('user_id', a.user_id, 'name', u.full_name, 'note', a.note, 'by', app.sent_by_line(a.assigned_by), 'at', a.assigned_at)
                     from msg_assignments a join users u on u.id = a.user_id where a.convo = v_convo),
      'typing', coalesce((select jsonb_agg(app.msg_first(u.full_name)) from msg_typing t join users u on u.id = t.user_id
                           where t.convo = v_convo and t.user_id <> p_user and t.at > now() - interval '6 seconds'), '[]'::jsonb)
                || case when k = 'c' and exists (select 1 from chat_conversations c where c.id = v_id and c.visitor_typing_at > now() - interval '6 seconds') then '["The visitor"]'::jsonb else '[]'::jsonb end
                || case when k in ('r', 'o') and exists (select 1 from msg_typing t join renters rr on rr.user_id = t.user_id where k = 'r' and rr.id = v_id and t.convo = v_convo and t.at > now() - interval '6 seconds') then '["The renter"]'::jsonb else '[]'::jsonb end,
      -- the customer's own read mark (portal): ticks on our messages
      'their_read', case when k = 'r' then (select s.read_at from msg_state s join renters rr on rr.user_id = s.user_id where rr.id = v_id and s.convo = v_convo)
                         when k = 'o' then (select s.read_at from msg_state s join owners oo on oo.user_id = s.user_id where oo.id = v_id and s.convo = v_convo) end,
      'context', app.msg_context(p_user, v_convo),
      'members', case when k = 'g' then (select jsonb_agg(jsonb_build_object('id', u.id, 'name', app.sent_by_line(u.id)) order by u.full_name)
                   from users u where app.msg_in_group(u.id, v_id) and u.status = 'active' and not app.staff_is_test(u.id)) end);

  elsif p_call = 'read' then
    insert into msg_state (user_id, convo, read_at) values (p_user, v_convo, now())
      on conflict (user_id, convo) do update set read_at = now(), updated_at = now();
    return jsonb_build_object('ok', true);

  elsif p_call in ('pin', 'mute') then
    insert into msg_state (user_id, convo, pinned, muted) values (p_user, v_convo, p_call = 'pin' and coalesce((p ->> 'on')::boolean, true), p_call = 'mute' and coalesce((p ->> 'on')::boolean, true))
      on conflict (user_id, convo) do update set
        pinned = case when p_call = 'pin' then coalesce((p ->> 'on')::boolean, true) else msg_state.pinned end,
        muted = case when p_call = 'mute' then coalesce((p ->> 'on')::boolean, true) else msg_state.muted end, updated_at = now();
    return jsonb_build_object('ok', true);

  elsif p_call = 'typing' then
    insert into msg_typing (convo, user_id, at) values (v_convo, p_user, now()) on conflict (convo, user_id) do update set at = now();
    delete from msg_typing where at < now() - interval '1 hour';
    return jsonb_build_object('ok', true);

  elsif p_call = 'note' then
    if k = 'g' then raise exception 'A note belongs to a customer conversation' using errcode = '22023'; end if;
    if v_body = '' then raise exception 'Write the note first' using errcode = '22023'; end if;
    insert into msg_notes (convo, author_id, body) values (v_convo, p_user, left(v_body, 2000));
    return jsonb_build_object('ok', true);

  elsif p_call = 'assign' then
    if k = 'g' then raise exception 'A staff chat is not handed over' using errcode = '22023'; end if;
    v_other := nullif(p ->> 'to', '')::uuid;
    if v_other is null then
      delete from msg_assignments where convo = v_convo;
      return jsonb_build_object('ok', true);
    end if;
    if not app.msg_staff(v_other) or app.staff_is_test(v_other) and not app.staff_is_test(p_user) then raise exception 'Choose a staff member' using errcode = '22023'; end if;
    insert into msg_assignments (convo, user_id, note, assigned_by, assigned_at, reminded_at) values (v_convo, v_other, nullif(left(v_body, 1000), ''), p_user, now(), null)
      on conflict (convo) do update set user_id = excluded.user_id, note = excluded.note, assigned_by = p_user, assigned_at = now(), reminded_at = null;
    if v_body <> '' then insert into msg_notes (convo, author_id, body) values (v_convo, p_user, left('Handed to ' || app.staff_display_name(v_other) || ': ' || v_body, 2000)); end if;
    if v_other <> p_user then
      perform app.staff_alert('msg_handover', 'user', v_other, v_convo || ':' || extract(epoch from now())::bigint,
        app.staff_display_name(p_user) || ' handed you a conversation', coalesce(nullif(v_body, ''), 'Open Messages to reply.'),
        jsonb_build_object('assigned_to', v_other, 'path_staff', '/staff/messages?c=' || v_convo, 'path_admin', '/admin/messages?c=' || v_convo));
    end if;
    return jsonb_build_object('ok', true);

  elsif p_call = 'post' then
    if k <> 'g' then raise exception 'Posts are for staff chats' using errcode = '22023'; end if;
    if not app.msg_in_group(p_user, v_id) then raise exception 'Only members write in this chat' using errcode = '42501'; end if;
    if v_body = '' and v_file is null then raise exception 'Write the message first' using errcode = '22023'; end if;
    if length(v_body) > 4000 then raise exception 'Keep the message under 4,000 characters' using errcode = '22023'; end if;
    insert into msg_posts (group_id, author_id, body, file_id) values (v_id, p_user, v_body, v_file) returning id into v_post;
    insert into msg_state (user_id, convo, read_at) values (p_user, v_convo, now()) on conflict (user_id, convo) do update set read_at = now(), updated_at = now();
    delete from msg_typing where convo = v_convo and user_id = p_user;
    for rcp in select u.id from users u where u.status = 'active' and u.id <> p_user and app.msg_in_group(u.id, v_id)
                and not app.staff_is_test(u.id)
                and not exists (select 1 from msg_state s where s.user_id = u.id and s.convo = v_convo and s.muted) loop
      perform app.staff_alert('msg_staff_post', 'user', rcp.id, 'p' || v_post,
        app.staff_display_name(p_user) || ' in ' || (select case when g.kind = 'direct' then 'a direct chat' else g.name end from msg_groups g where g.id = v_id),
        left(coalesce(nullif(v_body, ''), 'Sent a file'), 200),
        jsonb_build_object('assigned_to', rcp.id, 'path_staff', '/staff/messages?c=' || v_convo, 'path_admin', '/admin/messages?c=' || v_convo));
    end loop;
    return jsonb_build_object('ok', true, 'id', v_post);

  elsif p_call = 'portal_reply' then
    -- a reply to a renter or an owner in their portal (and, for a renter, by email): through the functions that own it
    if k = 'r' then
      select b.id into v_gid from bookings b where b.renter_id = v_id
       order by (b.booking_number = coalesce(p ->> 'booking', '')) desc, (b.status::text in ('on_rent', 'confirmed', 'pending_payment', 'offered', 'requested')) desc, b.pickup_at desc limit 1;
      if v_gid is null then raise exception 'This renter has no booking to write about: reply by text' using errcode = '23514'; end if;
      if v_body = '' and v_file is not null then v_body := 'We sent you a file: open the booking''s messages in your account to see it.'; end if;
      v_out := app.staff_send_message(p_user, v_gid, nullif(p ->> 'subject', ''), v_body);
    elsif k = 'o' then
      v_problem := app.staff_message_problem(case when v_body = '' and v_file is not null then 'A file' else v_body end);
      if v_problem is not null then raise exception '%', v_problem using errcode = '23514'; end if;
      insert into messages (direction, channel, subject, body, to_address, user_id, owner_id, sent_by, status)
      select 'outbound', 'portal', coalesce(nullif(btrim(p ->> 'subject'), ''), 'A message from CarmaCars'), coalesce(nullif(v_body, ''), 'We sent you a file.'), o.email, o.user_id, o.id, p_user, 'delivered'
        from owners o where o.id = v_id
      returning jsonb_build_object('id', id) into v_out;
    else
      raise exception 'Reply to this conversation by text or in the chat' using errcode = '22023';
    end if;
    if v_file is not null then update msg_files set message_id = (v_out ->> 'id')::uuid where id = v_file; end if;
    insert into msg_state (user_id, convo, read_at) values (p_user, v_convo, now()) on conflict (user_id, convo) do update set read_at = now(), updated_at = now();
    delete from msg_typing where convo = v_convo and user_id = p_user;
    update msg_assignments set reminded_at = null where convo = v_convo;
    return jsonb_build_object('ok', true, 'id', v_out ->> 'id');

  elsif p_call = 'replied' then
    -- a reply sent by text or in the live chat (the website did it): mark read, stop typing
    insert into msg_state (user_id, convo, read_at) values (p_user, v_convo, now()) on conflict (user_id, convo) do update set read_at = now(), updated_at = now();
    delete from msg_typing where convo = v_convo and user_id = p_user;
    update msg_assignments set reminded_at = null where convo = v_convo;
    return jsonb_build_object('ok', true);

  elsif p_call = 'reply_target' then
    -- where a text reply goes: the phone thread the person last texted from (or a thread on their number)
    return jsonb_build_object('thread', (select a.thread_id from phone_activity a
       where (k = 'r' and a.renter_id = v_id) or (k = 'o' and a.owner_id = v_id) or (k = 'l' and a.lead_id = v_id) or (k = 'p' and a.thread_id = v_id)
       order by (a.direction = 'in') desc, a.started_at desc limit 1)
      , 'opted_out', case when k = 'r' then (select r2.sms_opt_out_at is not null from renters r2 where r2.id = v_id) else false end);

  elsif p_call = 'direct' then
    v_other := nullif(p ->> 'to', '')::uuid;
    if v_other is null or v_other = p_user or not app.msg_staff(v_other) then raise exception 'Choose a colleague' using errcode = '22023'; end if;
    insert into msg_groups (kind, name, direct_key, created_by)
    values ('direct', 'Direct chat', least(p_user::text, v_other::text) || ':' || greatest(p_user::text, v_other::text), p_user)
    on conflict (direct_key) do nothing;
    select g.id into v_gid from msg_groups g where g.direct_key = least(p_user::text, v_other::text) || ':' || greatest(p_user::text, v_other::text);
    insert into msg_group_members (group_id, user_id, added_by) values (v_gid, p_user, p_user), (v_gid, v_other, p_user) on conflict do nothing;
    return jsonb_build_object('key', 'g:' || v_gid);

  elsif p_call = 'group_create' then
    if not v_admin then raise exception 'An Admin makes a named group' using errcode = '42501'; end if;
    if nullif(btrim(coalesce(p ->> 'name', '')), '') is null then raise exception 'Name the group' using errcode = '22023'; end if;
    insert into msg_groups (kind, name, created_by) values ('group', left(btrim(p ->> 'name'), 80), p_user) returning id into v_gid;
    insert into msg_group_members (group_id, user_id, added_by)
    select v_gid, x::uuid, p_user from jsonb_array_elements_text(coalesce(p -> 'members', '[]'::jsonb)) x where app.msg_staff(x::uuid)
    union select v_gid, p_user, p_user
    on conflict do nothing;
    return jsonb_build_object('key', 'g:' || v_gid);

  elsif p_call = 'people' then
    -- colleagues to write to or hand over to (test accounts only to test accounts)
    return coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'name', app.sent_by_line(u.id)) order by u.full_name)
      from users u where u.status = 'active' and u.id <> p_user and app.msg_staff(u.id)
       and (not app.staff_is_test(u.id) or app.staff_is_test(p_user))), '[]'::jsonb);

  elsif p_call = 'quick_replies' then
    return coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'label', q.label, 'body', q.body) order by q.sort, q.label) from msg_quick_replies q), '[]'::jsonb);

  elsif p_call = 'quick_reply_save' then
    if not v_admin then raise exception 'An Admin edits the quick replies' using errcode = '42501'; end if;
    if nullif(p ->> 'id', '') is not null and coalesce((p ->> 'remove')::boolean, false) then
      delete from msg_quick_replies where id = (p ->> 'id')::uuid;
    elsif nullif(p ->> 'id', '') is not null then
      update msg_quick_replies set label = left(btrim(p ->> 'label'), 60), body = left(btrim(p ->> 'body'), 1000) where id = (p ->> 'id')::uuid;
    else
      insert into msg_quick_replies (label, body, created_by) values (left(btrim(p ->> 'label'), 60), left(btrim(p ->> 'body'), 1000), p_user);
    end if;
    return jsonb_build_object('ok', true);

  elsif p_call = 'file_add' then
    insert into msg_files (convo, path, name, type, bytes, kind, uploaded_by)
    values (v_convo, p ->> 'path', left(coalesce(nullif(btrim(p ->> 'name'), ''), 'file'), 200), p ->> 'type', (p ->> 'bytes')::int, p ->> 'kind', p_user)
    returning id into v_gid;
    return jsonb_build_object('id', v_gid);

  elsif p_call = 'file_get' then
    return (select jsonb_build_object('path', f.path, 'name', f.name, 'type', f.type) from msg_files f where f.id = nullif(p ->> 'id', '')::uuid and f.convo = v_convo);
  end if;
  raise exception 'Unknown Messages call %', p_call using errcode = '22023';
end $$;

-- what sits beside a customer conversation: the person, their bookings and lead, the buttons to act (staff links)
create function app.msg_context(p_user uuid, p_convo text) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  k text := split_part(p_convo, ':', 1);
  v_id uuid := split_part(p_convo, ':', 2)::uuid;
begin
  if k = 'r' then
    return (select jsonb_build_object('kind', 'renter', 'id', r.id, 'name', r.legal_name, 'first_name', app.msg_first(r.legal_name),
        'texts_stopped', r.sms_opt_out_at is not null,
        'bookings', coalesce((select jsonb_agg(jsonb_build_object('number', b.booking_number, 'status', b.status, 'car', app.vehicle_name(b.vehicle_id),
              'pickup_at', b.pickup_at, 'return_at', b.return_at, 'total_cents', b.total_due_at_booking_cents) order by b.pickup_at desc)
            from (select * from bookings b where b.renter_id = r.id order by b.pickup_at desc limit 6) b), '[]'::jsonb))
      from renters r where r.id = v_id);
  elsif k = 'o' then
    return (select jsonb_build_object('kind', 'owner', 'id', o.id, 'name', coalesce(o.corporation_name, o.legal_name), 'first_name', coalesce(o.first_name, app.msg_first(o.legal_name)),
        'cars', coalesce((select jsonb_agg(app.vehicle_name(v.id)) from vehicles v where v.owner_id = o.id and v.status::text not in ('exited', 'retired')), '[]'::jsonb))
      from owners o where o.id = v_id);
  elsif k = 'l' then
    return (select jsonb_build_object('kind', 'lead', 'id', l.id, 'name', l.name, 'first_name', app.msg_first(l.name), 'lead_kind', l.kind, 'status', l.status,
        'car', l.vehicle_text, 'assigned', (select u.full_name from users u where u.id = l.assigned_to), 'created_at', l.created_at)
      from leads l where l.id = v_id);
  elsif k = 'c' then
    return (select jsonb_build_object('kind', 'chat', 'id', c.id, 'number', c.number, 'name', c.name, 'first_name', app.msg_first(c.name), 'status', c.status,
        'page', c.page, 'booking', (select b.booking_number from bookings b where b.id = c.booking_id), 'lead_id', c.lead_id)
      from chat_conversations c where c.id = v_id);
  elsif k = 'p' then
    return (select jsonb_build_object('kind', 'number', 'id', t.id, 'name', t.name, 'opted_out', t.opted_out_at is not null) from phone_threads t where t.id = v_id);
  end if;
  return (select jsonb_build_object('kind', 'staff', 'group_kind', g.kind, 'name', g.name, 'team', g.team) from msg_groups g where g.id = v_id);
end $$;

-- ================================================================ 6. the renter's side (one conversation per booking)
create function public.server_msg_renter(p_user uuid, p_call text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_renter uuid := (select r.id from renters r where r.user_id = p_user and r.merged_into is null order by r.created_at limit 1);
  v_convo text;
  b bookings;
  v_out jsonb;
  v_file uuid := nullif(p ->> 'file_id', '')::uuid;
  v_body text := btrim(coalesce(p ->> 'body', ''));
begin
  if v_renter is null then return case when p_call = 'list' then jsonb_build_object('rows', '[]'::jsonb) else jsonb_build_object('n', 0) end; end if;
  v_convo := 'r:' || v_renter;
  if nullif(p ->> 'booking', '') is not null then
    select * into b from bookings x where x.booking_number = p ->> 'booking' and x.renter_id = v_renter;
    if b.id is null then raise exception 'Not your booking' using errcode = '42501'; end if;
  end if;
  if p_call = 'list' then
    return jsonb_build_object('texts_stopped', (select r.sms_opt_out_at is not null from renters r where r.id = v_renter), 'rows', coalesce((select jsonb_agg(x order by x.last_at desc nulls last) from (
      select b2.booking_number as booking, app.vehicle_name(b2.vehicle_id) as car, b2.status as status, b2.pickup_at,
             lm.body as last, lm.at as last_at, lm.direction as last_dir,
             (select count(*) from messages m where m.booking_id = b2.id and m.channel = 'portal' and m.direction = 'outbound'
                and m.occurred_at > greatest(coalesce((select s.read_at from msg_state s where s.user_id = p_user and s.convo = v_convo), '-infinity'::timestamptz), app.msg_epoch())) as unread
        from bookings b2
        left join lateral (select m.body, m.occurred_at as at, m.direction from messages m where m.booking_id = b2.id and m.channel = 'portal' and m.related_table is distinct from 'tasks'
                            and coalesce(m.template_code, '') <> 'T7' order by m.occurred_at desc limit 1) lm on true
       where b2.renter_id = v_renter and (lm.at is not null or b2.status::text in ('requested', 'offered', 'pending_payment', 'confirmed', 'on_rent'))
       limit 50) x), '[]'::jsonb));
  elsif p_call = 'unread' then
    return jsonb_build_object('n', (select count(*) from messages m where m.renter_id = v_renter and m.channel = 'portal' and m.direction = 'outbound'
      and m.occurred_at > greatest(coalesce((select s.read_at from msg_state s where s.user_id = p_user and s.convo = v_convo), '-infinity'::timestamptz), app.msg_epoch())));
  elsif p_call = 'thread' then
    if b.id is null then raise exception 'Choose a booking' using errcode = '22023'; end if;
    insert into msg_state (user_id, convo, read_at) values (p_user, v_convo, now()) on conflict (user_id, convo) do update set read_at = now(), updated_at = now();
    return jsonb_build_object('booking', b.booking_number, 'car', app.vehicle_name(b.vehicle_id), 'status', b.status,
      'items', coalesce((select jsonb_agg(jsonb_build_object('id', 'm' || m.id, 'dir', case when m.direction = 'inbound' then 'out' else 'in' end, 'channel', 'portal',
          'body', m.body, 'at', m.occurred_at, 'status', m.status,
          'by', case when m.direction = 'inbound' then null else coalesce(app.msg_first(u.full_name) || ', CarmaCars', 'CarmaCars') end,
          'file', (select jsonb_build_object('id', f.id, 'name', f.name, 'type', f.type, 'kind', f.kind, 'bytes', f.bytes) from msg_files f where f.message_id = m.id limit 1))
          order by m.occurred_at)
        from messages m left join users u on u.id = m.sent_by
       where m.booking_id = b.id and m.channel = 'portal' and m.related_table is distinct from 'tasks' and coalesce(m.template_code, '') <> 'T7'), '[]'::jsonb),
      -- our side typing, and whether the team read the renter's last message
      'typing', exists (select 1 from msg_typing t where t.convo = v_convo and t.user_id <> p_user and t.at > now() - interval '6 seconds'),
      'their_read', (select max(s.read_at) from msg_state s where s.convo = v_convo and s.user_id <> p_user));
  elsif p_call = 'send' then
    if b.id is null then raise exception 'Choose a booking' using errcode = '22023'; end if;
    if v_file is not null and not exists (select 1 from msg_files f where f.id = v_file and f.convo = v_convo and f.uploaded_by = p_user and f.message_id is null) then
      raise exception 'That file is not yours to send' using errcode = '22023';
    end if;
    if v_body = '' and v_file is not null then v_body := 'I sent a file.'; end if;
    v_out := app.renter_send_message(b.id, p_user, v_body);
    if v_file is not null then update msg_files set message_id = (v_out ->> 'id')::uuid where id = v_file; end if;
    delete from msg_typing where convo = v_convo and user_id = p_user;
    insert into msg_state (user_id, convo, read_at) values (p_user, v_convo, now()) on conflict (user_id, convo) do update set read_at = now(), updated_at = now();
    return jsonb_build_object('ok', true);
  elsif p_call = 'typing' then
    insert into msg_typing (convo, user_id, at) values (v_convo, p_user, now()) on conflict (convo, user_id) do update set at = now();
    return jsonb_build_object('ok', true);
  elsif p_call = 'stop_texts' then
    -- the renter stops (or restarts) our texts; booking emails and the portal carry on
    update renters set sms_opt_out_at = case when coalesce((p ->> 'on')::boolean, true) then coalesce(sms_opt_out_at, now()) else null end where id = v_renter;
    return jsonb_build_object('ok', true);
  elsif p_call = 'file_add' then
    insert into msg_files (convo, path, name, type, bytes, kind, uploaded_by)
    values (v_convo, p ->> 'path', left(coalesce(nullif(btrim(p ->> 'name'), ''), 'file'), 200), p ->> 'type', (p ->> 'bytes')::int, p ->> 'kind', p_user)
    returning jsonb_build_object('id', id) into v_out;
    return v_out;
  elsif p_call = 'file_get' then
    return (select jsonb_build_object('path', f.path, 'name', f.name, 'type', f.type) from msg_files f
             where f.id = nullif(p ->> 'id', '')::uuid and f.convo = v_convo
               and (f.uploaded_by = p_user or exists (select 1 from messages m where m.id = f.message_id and m.renter_id = v_renter and m.channel = 'portal')));
  end if;
  raise exception 'Unknown Messages call %', p_call using errcode = '22023';
end $$;

-- ================================================================ 7. the owner's side (one conversation with CarmaCars)
create function public.server_msg_owner(p_user uuid, p_call text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  o owners;
  v_convo text;
  v_id uuid;
  v_file uuid := nullif(p ->> 'file_id', '')::uuid;
  v_body text := btrim(coalesce(p ->> 'body', ''));
begin
  select * into o from owners x where x.user_id = p_user order by x.created_at limit 1;
  if o.id is null then raise exception 'Not an owner account' using errcode = '42501'; end if;
  v_convo := 'o:' || o.id;
  if p_call = 'unread' then
    return jsonb_build_object('n', (select count(*) from messages m where m.owner_id = o.id and m.renter_id is null and m.channel = 'portal' and m.direction = 'outbound'
      and m.occurred_at > greatest(coalesce((select s.read_at from msg_state s where s.user_id = p_user and s.convo = v_convo), '-infinity'::timestamptz), app.msg_epoch())));
  elsif p_call = 'thread' then
    insert into msg_state (user_id, convo, read_at) values (p_user, v_convo, now()) on conflict (user_id, convo) do update set read_at = now(), updated_at = now();
    return jsonb_build_object(
      'items', coalesce((select jsonb_agg(jsonb_build_object('id', 'm' || m.id, 'dir', case when m.direction = 'inbound' then 'out' else 'in' end, 'channel', 'portal',
          'body', m.body, 'at', m.occurred_at, 'status', m.status,
          'by', case when m.direction = 'inbound' then null else coalesce(app.msg_first(u.full_name) || ', CarmaCars', 'CarmaCars') end,
          'file', (select jsonb_build_object('id', f.id, 'name', f.name, 'type', f.type, 'kind', f.kind, 'bytes', f.bytes) from msg_files f where f.message_id = m.id limit 1))
          order by m.occurred_at)
        from messages m left join users u on u.id = m.sent_by
       where m.owner_id = o.id and m.renter_id is null and m.channel = 'portal'), '[]'::jsonb),
      'typing', exists (select 1 from msg_typing t where t.convo = v_convo and t.user_id <> p_user and t.at > now() - interval '6 seconds'),
      'their_read', (select max(s.read_at) from msg_state s where s.convo = v_convo and s.user_id <> p_user));
  elsif p_call = 'send' then
    if v_file is not null and not exists (select 1 from msg_files f where f.id = v_file and f.convo = v_convo and f.uploaded_by = p_user and f.message_id is null) then
      raise exception 'That file is not yours to send' using errcode = '22023';
    end if;
    if v_body = '' and v_file is not null then v_body := 'I sent a file.'; end if;
    if v_body = '' then raise exception 'Write the message first' using errcode = '22023'; end if;
    if length(v_body) > 4000 then raise exception 'Keep the message under 4,000 characters' using errcode = '22023'; end if;
    if (select count(*) from messages m where m.owner_id = o.id and m.direction = 'inbound' and m.channel = 'portal' and m.occurred_at > now() - interval '1 day') >= 30 then
      raise exception 'Too many messages today: call us instead' using errcode = '23514';
    end if;
    insert into messages (direction, channel, subject, body, user_id, owner_id, status)
    values ('inbound', 'portal', 'A message from your owner portal', v_body, p_user, o.id, 'received') returning id into v_id;
    if v_file is not null then update msg_files set message_id = v_id where id = v_file; end if;
    delete from msg_typing where convo = v_convo and user_id = p_user;
    perform app.staff_alert('msg_owner_wrote', 'message', v_id, 'wrote', coalesce(o.corporation_name, o.legal_name) || ' wrote in Messages', left(v_body, 200),
      jsonb_build_object('path_staff', '/staff/messages?c=' || v_convo, 'path_admin', '/admin/messages?c=' || v_convo));
    return jsonb_build_object('ok', true);
  elsif p_call = 'typing' then
    insert into msg_typing (convo, user_id, at) values (v_convo, p_user, now()) on conflict (convo, user_id) do update set at = now();
    return jsonb_build_object('ok', true);
  elsif p_call = 'file_add' then
    insert into msg_files (convo, path, name, type, bytes, kind, uploaded_by)
    values (v_convo, p ->> 'path', left(coalesce(nullif(btrim(p ->> 'name'), ''), 'file'), 200), p ->> 'type', (p ->> 'bytes')::int, p ->> 'kind', p_user)
    returning id into v_id;
    return jsonb_build_object('id', v_id);
  elsif p_call = 'file_get' then
    return (select jsonb_build_object('path', f.path, 'name', f.name, 'type', f.type) from msg_files f
             where f.id = nullif(p ->> 'id', '')::uuid and f.convo = v_convo);
  end if;
  raise exception 'Unknown Messages call %', p_call using errcode = '22023';
end $$;

-- ================================================================ 8. the reminder: a handed-over conversation that waits
create function app.job_msg_unanswered(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r record; n integer := 0; v_last record;
begin
  for r in select a.* from msg_assignments a loop
    begin
      select i.dir, i.at into v_last from app.msg_items(r.convo, 1) i;
      continue when v_last.dir is distinct from 'in' or v_last.at > p_now - interval '15 minutes' or (r.reminded_at is not null and r.reminded_at >= v_last.at);
      perform app.staff_alert('msg_unanswered', 'user', r.user_id, r.convo || ':' || extract(epoch from v_last.at)::bigint,
        'A conversation handed to you waits for a reply', 'The customer wrote ' || to_char(v_last.at at time zone 'America/Toronto', 'HH24:MI') || ' and nobody replied yet.',
        jsonb_build_object('assigned_to', r.user_id, 'path_staff', '/staff/messages?c=' || r.convo, 'path_admin', '/admin/messages?c=' || r.convo));
      update msg_assignments set reminded_at = p_now where convo = r.convo;
      n := n + 1;
    exception when others then raise warning 'msg reminder for % failed: %', r.convo, sqlerrm;
    end;
  end loop;
  return n;
end $$;

do $$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then return; end if;
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise warning 'pg_cron could not be created in this database (%): the Messages reminder job is not scheduled', sqlerrm;
    return;
  end;
  perform cron.schedule('carmacars-req982-msg-unanswered', '*/5 * * * *', $q$select app.job_msg_unanswered()$q$);
end $$;

-- ================================================================ 8b. the staff search box (REQ-984, edit 36)
-- "global search (booking number, name, plate) always at top": the staff portal's box. Office staff (every function may
-- open a booking's page) find bookings by number, renter name or plate; customer service, Fleet and Finance also renters
-- and cars; Sales and customer service the leads (Sales: theirs and the open ones nobody claimed). Field staff find the
-- bookings of their own jobs. Admins keep their own search (app.admin_search).
create function public.server_staff_search(p_user uuid, p_q text) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  q text := btrim(coalesce(p_q, ''));
  l text;
  n text;
  d text;
  v_office boolean := app.user_va_has(p_user, 'cs', 'finance', 'fleet', 'sales', 'growth');
  v_wide boolean := app.user_va_has(p_user, 'cs', 'finance', 'fleet');
  v_leads boolean := app.user_va_has(p_user, 'cs', 'sales');
  v_cs boolean := app.user_va_has(p_user, 'cs');
  v_field boolean := app.user_is_field(p_user);
begin
  if not (v_office or v_field) then raise exception 'Not permitted' using errcode = '42501'; end if;
  if length(q) < 2 then return jsonb_build_object('q', q, 'groups', '[]'::jsonb); end if;
  l := '%' || replace(replace(replace(lower(q), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  n := upper(regexp_replace(q, '[^A-Za-z0-9]', '', 'g'));
  d := nullif(regexp_replace(q, '\D', '', 'g'), '');
  return jsonb_build_object('q', q, 'groups', jsonb_build_array(
    jsonb_build_object('key', 'bookings', 'label', 'Bookings', 'rows', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('title', b.booking_number, 'sub', concat_ws(' · ', r.legal_name, app.vehicle_name(b.vehicle_id), replace(b.status::text, '_', ' ')),
                                  'href', case when v_office then '/staff/bookings/' || b.booking_number else '/staff/field' end) x
          from bookings b left join renters r on r.id = b.renter_id left join vehicles v on v.id = b.vehicle_id
         where ((n <> '' and upper(regexp_replace(b.booking_number, '[^A-Za-z0-9]', '', 'g')) like '%' || n || '%')
                or lower(coalesce(r.legal_name, '')) like l
                or (n <> '' and length(n) >= 3 and upper(regexp_replace(coalesce(v.plate, ''), '[^A-Za-z0-9]', '', 'g')) like '%' || n || '%'))
           and (v_office or exists (select 1 from field_jobs j where j.booking_id = b.id and j.assigned_to = p_user))
         order by b.pickup_at desc limit 8) s), '[]'::jsonb)),
    jsonb_build_object('key', 'renters', 'label', 'Renters', 'rows', case when not v_wide then '[]'::jsonb else coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('title', r.legal_name, 'sub', 'Renter', 'href', '/staff/renters?q=' || coalesce(r.legal_name, '')) x
          from renters r
         where lower(coalesce(r.legal_name, '')) like l or (v_cs and (lower(coalesce(r.email, '')) like l or (d is not null and length(d) >= 4 and regexp_replace(coalesce(r.mobile, ''), '\D', '', 'g') like '%' || d || '%')))
         order by r.created_at desc limit 8) s), '[]'::jsonb) end),
    jsonb_build_object('key', 'cars', 'label', 'Cars', 'rows', case when not v_wide then '[]'::jsonb else coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('title', app.vehicle_name(v.id), 'sub', concat_ws(' · ', 'plate ' || nullif(v.plate, ''), replace(v.status::text, '_', ' ')), 'href', '/staff/vehicles/' || v.id) x
          from vehicles v
         where (n <> '' and length(n) >= 3 and upper(regexp_replace(coalesce(v.plate, ''), '[^A-Za-z0-9]', '', 'g')) like '%' || n || '%')
            or lower(concat_ws(' ', v.year::text, v.make, v.model)) like l or lower(coalesce(v.fleet_number, '')) like l
         order by v.created_at desc limit 8) s), '[]'::jsonb) end),
    jsonb_build_object('key', 'leads', 'label', 'Leads', 'rows', case when not v_leads then '[]'::jsonb else coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('title', coalesce(nullif(le.name, ''), 'Lead'), 'sub', concat_ws(' · ', replace(le.kind, '_', ' '), replace(le.status, '_', ' ')), 'href', '/staff/sales-leads/' || le.id) x
          from leads le
         where (lower(coalesce(le.name, '')) like l or lower(coalesce(le.business_name, '')) like l)
           and (v_cs or le.assigned_to = p_user or le.assigned_to is null)
         order by le.created_at desc limit 8) s), '[]'::jsonb) end)));
end $$;

-- ================================================================ 9. grants
revoke all on function app.msg_team_member(uuid, text), app.msg_staff(uuid), app.msg_in_group(uuid, uuid), app.msg_can(uuid, text, boolean),
  app.msg_first(text), app.msg_list_rows(uuid, text), app.msg_items(text, integer), app.msg_context(uuid, text), app.job_msg_unanswered(timestamptz),
  public.server_msg(uuid, text, jsonb), public.server_msg_renter(uuid, text, jsonb), public.server_msg_owner(uuid, text, jsonb), public.server_staff_search(uuid, text) from public, anon, authenticated;
grant execute on function app.msg_team_member(uuid, text), app.msg_staff(uuid), app.msg_in_group(uuid, uuid), app.msg_can(uuid, text, boolean),
  app.msg_first(text), app.msg_list_rows(uuid, text), app.msg_items(text, integer), app.msg_context(uuid, text), app.job_msg_unanswered(timestamptz),
  public.server_msg(uuid, text, jsonb), public.server_msg_renter(uuid, text, jsonb), public.server_msg_owner(uuid, text, jsonb), public.server_staff_search(uuid, text) to service_role;
