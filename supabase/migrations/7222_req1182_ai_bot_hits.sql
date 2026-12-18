-- 7222_req1182_ai_bot_hits.sql
-- REQ-1182 (Abbas Dec 15 2026): "I want to show up for every AI, not just ChatGPT." Proof that each AI and search bot comes and
-- is answered: the website counts answers per bot (user agent token, not verified: these companies publish address lists, not
-- host names) per minute and logs "[web] aibot {json}"; the heal agent hands the minutes to app.heal_agent_ai_bots.
-- Kept apart from crawler_minutes (6020), which holds the verified Google and Bing figures the self-healing engine reads.
create table if not exists app.ai_bot_minutes (
  minute timestamptz not null,
  bot    text not null check (bot ~ '^[A-Za-z0-9-]{2,40}$'),
  hits   integer not null default 0 check (hits >= 0),
  e5xx   integer not null default 0 check (e5xx >= 0),
  e4xx   integer not null default 0 check (e4xx >= 0),
  primary key (minute, bot)
);
alter table app.ai_bot_minutes enable row level security;
revoke all on app.ai_bot_minutes from public, anon, authenticated;
grant select, insert, update, delete on app.ai_bot_minutes to service_role;

create or replace function app.heal_agent_ai_bots(p jsonb, p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare t record; n int := 0; v_m timestamptz;
begin
  if jsonb_typeof(p) = 'array' then
    for t in select x from jsonb_array_elements(p) x limit 120 loop
      continue when coalesce(t.x ->> 'm', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:00(\.000)?Z$' or coalesce(t.x ->> 'b', '') !~ '^[A-Za-z0-9-]{2,40}$'
        or coalesce(t.x ->> 'hits', '') !~ '^[0-9]{1,9}$' or coalesce(t.x ->> 'e5xx', '0') !~ '^[0-9]{1,9}$' or coalesce(t.x ->> 'e4xx', '0') !~ '^[0-9]{1,9}$';
      begin v_m := (t.x ->> 'm')::timestamptz; exception when others then continue; end;
      continue when v_m < p_now - interval '3 hours' or v_m > p_now + interval '5 minutes';
      -- the same minute read again (the agent reads the last 3 minutes of the log) replaces itself
      insert into app.ai_bot_minutes (minute, bot, hits, e5xx, e4xx)
      values (v_m, t.x ->> 'b', (t.x ->> 'hits')::int, coalesce((t.x ->> 'e5xx')::int, 0), coalesce((t.x ->> 'e4xx')::int, 0))
      on conflict (minute, bot) do update set hits = excluded.hits, e5xx = excluded.e5xx, e4xx = excluded.e4xx;
      n := n + 1;
    end loop;
  end if;
  delete from app.ai_bot_minutes where minute < p_now - interval '35 days';
  return n;
end $$;

-- the last 7 days by bot: answers, good answers (not 4xx or 5xx), server errors, and the last time the bot came
create or replace function app.ai_bot_week(p_admin uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  perform app.assert_admin(p_admin);
  return coalesce((select jsonb_agg(jsonb_build_object('bot', d.bot, 'hits', d.hits, 'ok', d.hits - d.e4 - d.e5, 'e5xx', d.e5, 'last', d.last) order by d.hits desc)
    from (select bot, sum(hits) hits, sum(e4xx) e4, sum(e5xx) e5, max(minute) last from app.ai_bot_minutes where minute > now() - interval '7 days' group by bot) d), '[]'::jsonb);
end $$;
create or replace function public.server_ai_bot_week(p_admin uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$ select app.ai_bot_week(p_admin) $$;

revoke all on function app.heal_agent_ai_bots(jsonb, timestamptz), app.ai_bot_week(uuid), public.server_ai_bot_week(uuid) from public, anon, authenticated;
grant execute on function app.heal_agent_ai_bots(jsonb, timestamptz), app.ai_bot_week(uuid), public.server_ai_bot_week(uuid) to service_role;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'heal_agent') then grant execute on function app.heal_agent_ai_bots(jsonb, timestamptz) to heal_agent; end if;
end $$;
