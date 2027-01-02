-- REQ-1529 (owner, Jan 1 2027, 8:30 pm: "not all the alerts lead to stuff on the app and the website. Like, it should lead you
-- directly to it's being talked about, right?"). Read from the alerts really sent: a field job alert opened the whole board (and
-- a finished job is not on it), an email that waits, an unsubscribe, a payout, payroll, a flagged call, a given-up shift and a
-- switched-off fix opened a list. Causes: a link with a tab counted as exact, some kinds of record had no page, and nothing
-- refused an alert that names a list. Links are worked out when the alert is read, so alerts sent before this are mended too.
create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '% no longer contains: %', p_fn, left(p_old, 80); end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1. is this link one thing, or a list? A record's own address, or a query that names one; a tab, a status or a queue is a list.
create function app.alert_link_exact(p_path text) returns boolean language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from regexp_split_to_table(coalesce(substring(p_path from '\?([^#]*)'), ''), '&') q where q ~ '^(?!(tab|status|queue|bucket|view|inbox|sort|all)=)[a-z_]+=.+')
      or (regexp_replace(p_path, '[?#].*$', '') !~ '^/admin/settings(/|$)' and app.alert_route_ok(regexp_replace(p_path, '[?#].*$', ''))
          and not app.alert_route_static(regexp_replace(p_path, '[?#].*$', '')))
$$;

-- 2. an alert about a whole page says why; without a reason here it opens the one record it is about. A table of its own, so a later
-- migration adds a reason with one insert and no page that reads the rules waits.
create table public.alert_page_reasons (
  kind text not null check (kind in ('rule', 'code')),
  code text not null,
  why text not null,
  primary key (kind, code)
);
comment on table public.alert_page_reasons is 'Alerts about a whole page, not one record, and why (REQ-1529): kind rule = staff_alert_rules.rule, code = notification_catalogue.code.';
alter table public.alert_page_reasons enable row level security;
create policy admin_all on public.alert_page_reasons for all to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on public.alert_page_reasons from anon, authenticated;
create trigger audit_alert_page_reasons after insert or update or delete on public.alert_page_reasons for each row execute function app.audit_row();
insert into public.alert_page_reasons (kind, code, why) select 'rule', x.rule, x.why from (values
  ('admin_call_soon', 'the weekly Admin call page'), ('townhall_soon', 'the weekly townhall page'), ('townhall_reminder', 'the weekly townhall page'),
  ('cash_summary', 'the money of the whole day'), ('evening_wrap', 'the whole day'), ('morning_brief_admin', 'the whole day'), ('morning_brief_staff', 'the reader''s own day'),
  ('win_month_totals', 'the whole month'), ('win_record_day', 'the money of the day or week'), ('win_requests_day', 'every request of the day'), ('win_visitors_live', 'everyone on the site now'),
  ('alert_group', 'several alerts at once'), ('deploy_result', 'the whole site'), ('site_selfqa', 'the whole site'), ('ses_sandbox', 'the email service'), ('texts_not_sending', 'the phone line'),
  ('usage_80', 'the usage of a service'), ('photo_studio_paused', 'the photo studio'), ('reply_channel_dead', 'the reply channels, one line each'), ('data_health', 'every check of the data'),
  ('failed_sign_ins', 'the sign-in log'), ('social_post_unapproved', 'the content calendar'), ('social_calendar_ready', 'the content calendar'),
  ('academy_pay_held', 'the reader''s own pay or lessons'), ('academy_nudge', 'the reader''s own lessons'), ('field_under_minimum', 'the reader''s own shifts'), ('shift_plan_published', 'the reader''s own shifts'),
  ('field_shift_offer', 'the shifts open to the reader'), ('shift_claim_decided', 'the reader''s own shifts'), ('staff_clock_reminder', 'the reader''s own clock'), ('staff_break_long', 'the reader''s own clock'),
  ('data_check_reminder', 'the reader''s own record'), ('growth_role_given', 'the Growth home page'), ('staff_line_ready', 'the reader''s own phone line'), ('team_chat_followup', 'the reader''s own profile'),
  ('team_weekly', 'the whole team'), ('handover_unfinished_fleet', 'every pickup and return not finished')) x(rule, why) join staff_alert_rules r on r.rule = x.rule;
insert into public.alert_page_reasons (kind, code, why) select 'code', x.code, x.why from (values
  ('staff_data_health', 'every check of the data'), ('staff_email_cap_reached', 'the email service'), ('staff_email_cap_warning', 'the email service'), ('staff_fleet_count_warning', 'the whole fleet'),
  ('staff_expiry_watch', 'every document that ends soon'), ('staff_field_jobs_today', 'the reader''s own jobs'), ('staff_field_jobs_tomorrow', 'the reader''s own jobs'), ('staff_balance_overdue_digest', 'every balance owed'),
  ('staff_monthly_statements_ready', 'every statement of the month'), ('staff_monthly_statements_pdfs', 'every statement of the month'), ('staff_statements_ready_for_approval', 'every statement of the month'),
  ('staff_owner_debit_run', 'the whole debit run'), ('staff_payouts_due', 'every payout due'), ('staff_seo_digest', 'search as a whole'), ('staff_usage_alert', 'the usage of a service'), ('staff_weekly_summary', 'the whole week'),
  ('staff_alert_digest', 'several alerts at once'), ('admin_card_payments_paused', 'the card payment setting'), ('admin_money_sync_due', 'every payment not matched'),
  ('staff_job_failed', 'the site''s timed jobs'), ('staff_reward_update', 'the reader''s own rewards'), ('staff_details_needed', 'the reader''s own record'), ('staff_data_check', 'the reader''s own record'),
  ('staff_payout_bank_needed', 'the reader''s own pay'), ('staff_pay_statement', 'the reader''s own pay'), ('staff_location_policy', 'the reader''s own record'), ('staff_inactivity_warning', 'the reader''s own record'),
  ('staff_agreement_reminder', 'the reader''s own agreement'), ('staff_access_restored', 'the reader''s own portal'), ('staff_access_suspended', 'the reader''s own portal'),
  ('staff_team_group', 'the reader''s own profile'), ('staff_townhall_invite', 'the weekly townhall page'), ('staff_townhall_cancelled', 'the weekly townhall page'), ('admin_call_invite', 'the weekly Admin call page'),
  ('admin_call_cancelled', 'the weekly Admin call page'), ('staff_commission_approved', 'the reader''s own sales'), ('staff_commission_paid', 'the reader''s own sales'), ('staff_site_recovered', 'the whole site'),
  ('staff_resignation_confirmed', 'the reader''s own record')) x(code, why) join notification_catalogue c on c.code = x.code;
insert into public.alert_page_reasons (kind, code, why) select 'code', code, 'every item of the list' from notification_catalogue where code like 'staff\_digest\_%' on conflict do nothing;

-- 3. the kinds of record that had no page of their own. `tasks.related_id` finds the To do made about one.
create index tasks_related_id on public.tasks (related_id) where related_id is not null;
-- who may open one email that is on no booking, renter, owner or lead: what the "messages without a booking" list may show them. Mail sorted away
-- (bills, insurers, machines), applicants and our own people are for Admins; an email tied to somebody follows the rules of that conversation.
create function app.may_open_inbound(p_user uuid, p_email uuid) returns boolean language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(app.user_is_admin(p_user) or exists (select 1 from inbound_emails e where e.id = p_email and e.filed_as is null
      and split_part(lower(e.from_address), '@', 2) not in ('indeedemail.com', 'indeed.com')
      and not exists (select 1 from job_applications j where lower(j.email) = lower(e.from_address))
      and not exists (select 1 from users u join user_roles r on r.user_id = u.id where lower(u.email) = lower(e.from_address) and r.role in ('admin', 'va', 'field'))
      and (app.alert_convo('inbound_email', e.id) is null or app.msg_can(p_user, app.alert_convo('inbound_email', e.id)))), false)
$$;
alter function app.alert_target(uuid, boolean, boolean, text, uuid, text, jsonb) rename to alert_target_pre8005;
create function app.alert_target(p_user uuid, p_admin boolean, p_field_only boolean, p_entity text, p_id uuid, p_rule text default null, p_payload jsonb default null)
returns text language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_path text := app.alert_target_pre8005(p_user, p_admin, p_field_only, p_entity, p_id, p_rule, p_payload);
  v_portal text := case when p_admin then '/admin' else '/staff' end;
  v_id uuid; v_kind text; v_txt text; o record;
begin
  if p_id is null or p_field_only or v_path is not null and app.alert_link_exact(v_path) then return v_path; end if;
  if p_entity = 'phone_activity' then
    select a.thread_id into v_id from phone_activity a where a.id = p_id;
    v_kind := 'phone_thread';
  elsif p_entity = 'field_shift_plan' then
    select x.slot_id into v_id from field_shift_plans x where x.id = p_id;
    v_kind := 'field_shift_slot';
  elsif p_entity = 'field_pay_run' then
    select (case when p_admin then '/admin/money/field-pay?date=' else '/staff/payroll?date=' end) || r.period_start into v_txt from field_pay_runs r where r.id = p_id;
  elsif p_entity = 'shift_claim' and p_admin then
    select '/admin/shift-claims?claim=' || c.id into v_txt from shift_claims c where c.id = p_id;
  elsif p_entity = 'staff_payout_account' and p_admin then
    v_txt := '/admin/settings/staff?pay=' || p_id;
  elsif p_entity = 'heal_playbook' and p_admin then
    select '/admin/self-healing?fix=' || h.id into v_txt from heal_playbooks h where h.id = p_id;
  elsif p_entity = 'email_suppression' then
    -- the person who unsubscribed, when we know them; else that address alone in the list
    select r.id, l.id as lead into o from email_suppressions s
      left join lateral (select x.id from renters x left join users u on u.id = x.user_id where lower(s.email) in (lower(x.email), lower(u.email)) order by x.created_at desc limit 1) r on true
      left join lateral (select x.id from leads x where lower(x.email) = lower(s.email) and x.merged_into is null order by x.created_at desc limit 1) l on true where s.id = p_id;
    v_txt := case when o.id is not null and p_admin then '/admin/renters/' || o.id when o.lead is not null then v_portal || '/sales-leads/' || o.lead
                  when p_admin and exists (select 1 from email_suppressions s where s.id = p_id) then '/admin/logs?tab=blocked&id=' || p_id end;
  elsif p_entity = 'inbound_email' then
    select v_portal || '/comms-unmatched?id=' || e.id into v_txt from inbound_emails e where e.id = p_id and (p_user is null and p_admin or app.may_open_inbound(p_user, e.id));
  elsif p_entity in ('user', 'users') then
    select r.id, w.id as owner into o from users u left join renters r on r.user_id = u.id left join owners w on w.user_id = u.id where u.id = p_id limit 1;
    if o.owner is not null then v_id := o.owner; v_kind := 'owner';
    elsif o.id is not null and p_admin then v_txt := '/admin/renters/' || o.id; end if;
  end if;
  if v_txt is null and v_id is not null then v_txt := app.alert_target_pre8005(p_user, p_admin, p_field_only, v_kind, v_id, p_rule, p_payload); end if;
  -- any other record: the To do made about it, an open one first
  if v_txt is null then
    select t.id into v_id from tasks t where t.related_id = p_id order by (t.status in ('done', 'cancelled')), (p_admin and t.queue <> 'admin'), t.created_at desc limit 1;
    if found then v_txt := app.alert_target_pre8005(p_user, p_admin, p_field_only, 'task', v_id, p_rule, p_payload); end if;
  end if;
  if v_txt is null and p_entity = 'payout' then
    select p.owner_id into v_id from payouts p where p.id = p_id;
    if v_id is not null then v_txt := app.alert_target_pre8005(p_user, p_admin, p_field_only, 'owner', v_id, p_rule, p_payload); end if;
  end if;
  return coalesce(v_txt, v_path);
end $$;
select pg_temp.patch_fn('app.alert_entity_kind(text)'::regprocedure, $q$select case when p_entity in ('agent_escalation',$q$,
  $q$select case when p_entity in ('phone_activity', 'field_shift_plan', 'field_pay_run', 'shift_claim', 'heal_playbook', 'email_suppression', 'payout', 'staff_payout_account') then 'record' when p_entity in ('agent_escalation',$q$);
select pg_temp.patch_fn('app.alert_entity_table(text)'::regprocedure, $q$select case p_entity when 'agent_escalation'$q$,
  $q$select case p_entity when 'phone_activity' then 'phone_activity' when 'field_shift_plan' then 'field_shift_plans' when 'field_pay_run' then 'field_pay_runs' when 'shift_claim' then 'shift_claims'
    when 'heal_playbook' then 'heal_playbooks' when 'email_suppression' then 'email_suppressions' when 'payout' then 'payouts' when 'staff_payout_account' then 'staff_payout_accounts' when 'agent_escalation'$q$);

-- 4. a link that is only a list, with or without a tab, gives way to the record
select pg_temp.patch_fn('app.alert_path_for_pre7583(uuid,text,text,text,uuid,bigint)'::regprocedure,
  $q$(v_query = '' and v_hash = '' and app.alert_route_static(v_path))$q$, $q$not app.alert_link_exact(v_path || v_query)$q$);

-- 5. emails open the record as well: one place, before the digests and the sending take the link
create function app.outbox_staff_link() returns trigger language plpgsql security definer set search_path = public, app, pg_temp as $$
declare e app_events; c notification_catalogue; v_base text; v_url text; v_path text;
begin
  if new.audience not like 'staff\_%' or new.recipient_user_id is null or new.event_id is null then return new; end if;
  begin
    select * into e from app_events x where x.id = new.event_id;
    if e.entity_id is null then return new; end if;
    select * into c from notification_catalogue x where x.code = new.code;
    v_base := rtrim(coalesce((app.settings()).notify_base_url, ''), '/');
    v_url := app.notification_url(c, new.payload);
    if v_url is not null and not starts_with(v_url, v_base) then return new; end if;   -- a page outside the site, on purpose
    v_path := app.alert_path_for(new.recipient_user_id, v_url, new.code, e.entity, e.entity_id, e.id);
    -- the record; or, when this person may not open the page of the template, the page they may
    if app.alert_link_exact(v_path) or v_url is not null and not app.staff_may_open(new.recipient_user_id, substr(v_url, length(v_base) + 1)) then new.payload := coalesce(new.payload, '{}'::jsonb) || jsonb_build_object('_url', v_base || v_path); end if;
  exception when others then raise warning 'staff email link not made for %: %', new.code, sqlerrm;
  end;
  return new;
end $$;
create trigger notification_outbox_staff_00_link before insert on public.notification_outbox for each row execute function app.outbox_staff_link();

create function app.alert_email_link(p_path text, p_entity text, p_id uuid, p_rule text default null, p_payload jsonb default null) returns text language sql stable security definer set search_path = public, app, pg_temp as $$
  select rtrim((app.settings()).notify_base_url, '/') || coalesce(case when app.alert_link_exact(p_path) then p_path end, app.alert_target(null, true, false, p_entity, p_id, p_rule, p_payload), nullif(p_path, ''), '/admin/alerts')
$$;
do $$
declare f regprocedure;
begin
  foreach f in array array['app.staff_alert(text,text,uuid,text,text,text,jsonb)', 'app.staff_alert_pre6780(text,text,uuid,text,text,text,jsonb)']::regprocedure[] loop
    perform pg_temp.patch_fn(f, $q$rtrim((app.settings()).notify_base_url, '/') || coalesce(nullif(p_extra ->> 'path_admin', ''), '/admin/alerts')$q$,
      $q$app.alert_email_link(p_extra ->> 'path_admin', p_entity, p_id, p_rule, p_extra)$q$);
  end loop;
end $$;
select pg_temp.patch_fn('app.admin_task_urgent_email()'::regprocedure, $q$rtrim((app.settings()).notify_base_url, '/') || '/admin/tasks'$q$, $q$app.alert_email_link(null, 'task', new.id)$q$);

-- 6. the alerts that named no record, though they are about one
select pg_temp.patch_fn('app.job_unanswered_elsewhere(timestamptz)'::regprocedure, $q$'staff_unanswered', 'conversation', null,$q$,
  $q$'staff_unanswered', case when r.convo ~ '^e:[0-9a-f-]{36}$' then 'inbound_email' else 'conversation' end, case when r.convo ~ '^e:[0-9a-f-]{36}$' then split_part(r.convo, ':', 2)::uuid end,$q$);
-- a bill, a receipt or a machine waits for no answer
select pg_temp.patch_fn('app.lead_unanswered(timestamptz,integer)'::regprocedure, $q$   where not e.automated and e.received_at > p_now - interval '1 day'$q$,
  $q$   where not e.automated and not app.not_a_customer_mailbox(e.from_address) and e.received_at > p_now - interval '1 day'$q$);
select pg_temp.patch_fn('app.email_waits(timestamptz)'::regprocedure, $q$and not e.automated and e.renter_id is null$q$,
  $q$and not e.automated and not app.not_a_customer_mailbox(e.from_address) and e.renter_id is null$q$);
select pg_temp.patch_fn('app.interview_reminders(timestamptz)'::regprocedure, $q$jsonb_build_object('path_admin', '/admin'));$q$,
  $q$jsonb_build_object('path_admin', '/admin/hiring?tab=calls&day=' || v_day));$q$);
select pg_temp.patch_fn('app.job_townhall_pre1505(timestamptz)'::regprocedure, $q$jsonb_build_object('path_admin', '/admin/settings/staff')$q$,
  $q$jsonb_build_object('path_admin', '/admin/townhall?week=' || app.local_date(v_last))$q$);
select pg_temp.patch_fn('app.server_sign_in_event(jsonb)'::regprocedure, $q$'failed_sign_ins', 'sign_in', null, md5(v_email)$q$,
  $q$'failed_sign_ins', 'user', coalesce(v_user, (select u.id from users u where lower(u.email) = v_email limit 1)), md5(v_email)$q$);
select pg_temp.patch_fn('app.server_deploy_result(jsonb)'::regprocedure, $q$'/admin/settings/usage'$q$, $q$'/admin/self-healing'$q$);
select pg_temp.patch_fn('app.texts_alert(text)'::regprocedure, $q$'/admin/messages'$q$, $q$'/admin/reply-channels'$q$);
-- a wallet that is short: its To do first, and the alert opens it
do $$
declare f regprocedure; d text;
begin
  select p.oid::regprocedure into f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.proname = 'server_payout_wallet_check';
  perform pg_temp.patch_fn(f, $q$  v_body text;$q$, $q$  v_body text;
  v_todo uuid;$q$);
  perform pg_temp.patch_fn(f, $q$  perform app.staff_alert('payout_problem', 'payout', md5('wallet_short')::uuid, md5(current_date::text || v_wait::text), v_title, v_body,
    jsonb_build_object('path_admin', '/admin/owner-money?tab=payouts'));
  perform app.raise_task($q$, $q$  v_todo := app.raise_task($q$);
  perform pg_temp.patch_fn(f, $q$|| v_wait::text, p_queue => 'admin');$q$, $q$|| v_wait::text, p_queue => 'admin');
  perform app.staff_alert('payout_problem', 'task', v_todo, md5(current_date::text || v_wait::text), v_title, v_body,
    jsonb_build_object('path_admin', '/admin/owner-money?tab=payouts', 'subject', md5('wallet_short')));$q$);
end $$;

-- a payment page that changed opened the alert list: its To do holds the files, and the alert opens it. One To do until a check is good again
insert into public.task_rules (task_type, queue, title, priority, due_kind, auto_close, auto_close_note, admin_only)
values ('payment_page_changed', 'admin', 'A payment page is not as we released it', 'high', 'none', 'expires', 'A good check of the payment pages closes it', 'the safety of card payments');
select pg_temp.patch_fn('public.server_payment_page_record(jsonb)'::regprocedure, $q$  -- one alert a day while it lasts$q$, $q$  if v_ok then
    update tasks set status = 'done', completed_at = now(), updated_at = now() where task_type = 'payment_page_changed' and status in ('open', 'in_progress', 'waiting');
  end if;
  -- one alert a day while it lasts$q$);
select pg_temp.patch_fn('public.server_payment_page_record(jsonb)'::regprocedure, $q$  v_ok boolean;
begin$q$, $q$  v_ok boolean;
  v_todo uuid;
begin$q$);
select pg_temp.patch_fn('public.server_payment_page_record(jsonb)'::regprocedure, $q$    perform app.staff_alert('payment_page_changed', 'payment_page_check', null, 'changed:' || app.today()::text,$q$,
  $q$    v_todo := app.raise_task(p_type => 'payment_page_changed', p_title => 'A payment page is not as we released it', p_detail => left((select string_agg(x, '; ') from jsonb_array_elements_text(v_changed) x), 600),
      p_priority => 'high', p_dedupe => 'payment_page:changed', p_queue => 'admin');
    perform app.staff_alert('payment_page_changed', 'task', v_todo, 'changed:' || app.today()::text,$q$);
select pg_temp.patch_fn('public.server_payment_page_record(jsonb)'::regprocedure, $q$    perform app.staff_alert('payment_page_changed', 'payment_page_check', null, 'unread:' || app.today()::text,$q$,
  $q$    v_todo := app.raise_task(p_type => 'payment_page_changed', p_title => 'The payment pages could not be checked for two days', p_detail => left((select string_agg(x, '; ') from jsonb_array_elements_text(v_unread) x), 600),
      p_priority => 'high', p_dedupe => 'payment_page:unread', p_queue => 'admin');
    perform app.staff_alert('payment_page_changed', 'task', v_todo, 'unread:' || app.today()::text,$q$);
-- still one alert a day for each, also when a good check came between
select pg_temp.patch_fn('public.server_payment_page_record(jsonb)'::regprocedure, $q$jsonb_build_object('path_admin', '/admin/alerts'));$q$, $q$jsonb_build_object('path_admin', '/admin/tasks'))
      where not exists (select 1 from app_events e where e.payload ->> 'rule' = 'payment_page_changed' and e.payload ->> 'kind' = 'payment_page_changed:' || case when v_changed <> '[]' then 'changed:' else 'unread:' end || app.today()::text);$q$);
-- pay details to verify and an onboarding to approve: that one alone on the staff page, with its buttons
select pg_temp.patch_fn('app.staff_onboarding_ask(uuid)'::regprocedure, $q$jsonb_build_object('path_admin', '/admin/settings/staff', 'path_staff', '/staff/fleet#onboarding-approvals')$q$,
  $q$jsonb_build_object('path_admin', '/admin/settings/staff?approve=' || p_user, 'path_staff', '/staff/fleet?approve=' || p_user)$q$);
select pg_temp.patch_fn('app.staff_payout_submit(uuid,jsonb)'::regprocedure, $q$app.staff_alert('staff_request', 'user', p_user, 'pay:' || v_id,$q$, $q$app.staff_alert('staff_request', 'staff_payout_account', v_id, 'pay:' || v_id,$q$);

-- 7. one field job or one shift on its own, whatever its day or state: the board keeps only the coming days
create function app.field_board_one(p_user uuid, p jsonb) returns jsonb language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v_job uuid; v_slot uuid;
begin
  if not app.user_runs_fleet(p_user) then raise exception 'Not permitted' using errcode = '42501'; end if;
  if coalesce(p ->> 'job', '') ~ '^[0-9a-f-]{36}$' then v_job := (p ->> 'job')::uuid; end if;
  if coalesce(p ->> 'slot', '') ~ '^[0-9a-f-]{36}$' then v_slot := (p ->> 'slot')::uuid; end if;
  if v_job is null and v_slot is null then return '{}'::jsonb; end if;
  return jsonb_build_object('one', jsonb_build_object(
    'job', (select app.admin_enrich(to_jsonb(j)) || jsonb_build_object('shift_at', (select s.starts_at from field_shift_slots s where s.id = j.shift_slot_id)) from field_jobs j where j.id = v_job),
    'slot', (select jsonb_build_object('id', s.id, 'starts_at', s.starts_at, 'ends_at', s.ends_at, 'capacity', s.capacity, 'note', s.note, 'cancelled_at', s.cancelled_at, 'jobs', app.fx_slot_jobs(s.id),
               'people', coalesce((select jsonb_agg(jsonb_build_object('plan_id', x.id, 'staff_id', x.staff_id, 'name', u.full_name) order by u.full_name)
                                     from field_shift_plans x join users u on u.id = x.staff_id where x.slot_id = s.id and x.cancelled_at is null), '[]'::jsonb),
               'available', case when s.cancelled_at is null and s.ends_at > now() then (select count(*) from app.fx_slot_free_people(s.id)) else 0 end)
              from field_shift_slots s where s.id = v_slot)));
end $$;
do $$
declare f regprocedure;
begin
  select p.oid::regprocedure into f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('app', 'public') and p.proname = 'door_pre0890';
  perform pg_temp.patch_fn(f, $q$return app.field_board(p_user);$q$, $q$return app.field_board(p_user) || app.field_board_one(p_user, p);$q$);
end $$;

-- one email on its own, with its words: an alert about it opens it, still waiting or not
select pg_temp.patch_fn('app.comms_unmatched(uuid,jsonb)'::regprocedure, $q$begin
  if not (x ? 'threads')$q$, $q$begin
  if x ? 'threads' and coalesce(p ->> 'email', '') ~ '^[0-9a-f-]{36}$' then
    x := x || jsonb_build_object('one', (select jsonb_build_object('id', e.id, 'from', e.from_address, 'name', e.from_name, 'to', e.to_address, 'subject', e.subject, 'body', app.comms_redact(left(e.body, 6000)),
      'received_at', e.received_at, 'booking_number', (select b.booking_number from bookings b where b.id = e.booking_id),
      'done', e.renter_id is not null or e.owner_id is not null or e.filed_as is not null or exists (select 1 from comms_reviewed c where c.kind = 'email' and c.item_id = e.id))
      from inbound_emails e where e.id = (p ->> 'email')::uuid and app.may_open_inbound(p_by, e.id)));
  end if;
  if not (x ? 'threads')$q$);
select pg_temp.patch_fn('app.social_cal_queue_after()'::regprocedure, $q$jsonb_build_object('path_admin', '/admin/marketing/social',$q$, $q$jsonb_build_object('path_admin', '/admin/marketing/social?post=' || new.id,$q$);
select pg_temp.patch_fn('app.social_cal_queue_after()'::regprocedure, $q$'path_staff', '/staff/marketing/calendar')$q$, $q$'path_staff', '/staff/marketing/calendar?post=' || new.id)$q$);
select pg_temp.patch_fn('app.social_cal_queue_after()'::regprocedure, $q$jsonb_build_object('path_admin', '/admin/marketing/social')$q$, $q$jsonb_build_object('path_admin', '/admin/marketing/social?post=' || new.id)$q$);

-- 8. the monitor: a kind of alert really sent in the last day that opened a list, a home page or nothing. It names the kind, never a person.
select pg_temp.patch_fn('app.job_alert_faults(timestamptz)'::regprocedure, $q$  select 'uncovered', j.id,$q$, $q$  select 'opens_list', null::uuid, format('"%s" opens a whole page (%s), not what it is about', coalesce(x.label, x.trigger_text, x.code), regexp_replace(x.path, '[?#].*$', '')), '/admin/settings/notifications'
    from (select k.code, r.label, c.trigger_text, app.alert_path_for(k.user_id, k.url, k.code, k.entity, k.entity_id, k.event_id) path
            from (select distinct on (n.code, e.payload ->> 'rule', n.entity) n.*, e.payload ->> 'rule' alert_rule from notifications n left join app_events e on e.id = n.event_id
                   where n.created_at > p_now - interval '1 day' and n.created_at <= p_now order by n.code, e.payload ->> 'rule', n.entity, n.created_at desc) k
            join notification_catalogue c on c.code = k.code and c.audience like 'staff%' and not exists (select 1 from alert_page_reasons a where a.kind = 'code' and a.code = c.code)
            left join staff_alert_rules r on r.rule = k.alert_rule
           where not exists (select 1 from alert_page_reasons a where a.kind = 'rule' and a.code = k.alert_rule) and not (k.entity in ('user', 'users', 'staff') and k.entity_id = k.user_id)) x
   where x.path !~ '^/staff/field' and not app.alert_link_exact(x.path)
  union all
  select 'uncovered', j.id,$q$);
select pg_temp.patch_fn('app.data_health(timestamptz)'::regprocedure, $q$or a To do title that is not plain words'$q$, $q$a To do title that is not plain words, or a kind of alert that opens a whole page instead of what it is about'$q$);

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname in ('alert_link_exact', 'alert_target', 'outbox_staff_link', 'alert_email_link', 'field_board_one', 'may_open_inbound') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
