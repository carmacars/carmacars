-- 7221_req1188_ai_answer_checks.sql
-- REQ-1188 (Abbas Dec 15 2026): "When people search with AI what they should do when they get into an accident ... I want to be
-- the first result". The weekly check asks ChatGPT, Gemini, Perplexity, Claude and Brave AI the same 30 accident questions
-- (web/src/features/accident-help/prompts.ts) on the owner's own subscriptions, never an API. One row is one question to one
-- engine on one day: was CarmaCars cited. Admin > Settings > Search > AI answers records a run and shows the share by week.
create table if not exists app.ai_answer_checks (
  id         bigint generated always as identity primary key,
  checked_on date not null,
  engine     text not null check (engine in ('chatgpt', 'gemini', 'perplexity', 'claude', 'brave')),
  prompt_no  integer not null check (prompt_no between 1 and 30),
  cited      boolean not null,
  note       text,
  by_user    uuid,
  created_at timestamptz not null default now(),
  unique (checked_on, engine, prompt_no)
);
comment on table app.ai_answer_checks is 'REQ-1188: was CarmaCars named in an AI engine''s answer to accident prompt N on that day (7221).';
alter table app.ai_answer_checks enable row level security;
revoke all on app.ai_answer_checks from public, anon, authenticated;
grant select, insert, update on app.ai_answer_checks to service_role;

-- p: {"engine": "chatgpt", "day": "2026-12-20", "cited": [1, 4, 9], "checked": 30}: every prompt 1..checked not in cited is recorded as not cited
create or replace function app.ai_check_record(p_admin uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_engine text := p ->> 'engine'; v_day date := coalesce((p ->> 'day')::date, (now() at time zone 'America/Toronto')::date); v_n integer := 0;
begin
  perform app.assert_admin(p_admin);
  if v_engine is null or v_engine not in ('chatgpt', 'gemini', 'perplexity', 'claude', 'brave') then raise exception 'unknown engine'; end if;
  insert into app.ai_answer_checks (checked_on, engine, prompt_no, cited, by_user)
  select v_day, v_engine, g, coalesce(g in (select (e)::integer from jsonb_array_elements_text(coalesce(p -> 'cited', '[]'::jsonb)) e), false), p_admin
    from generate_series(1, least(greatest(coalesce((p ->> 'checked')::integer, 30), 1), 30)) g
  on conflict (checked_on, engine, prompt_no) do update set cited = excluded.cited, by_user = excluded.by_user, created_at = now();
  get diagnostics v_n = row_count;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_admin, 'ai_answer_check', 'ai_answer_checks', v_engine, jsonb_build_object('day', v_day, 'prompts', v_n));
  return jsonb_build_object('ok', true, 'prompts', v_n);
end $$;

-- one row a week and engine: prompts asked, prompts where we were cited; last 12 weeks
create or replace function app.ai_check_weeks(p_admin uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  perform app.assert_admin(p_admin);
  return coalesce((select jsonb_agg(jsonb_build_object('week', w.week, 'engine', w.engine, 'asked', w.asked, 'cited', w.cited) order by w.week desc, w.engine)
    from (select date_trunc('week', checked_on)::date week, engine, count(*) asked, count(*) filter (where cited) cited
            from app.ai_answer_checks where checked_on > current_date - 84 group by 1, 2) w), '[]'::jsonb);
end $$;

create or replace function public.server_ai_check_record(p_admin uuid, p jsonb) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.ai_check_record(p_admin, p) $$;
create or replace function public.server_ai_check_weeks(p_admin uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$ select app.ai_check_weeks(p_admin) $$;
revoke all on function app.ai_check_record(uuid, jsonb), app.ai_check_weeks(uuid), public.server_ai_check_record(uuid, jsonb), public.server_ai_check_weeks(uuid) from public, anon, authenticated;
grant execute on function app.ai_check_record(uuid, jsonb), app.ai_check_weeks(uuid), public.server_ai_check_record(uuid, jsonb), public.server_ai_check_weeks(uuid) to service_role;
