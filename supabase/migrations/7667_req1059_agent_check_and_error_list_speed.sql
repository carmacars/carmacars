-- 7667 (REQ-1059, Dec 25 2026): two reads that reached the 8 second limit of the database.
--   1. app.agent_waits (7563): the agents' 5-minute check read every conversation three times (the Messages list, a summary, the
--      last words) and compared every pair of people. It took under 2 s before 7563 and about 7.3 s after it, so a run failed as
--      soon as anything else was busy. The list's own read is used now, and only people who share an email or phone are compared.
--      The answer is the same.
--   2. app.site_errors (6599, 7405): three times per line it read the whole list again, so the time grew with the square of the
--      number of different errors. It now goes over the errors once.
-- Both start from the live definitions (no later patch).

create or replace function app.agent_waits(p_viewer uuid, p_now timestamptz) returns table (convo text, kind text, title text, ref text, waiting timestamptz, said text, also text)
language plpgsql stable security definer set search_path = public, app, pg_temp set jit to 'off' as $$
#variable_conflict use_column
begin
  return query
  with every as materialized (
    -- 7667: the list has read each conversation: its last item is theirs (in), ours (out: nobody waits) or a note (then read once more)
    select l.convo, l.kind, l.title, l.ref, l.waiting_since as waiting, l.said, l.last_in from (
        select x.convo, x.kind, x.title, x.ref,
               case when x.last_dir = 'in' then x.waiting_since else s.first_in_after end as waiting_since,
               case when x.last_dir = 'in' then x.last_body end as said,
               case when x.last_dir = 'in' then x.last_at end as last_in
          from app.msg_list_rows(p_viewer) x
          left join lateral (select m.first_in_after from app.msg_summary(x.convo, null) m where x.last_dir not in ('in', 'out')) s on true
         where x.kind in ('r', 'o', 'l', 'p', 'c')) l
     where l.waiting_since > p_now - interval '14 days'
       -- a closed chat counts only when the reply can reach the visitor (the same test as app.api_msg_reply)
       and (l.kind <> 'c' or exists (select 1 from chat_conversations c where c.id = split_part(l.convo, ':', 2)::uuid
                                      and (c.status <> 'closed' or c.phone is not null or c.email is not null)))
    union all
    select 'e:' || m.id, 'e', m.name, null, m.waiting, null, null from app.email_waits(p_now) m
  ), w as materialized (
    select v.convo, v.kind, v.title, v.ref, v.waiting, app.convo_person(v.convo) as who, position(v.kind in 'crolpe') as rank,
           coalesce(v.said, i.body) as said, coalesce(v.last_in, i.at) as last_in
      from every v
      left join lateral (select q.body, q.at from app.msg_items_raw(v.convo, 60) q where v.last_in is null and q.dir = 'in' order by q.at desc limit 1) i on true
  ), runs as materialized (
    select split_part(e.source_ref, '@', 1) as convo, e.source_ref, e.status, e.created_at, e.finished_at from agent_escalations e
     where e.source = 'inbox' and e.created_at > p_now - interval '14 days' and e.source_ref like '%@%'
       and not app.agent_paused_unread(e.role, e.status, e.outcome, e.finished_at)   -- 7423
  ), ran as materialized (
    select c.convo, app.convo_person(c.convo) as who from (select distinct r.convo from runs r) c
  ), known as materialized (   -- 7667: each conversation with each email and phone it is with
    select n.convo, n.who, t.key from (select w.convo, w.who from w union select ran.convo, ran.who from ran) n cross join lateral unnest(n.who) t(key)
  ), peers as materialized (   -- the other conversations of the same person
    select distinct a.convo, b.convo as other from known a join known b on b.key = a.key and b.convo <> a.convo where app.same_person(a.who, b.who)
  ), tired as materialized (   -- 7423: a chat, lead or email with 4 runs in 24 hours, one handed back in the last 12: its person has it (counted for the person)
    select n.convo from (select w.convo, w.convo as other from w where w.kind in ('c', 'l', 'e')
                         union all select p.convo, p.other from peers p where left(p.other, 1) = left(p.convo, 1) and left(p.convo, 1) in ('c', 'l', 'e')) n
      join runs r on r.convo = n.other
     where r.finished_at > p_now - interval '24 hours'
     group by n.convo
    having count(*) >= 4 and bool_or(r.status = 'handed_back' and r.finished_at > p_now - interval '12 hours')
  ), free as materialized (
    select w.* from w
     where w.waiting < p_now - interval '10 minutes'
       -- queued before (any outcome) for this wait, or still open for this conversation
       and not exists (select 1 from runs r where r.convo = w.convo
                         and (r.source_ref = w.convo || '@' || floor(extract(epoch from w.waiting))::bigint
                              or r.status in ('queued', 'running')
                              -- a run that covers their last words covers a wait that only looks older because leads were joined
                              or (w.kind in ('l', 'e') and (r.created_at >= w.last_in or (r.status = 'handed_back' and r.finished_at >= w.last_in and w.waiting <= r.created_at)))
                              -- 7393 (REQ-1276): handed back in the last 12 hours, a person owns it (7423: not a chat, a lead or an email)
                              or (r.status = 'handed_back' and r.finished_at > p_now - interval '12 hours' and w.kind not in ('c', 'l', 'e'))))
       -- the same person in another conversation: an item is open, or one was made after they last wrote (it named this conversation too)
       and not exists (select 1 from peers n join runs r on r.convo = n.other
                        where n.convo = w.convo and (left(n.other, 1) <> w.kind or w.kind = 'l')
                          and (r.status in ('queued', 'running') or (r.created_at >= w.last_in and r.status not in ('failed', 'cancelled'))
                               or (r.status = 'handed_back' and r.finished_at >= w.last_in and w.waiting <= r.created_at)))
       and not exists (select 1 from tired t where t.convo = w.convo)
  )
  select f.convo, f.kind, f.title, f.ref, f.waiting, f.said,
         (select string_agg(o.convo, ', ' order by o.rank) from peers n join w o on o.convo = n.other where n.convo = f.convo and o.kind <> f.kind)
    from free f
   where not exists (select 1 from peers n join free g on g.convo = n.other
                      where n.convo = f.convo and g.rank < f.rank
                       -- a lead waits for the other item only when an agent that takes that item is on
                       and (g.kind = 'l' or f.kind <> 'l' or app.agent_role_for(coalesce(g.said, '')) = 'sales'
                            or exists (select 1 from agent_roles c where c.role = 'cs' and c.enabled and c.user_id is not null)))
   order by f.waiting
   limit 80;
end $$;

create or replace function app.site_errors(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_hours integer := least(greatest(coalesce(nullif(p ->> 'hours', '')::integer, 24), 1), 720);
  v_kind text := nullif(btrim(coalesce(p ->> 'kind', '')), '');
  v_path text := nullif(btrim(coalesce(p ->> 'path', '')), '');
  v_limit integer := least(greatest(coalesce(nullif(p ->> 'limit', '')::integer, 100), 1), 500);
  v jsonb;
begin
  if not app.user_is_admin(p_by) then raise exception 'Only an Admin reads the site''s errors' using errcode = '42501'; end if;
  if v_kind is not null and v_kind not in ('all', 'real', 'server', 'crash', 'network', 'transition', 'stale_build', 'translation', 'foreign', 'load_test') then
    raise exception 'kind: all, real (server and crash, the default), server, crash, network, transition, stale_build, translation, foreign or load_test' using errcode = '22023';
  end if;
  with e as materialized (
    select regexp_replace(split_part(e.path, '?', 1), '/([0-9a-fA-F-]{36}|[A-Za-z]{1,4}-[0-9]{3,}|[0-9]{3,}|[A-Za-z0-9_-]{20,})(?=/|$)', '/:id', 'g') page,
           e.message raw, e.kind, e.created_at, e.user_id, coalesce(e.user_id::text, e.visitor, md5(coalesce(e.ua, ''))) who, e.digest
      from client_errors e
     where e.created_at > now() - make_interval(hours => v_hours)
       and (case coalesce(v_kind, 'real') when 'all' then true when 'real' then e.kind in ('server', 'crash') else e.kind = v_kind end)
       and (v_path is null or e.path like v_path || '%')
  ), said as materialized (   -- each exact message is masked once, each person looked up once
    select x.raw, left(app.redact_text(regexp_replace(x.raw, 'https://react\.dev/errors/([0-9]+)[^ ]*', 'react.dev/errors/\1', 'g')), 300) msg from (select distinct raw from e) x
  ), roles as materialized (
    select x.user_id, app.viewer_role(x.user_id) role from (select distinct user_id from e where user_id is not null) x
  ), g as (   -- 7667: one pass over the errors; it read the whole list again three times for every line
    select e.page, s.msg, count(*) n, count(distinct e.who) people, min(e.created_at) first_seen, max(e.created_at) last_seen,
           array_agg(distinct e.kind) kinds, array_agg(distinct coalesce(ro.role, 'visitor')) roles,
           (array_agg(e.digest order by e.created_at desc) filter (where e.digest is not null))[1] digest
      from e join said s on s.raw = e.raw left join roles ro on ro.user_id = e.user_id
     group by e.page, s.msg
  )
  select jsonb_build_object('hours', v_hours, 'kind', coalesce(v_kind, 'real'),
    'total', coalesce((select sum(n) from g), 0), 'groups', (select count(*) from g),
    'by_kind', coalesce((select jsonb_object_agg(kind, n) from (select kind, count(*) n from e group by kind) k), '{}'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_build_object('page', page, 'message', msg, 'count', n, 'people', people, 'first_seen', first_seen,
                        'last_seen', last_seen, 'kinds', to_jsonb(kinds), 'roles', to_jsonb(roles), 'digest', digest) order by n desc, last_seen desc)
                       from (select * from g order by n desc, last_seen desc limit v_limit) x), '[]'::jsonb),
    'note', 'Browser errors and the server''s own (kind server, since 4701). The Worker''s logs outside the app (Cloudflare) are not here.')
    into v;
  return v;
end $$;
