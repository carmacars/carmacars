-- REQ-836 (Abbas, Dec 7 2026): the site's AI moves to a paid API (Cloudflare Workers AI). Spend guard:
--   1. app.ai_served keeps each call's cost (usd, from the call's token counts and the model's price) and 40 days of rows
--      (a calendar month is summed from it).
--   2. public.server_ai_spend(): this month's API spend (Toronto calendar month). At US$20 it opens one Admin To do, at
--      US$40 another (urgent) and answers stopped = true: the site then skips the API for background work (photos are
--      never on it; chat, live checks and every call a person waits for keep running).
alter table app.ai_served add column usd numeric(12,6) check (usd >= 0);
comment on column app.ai_served.usd is 'REQ-836: what the paid AI API charged for this call (token counts x the model''s price); null for free providers.';

create or replace function public.server_ai_served(p jsonb) returns void
language plpgsql volatile security definer set search_path = public, app, pg_temp as $$
begin
  insert into app.ai_served (purpose, provider, ok, reason, model, ms, usd)
  values (left(coalesce(nullif(p ->> 'purpose', ''), 'unknown'), 60),
          case when p ->> 'provider' in ('workers_ai', 'local', 'gemini', 'claude') then p ->> 'provider' else 'none' end,
          coalesce((p ->> 'ok')::boolean, false), left(p ->> 'reason', 40), left(p ->> 'model', 120),
          greatest(0, least(coalesce((p ->> 'ms')::numeric, 0), 2000000000))::integer,
          case when p ->> 'usd' ~ '^[0-9]+(\.[0-9]+)?$' then least((p ->> 'usd')::numeric, 100) end);
  -- about one call in a hundred removes what is older than 40 days (a whole month stays summable)
  if random() < 0.01 then delete from app.ai_served where at < now() - interval '40 days'; end if;
end $$;

create function app.ai_spend(p_now timestamptz default now()) returns jsonb
language plpgsql volatile security definer set search_path = public, app, pg_temp as $$
declare
  v_month date := date_trunc('month', p_now at time zone 'America/Toronto')::date;
  v_start timestamptz := (v_month::timestamp) at time zone 'America/Toronto';
  v_key text := to_char(v_month, 'YYYY-MM');
  v_usd numeric;
  v_alert constant numeric := 20;
  v_stop constant numeric := 40;
begin
  select coalesce(sum(usd), 0) into v_usd from app.ai_served where at >= v_start and at <= p_now and usd is not null;
  if v_usd >= v_alert and not exists (select 1 from tasks where dedupe_key = 'ai_spend_alert:' || v_key) then
    insert into tasks (queue, task_type, title, detail, priority, status, dedupe_key)
    values ('admin', 'ai_spend', format('AI spend passed US$%s this month', v_alert),
            format('The paid AI API (Cloudflare Workers AI) has cost about US$%s since %s. At US$%s the site stops background AI work (copy, values, scoring, transcripts) until next month; chat and live checks keep running. Spend per feature: Admin > Settings > Usage, or the Cloudflare dashboard (Workers AI).',
                   round(v_usd, 2), to_char(v_month, 'Mon FMDD'), v_stop),
            'high', 'open', 'ai_spend_alert:' || v_key)
    on conflict do nothing;
  end if;
  if v_usd >= v_stop and not exists (select 1 from tasks where dedupe_key = 'ai_spend_stop:' || v_key) then
    insert into tasks (queue, task_type, title, detail, priority, status, dedupe_key)
    values ('admin', 'ai_spend', format('AI spend reached US$%s: background AI stopped', v_stop),
            format('The paid AI API has cost about US$%s since %s. Background AI work (copy, values, scoring, transcripts) waits until next month; chat and live checks keep running. The lines (US$20 alert, US$40 stop) are set in app.ai_spend; a change is a small migration.',
                   round(v_usd, 2), to_char(v_month, 'Mon FMDD')),
            'urgent', 'open', 'ai_spend_stop:' || v_key)
    on conflict do nothing;
  end if;
  return jsonb_build_object('usd', round(v_usd, 4), 'alert_usd', v_alert, 'stop_usd', v_stop, 'stopped', v_usd >= v_stop, 'month', v_key);
end $$;

create function public.server_ai_spend() returns jsonb
language sql volatile security definer set search_path = public, app, pg_temp as $$ select app.ai_spend() $$;

revoke all on function app.ai_spend(timestamptz), public.server_ai_spend() from public, anon, authenticated;
grant execute on function public.server_ai_spend(), app.ai_spend(timestamptz) to service_role;
