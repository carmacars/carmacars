-- 7800 (REQ-1429, Dec 26 2026): the live chat shows cars as cards with "I like it" and "Not for me". What the visitor taps,
-- and the car type and dates they asked for, are kept: the assistant leaves out what was turned down, Sales reads it beside
-- the chat and on the renter's page. A card's data is kept in the message (meta.ui); the visitor's read now returns it.

create table public.car_tastes (
  visitor_id uuid not null,
  slug text not null check (length(slug) between 1 and 120),
  liked boolean not null,
  conversation_id uuid references public.chat_conversations (id) on delete set null,
  at timestamptz not null default now(),
  primary key (visitor_id, slug)
);
create index car_tastes_conversation_idx on public.car_tastes (conversation_id);
alter table public.car_tastes enable row level security;
-- a visitor's own taps, not money or status: no audit trail; browsers never write it
revoke all on public.car_tastes from public, anon, authenticated;
grant select on public.car_tastes to authenticated;
grant select, insert, update, delete on public.car_tastes to service_role;
create policy admin_all on public.car_tastes for select to authenticated using (app.is_admin());

-- what one visitor (or the renter they are) liked and turned down, and what they asked for last
create function app.car_picks(p_visitor uuid, p_renter uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  return (
  with mine as (
    select distinct on (t.slug) t.slug, t.liked, t.at from car_tastes t
     where t.visitor_id = p_visitor
        or (p_renter is not null and t.conversation_id in (select id from chat_conversations where renter_id = p_renter))
     order by t.slug, t.at desc),
  named as (
    select m.*, coalesce((select concat_ws(' ', v.year, v.make, v.model) from vehicle_listings l join vehicles v on v.id = l.vehicle_id where l.slug = m.slug), m.slug) as name from mine m)
  select jsonb_build_object(
    'liked', coalesce((select jsonb_agg(slug order by at desc) from named where liked), '[]'::jsonb),
    'passed', coalesce((select jsonb_agg(slug order by at desc) from named where not liked), '[]'::jsonb),
    'liked_names', coalesce((select jsonb_agg(name order by at desc) from named where liked), '[]'::jsonb),
    'passed_names', coalesce((select jsonb_agg(name order by at desc) from named where not liked), '[]'::jsonb),
    'wants', coalesce((select c.wants from chat_conversations c
                        where (c.visitor_id = p_visitor or (p_renter is not null and c.renter_id = p_renter)) and c.wants <> '{}'::jsonb
                        order by c.last_message_at desc nulls last limit 1), '{}'::jsonb)));
end $$;
revoke all on function app.car_picks(uuid, uuid) from public, anon, authenticated;
grant execute on function app.car_picks(uuid, uuid) to service_role;

-- the chat's secret decides whose picks: keep what was just asked for (p_wants), then read
create function public.server_chat_picks(p_token text, p_wants jsonb default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  c chat_conversations;
begin
  select * into c from chat_conversations where token = p_token;
  if c.id is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if p_wants is not null and p_wants <> '{}'::jsonb then
    update chat_conversations set wants = wants || jsonb_strip_nulls(jsonb_build_object(
      'class', left(p_wants ->> 'class', 40), 'seats', (p_wants ->> 'seats')::integer, 'from', left(p_wants ->> 'from', 10), 'to', left(p_wants ->> 'to', 10)))
     where id = c.id;
  end if;
  return jsonb_build_object('ok', true) || app.car_picks(coalesce(c.visitor_id, c.id), c.renter_id);
end $$;

-- "I like it" (true), "Not for me" (false), taken back (null). Only a car the site has; 200 a visitor at most.
create function public.server_chat_taste(p_token text, p_slug text, p_liked boolean) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  c chat_conversations;
  v uuid;
begin
  select * into c from chat_conversations where token = p_token;
  if c.id is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  v := coalesce(c.visitor_id, c.id);
  if p_liked is null then
    delete from car_tastes where visitor_id = v and slug = p_slug;
  elsif exists (select 1 from vehicle_listings l where l.slug = p_slug and l.status = 'published')
        and (select count(*) from car_tastes t where t.visitor_id = v) < 200 then
    insert into car_tastes (visitor_id, slug, liked, conversation_id) values (v, p_slug, p_liked, c.id)
    on conflict (visitor_id, slug) do update set liked = excluded.liked, conversation_id = excluded.conversation_id, at = now();
  end if;
  return jsonb_build_object('ok', true) || app.car_picks(v, c.renter_id);
end $$;

-- the renter's page in Admin
create function public.server_renter_picks(p_renter uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.car_picks(null, p_renter)
$$;
revoke all on function public.server_chat_picks(text, jsonb), public.server_chat_taste(text, text, boolean), public.server_renter_picks(uuid) from public, anon, authenticated;
grant execute on function public.server_chat_picks(text, jsonb), public.server_chat_taste(text, text, boolean), public.server_renter_picks(uuid) to service_role;

create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '7800: "%" is not once in %', p_old, p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

-- the visitor's read carries the cards and buttons of a message
select pg_temp.patch_fn('app.chat_messages_json_pre0370(uuid, bigint, boolean)',
  $a$else '{}'::jsonb end
           order by m.id)$a$,
  $b$else case when m.meta ? 'ui' then jsonb_build_object('ui', m.meta -> 'ui') else '{}'::jsonb end end
           order by m.id)$b$);
-- staff read the picks beside the chat
select pg_temp.patch_fn('app.chat_thread(uuid, jsonb)',
  $a$'session', case when s.id is not null$a$,
  $b$'picks', app.car_picks(coalesce(c.visitor_id, c.id), c.renter_id),
    'session', case when s.id is not null$b$);

-- last: the table every page's chat writes to is locked until the file ends
alter table public.chat_conversations add column wants jsonb not null default '{}'::jsonb;
