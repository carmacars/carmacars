-- 5234: the usage figures, banners and alerts match where things run now (REQ-159, the owner Nov 28 12:26: "If SES is
-- working and the server switched to Cloudflare, then make sure the old emails and alerts and stuff on the portals are all
-- reflecting that."; tests: supabase/tests/99_ops_usage_setup.sql). SCHEMA_MARKER 5234.
-- The website runs on the company server (not on a Cloudflare Worker) and email goes through Amazon SES first. Admin still
-- showed "Website CPU time at 1000%" (the month's Worker figures, the website's traffic before the move), "Cloudflare Email
-- Service is turned off" and "resend_day at level 100" (Resend's day before SES sent). Now:
--   1. Website CPU time (Cloudflare Worker) is off: no website traffic runs on a Worker. Worker requests stay, for what
--      still runs on Cloudflare Workers (the inbound email forwarder, the standby Worker); the figure is the account's own.
--   2. Cloudflare Email Service's figure is off while the Program setting email_cloudflare_enabled is off.
--   3. Resend's figures say what still goes through Resend: the fallback, marketing and Supabase Auth's sign-in emails.
--   4. New: Amazon SES emails a day (against email_ses_daily_max) and the company server's disk (the heal agent's report).
--   5. The open alerts of the figures above, raised by the traffic before the move, are closed with the reason.
-- Re-run safe: create or replace, on conflict, updates by key.
set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

-- ================================================================ a percent figure (the server's disk)
alter table usage_services drop constraint if exists usage_services_unit_check;
alter table usage_services add constraint usage_services_unit_check check (unit in ('neurons', 'requests', 'cpu_ms', 'transformations', 'emails', 'bytes', 'microusd', 'minutes', 'texts', 'percent'));

create or replace function app.usage_fmt(p_unit text, p_value numeric) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select case p_unit
    when 'bytes' then case when p_value >= 1073741824 then to_char(round(p_value / 1073741824.0, 2), 'FM999,990.00') || ' GB'
                           else to_char(round(p_value / 1048576.0), 'FM999,999,990') || ' MB' end
    when 'microusd' then 'US$' || to_char(round(p_value / 1000000.0, 2), 'FM999,990.00')
    when 'cpu_ms' then to_char(round(p_value), 'FM999,999,999,990') || ' CPU ms'
    when 'percent' then to_char(round(p_value), 'FM990') || '%'
    else to_char(round(p_value), 'FM999,999,999,990') || ' ' || p_unit end
$$;

-- ================================================================ the figures
update usage_services set enabled = false,
       label = 'Website CPU time (Cloudflare Worker, retired)',
       measured_by = 'Off since the website moved to the company server (Nov 2026, REQ-159): no website traffic runs on a Cloudflare Worker.'
 where service = 'workers_cpu';
update usage_services set
       label = 'Cloudflare Worker requests (inbound email forwarder, standby Worker; the website runs on the company server)',
       measured_by = 'Cloudflare''s analytics (workersInvocationsAdaptive) for the whole account, reported every hour by the usage workflow. Since the website moved to the company server only the inbound email forwarder and the standby Worker run there.' where service = 'workers_requests';
update usage_services set enabled = coalesce((select s.email_cloudflare_enabled from app.settings() s), false),
       label = 'Emails this month (Cloudflare Email Service, off unless Program settings turn it on)'
 where service = 'cf_email';
update usage_services set label = 'Emails today through Resend (fallback, marketing, sign-in)',
       measured_by = 'The outbox''s emails Resend sent (when Amazon SES refused one, and marketing) and Supabase Auth''s sign-in emails (the same Resend account). Amazon SES sends booking, payment, account, staff and owner email first.'
 where service = 'resend_day';
update usage_services set label = 'Emails this month through Resend (fallback, marketing, sign-in)',
       measured_by = 'The outbox''s emails Resend sent (when Amazon SES refused one, and marketing) and Supabase Auth''s sign-in emails. Amazon SES sends booking, payment, account, staff and owner email first.'
 where service = 'resend_month';

insert into usage_services (service, label, provider, unit, period, included, unlimited, warn_bps, pause_mode, usd_per_unit, price_text, upgrade_text,
                            measured_by, when_used_up, enabled, sort)
values ('ses_day', 'Emails today (Amazon SES)', 'Amazon', 'emails', 'day', 5000, false, 8000, 'alert', 0.0001,
        'Amazon SES, paid per use: about US$0.10 per 1,000 emails (the owner approved it). The day''s maximum is the Program setting email_ses_daily_max.',
        'Raise email_ses_daily_max in Program settings (the SES account allows 50,000 a day).',
        'The outbox''s emails sent through Amazon SES (provider ses:), each Toronto day; the included number is email_ses_daily_max.',
        'Past the day''s maximum the emails go through Resend''s free plan; when that is used too, booking, payment and sign-in emails go first and the others wait.', true, 45),
       ('server_disk', 'Company server disk used', 'Company server', 'percent', 'size', 100, false, 8000, 'alert', null,
        'Not billed by use: the server has a fixed monthly price.',
        'Clean up old files and backups, or move to a larger disk.',
        'The heal agent''s report of the server (heal_server_state.disk_pct), every minute; empty when it has not reported for 2 hours.',
        'A full disk stops the database and the website from saving anything. The heal agent frees space at 85% (playbook server.disk).', true, 72)
on conflict (service) do nothing;

-- the two new figures, measured from the app's own records
alter function app.usage_measure(text, timestamptz) rename to usage_measure_pre5234;
create function app.usage_measure(p_service text, p_now timestamptz default now()) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare d date; v integer;
begin
  if p_service = 'ses_day' then
    foreach d in array array[app.local_date(p_now) - 1, app.local_date(p_now)] loop
      perform app.usage_put(p_service, d, 'app', app.ses_emails_between(app.local_midnight(d), app.local_midnight(d + 1)));
    end loop;
    update usage_services set measured_at = p_now, included = coalesce((select s.email_ses_daily_max from app.settings_base(app.local_date(p_now)) s), included)
     where service = p_service;
    return;
  end if;
  if p_service = 'server_disk' then
    select h.disk_pct into v from heal_server_state h where h.reported_at > p_now - interval '2 hours' limit 1;
    if v is not null then perform app.usage_put(p_service, app.local_date(p_now), 'app', v); end if;
    update usage_services set measured_at = p_now where service = p_service;
    return;
  end if;
  perform app.usage_measure_pre5234(p_service, p_now);
end $$;
select pg_temp.copy_grants('app.usage_measure(text, timestamptz)'::regprocedure, 'app.usage_measure_pre5234(text, timestamptz)'::regprocedure);
revoke all on function app.usage_measure_pre5234(text, timestamptz), app.usage_fmt(text, numeric) from public, anon, authenticated;
grant execute on function app.usage_measure_pre5234(text, timestamptz), app.usage_fmt(text, numeric) to service_role;

-- Settings > Usage: a figure switched off because nothing runs there any more is left out (as data sent out is, 0194);
-- the Claude assistant stays (its switch means "asks before spending", not retired)
alter function app.usage_page(uuid, timestamptz) rename to usage_page_pre5234;
create function app.usage_page(p_user uuid, p_now timestamptz default now()) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v jsonb := app.usage_page_pre5234(p_user, p_now);
begin
  return v || jsonb_build_object('services', coalesce((select jsonb_agg(e order by n) from jsonb_array_elements(v -> 'services') with ordinality x(e, n)
    where not exists (select 1 from usage_services s where s.service = e ->> 'service' and s.service in ('workers_cpu', 'cf_email') and not s.enabled)), '[]'::jsonb));
end $$;
select pg_temp.copy_grants('app.usage_page(uuid, timestamptz)'::regprocedure, 'app.usage_page_pre5234(uuid, timestamptz)'::regprocedure);
revoke all on function app.usage_page_pre5234(uuid, timestamptz) from public, anon, authenticated;
grant execute on function app.usage_page_pre5234(uuid, timestamptz) to service_role;

-- ================================================================ the old alerts, closed with the reason
alter table usage_alerts add column if not exists dismissed_reason text;
update usage_alerts set dismissed_at = now(), emailed_at = coalesce(emailed_at, now()), texted_at = coalesce(texted_at, now()),
       dismissed_reason = case service
         when 'workers_cpu' then 'Closed (REQ-159): the website runs on the company server, not on a Cloudflare Worker.'
         when 'workers_requests' then 'Closed (REQ-159): counted the website''s traffic before it moved to the company server.'
         when 'cf_email' then 'Closed (REQ-159): Cloudflare Email Service is off; Amazon SES sends.'
         else 'Closed (REQ-159): Resend''s count from before Amazon SES sent booking and system email.' end
 where dismissed_at is null and service in ('workers_cpu', 'workers_requests', 'cf_email', 'resend_day', 'resend_month');

do $$ begin perform app.usage_measure(s.service) from usage_services s where s.service in ('ses_day', 'server_disk'); end $$;
