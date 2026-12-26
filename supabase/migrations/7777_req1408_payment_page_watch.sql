-- 7777 (REQ-1408): the payment pages are checked once a day for changed scripts or security headers (PCI DSS 11.6.1), and the
-- Admins hear of a change at once. The website makes the check (web/src/server/payment-page.ts) and records it here; the rows
-- are the proof that it ran. A page that could not be read is tried again each hour and becomes an alert after two days
-- without one good check, well inside the seven days the rule allows.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7777: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

create table payment_page_checks (
  id uuid primary key default gen_random_uuid(),
  ok boolean not null,
  changed jsonb not null default '[]' check (jsonb_typeof(changed) = 'array'),
  unread jsonb not null default '[]' check (jsonb_typeof(unread) = 'array'),
  scripts integer not null default 0 check (scripts >= 0),
  files jsonb not null default '{}' check (jsonb_typeof(files) = 'object'),
  release text,
  provider_sha text check (provider_sha ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);
comment on table payment_page_checks is '7777 (REQ-1408): one row a check of the payment pages. changed: a script or security header that is not as released; unread: what could not be read; files: the fingerprint of each script file of ours; release: the version of the website that answered; provider_sha: the fingerprint of the card processor''s script that day.';
create index payment_page_checks_created_at_idx on payment_page_checks (created_at desc);
alter table payment_page_checks enable row level security;
create policy admin_all on payment_page_checks to authenticated using (app.is_admin()) with check (app.is_admin());
create trigger audit_payment_page_checks after insert or delete or update on payment_page_checks for each row execute function app.audit_row();
revoke all on payment_page_checks from public, anon, authenticated;
grant all on payment_page_checks to service_role;

insert into staff_alert_rules (rule, label, grp, who, tier, topic, enabled, wired, hint, sort, pref_type)
values ('payment_page_changed', 'A payment page changed without a release', 'Site', '{admin}', 'urgent', 'alerts', true, true,
        '7777 (REQ-1408): the daily check found a script or security header on a payment page that we did not release, or could not check for two days. What to do: docs/security/card-data-incident-plan.md.', 132, 'staff_system');

create function app.payment_page_due(p_now timestamptz default now()) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select not exists (select 1 from payment_page_checks where ok and created_at > p_now - interval '20 hours')
     and not exists (select 1 from payment_page_checks where created_at > p_now - interval '55 minutes')
$$;

create function public.server_payment_page_record(p jsonb) returns boolean
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_changed jsonb := coalesce(p -> 'changed', '[]');
  v_unread jsonb := coalesce(p -> 'unread', '[]');
  v_files jsonb := coalesce(p -> 'files', '{}');
  v_ok boolean;
begin
  -- a build names a script file after its content, so a file of the same name with other content was changed on the server
  select v_changed || coalesce(jsonb_agg(f.key || ' is not the file of the last good check'), '[]') into v_changed
    from jsonb_each_text(v_files) f
    cross join lateral (select c.files ->> f.key as sha from payment_page_checks c where c.ok and c.files ? f.key order by c.created_at desc limit 1) last
   where last.sha <> f.value;
  -- and one version of the website keeps its set of files: a new name without a release was put there by someone
  if exists (select 1 from payment_page_checks c where c.ok and c.release = p ->> 'release') then
    select v_changed || coalesce(jsonb_agg(k || ' was not in this release before'), '[]') into v_changed
      from jsonb_object_keys(v_files) k
     where not exists (select 1 from payment_page_checks c where c.ok and c.release = p ->> 'release' and c.files ? k);
  end if;
  v_ok := v_changed = '[]' and v_unread = '[]';
  insert into payment_page_checks (ok, changed, unread, scripts, files, release, provider_sha)
  values (v_ok, v_changed, v_unread, coalesce((p ->> 'scripts')::integer, 0), v_files, p ->> 'release', p ->> 'provider_sha');
  -- one alert a day while it lasts: the check runs again each hour until it is good
  if v_changed <> '[]' then
    perform app.staff_alert('payment_page_changed', 'payment_page_check', null, 'changed:' || app.today()::text,
      'A payment page is not as we released it', left((select string_agg(x, '; ') from jsonb_array_elements_text(v_changed) x), 600),
      jsonb_build_object('path_admin', '/admin/alerts'));
  elsif not v_ok and not exists (select 1 from payment_page_checks where ok and created_at > now() - interval '2 days')
        and exists (select 1 from payment_page_checks where created_at < now() - interval '2 days') then
    perform app.staff_alert('payment_page_changed', 'payment_page_check', null, 'unread:' || app.today()::text,
      'The payment pages could not be checked for two days', left((select string_agg(x, '; ') from jsonb_array_elements_text(v_unread) x), 600),
      jsonb_build_object('path_admin', '/admin/alerts'));
  end if;
  return v_ok;
end $$;

revoke all on function app.payment_page_due(timestamptz), public.server_payment_page_record(jsonb) from public, anon, authenticated;
grant execute on function app.payment_page_due(timestamptz), public.server_payment_page_record(jsonb) to service_role;

select pg_temp.patch_fn('app.server_jobs_due()'::regprocedure,
  'return app.server_jobs_due_pre7573() ||', 'return app.server_jobs_due_pre7573() || jsonb_build_object(''payment_page'', app.payment_page_due()) ||');
