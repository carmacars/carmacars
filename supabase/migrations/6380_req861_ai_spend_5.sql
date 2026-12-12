-- REQ-861 (Abbas, Dec 11 2026: "I think you should alert me at $5 spend, because it's not really worth more than $5"):
-- the paid AI API's monthly lines move from US$20 alert / US$40 stop (6254) to US$5 alert / US$6 stop. At the stop the
-- site skips the API for background work (copy, values, scoring, transcripts) until the next Toronto month; a person's
-- call still runs. Same function as 6254 (no later patch), only the two lines and the stop To do's wording change.
create or replace function app.ai_spend(p_now timestamptz default now()) returns jsonb
language plpgsql volatile security definer set search_path = public, app, pg_temp as $$
declare
  v_month date := date_trunc('month', p_now at time zone 'America/Toronto')::date;
  v_start timestamptz := (v_month::timestamp) at time zone 'America/Toronto';
  v_key text := to_char(v_month, 'YYYY-MM');
  v_usd numeric;
  v_alert constant numeric := 5;
  v_stop constant numeric := 6;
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
            format('The paid AI API has cost about US$%s since %s. Background AI work (copy, values, scoring, transcripts) waits until next month; chat and live checks keep running. The lines (US$%s alert, US$%s stop) are set in app.ai_spend; a change is a small migration.',
                   round(v_usd, 2), to_char(v_month, 'Mon FMDD'), v_alert, v_stop),
            'urgent', 'open', 'ai_spend_stop:' || v_key)
    on conflict do nothing;
  end if;
  return jsonb_build_object('usd', round(v_usd, 4), 'alert_usd', v_alert, 'stop_usd', v_stop, 'stopped', v_usd >= v_stop, 'month', v_key);
end $$;
