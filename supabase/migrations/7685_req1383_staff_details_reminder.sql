-- 7685 (REQ-1383, Abbas Dec 24): "Email staff that you need stuff from." and "Automate all of these things so I never have to do
-- them again". Nothing emailed a staff member whose bank account, SIN, legal name, void cheque, birthday, address, phone or signed
-- agreement was missing: a To do in their portal asked once, and the bank account email went once a pay run. Now one daily job
-- (carmacars-staff-details) emails each of them everything that is missing, each item a link to the page that takes it, until
-- nothing is missing: every 3 days for the first four emails, then every 7. Nothing goes to an Admin.
-- Never asked: test accounts, Admins, anyone whose access ended or is locked (they cannot open the page), or who had their staff
-- notifications turned off.

create table staff_details_asks (
  user_id    uuid primary key references users (id) on delete cascade,
  asks       integer not null default 0 check (asks >= 0),
  last_on    date,
  missing    text[] not null default '{}',
  updated_at timestamptz not null default now()
);
comment on table staff_details_asks is 'REQ-1383 (7685): how often a staff member was emailed about what is missing on their own record, and which items (keys, never values). The row goes when nothing is missing.';
alter table staff_details_asks enable row level security;
create policy admin_all on staff_details_asks for all to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on staff_details_asks from public, anon, authenticated;
grant all on staff_details_asks to service_role;
create trigger audit_staff_details_asks after insert or update or delete on staff_details_asks for each row execute function app.audit_row();

-- what only this person can give and has not: [{key, title, note, path}], in the order it matters. Names of items only, never a value.
create function app.staff_details_missing(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  sp staff_profiles;
  a staff_payout_accounts;
  v jsonb := '[]'::jsonb;
  v_field boolean;
  v_profile text;
  v_pay text;
  v_employee boolean := app.pays_as_employee(p_user);
  v_waits boolean;
  v_canada boolean;
  v_id jsonb;
begin
  if not app.staff_is_member(p_user) or app.staff_is_test(p_user) or app.staff_notice_block(p_user, 'staff_details_needed') is not null then return v; end if;
  select * into sp from staff_profiles where user_id = p_user;
  -- not app.is_field_person: it is false until onboarding is done, and these pages are open during it (features/academy/gate.ts)
  v_field := 'field' = any (sp.functions) and exists (select 1 from user_roles x where x.user_id = p_user and x.role = 'field');
  v_profile := case when v_field then '/staff/field/profile' else '/staff/profile' end;
  v_pay := case when v_field then '/staff/field/pay' else '/staff/profile' end;

  -- the staff agreement, a few days after it was sent (its own reminder goes at 3 days, 1060)
  if sp.agreement_waived_at is null and not app.staff_agreement_signed(p_user)
     and exists (select 1 from sign_requests r where r.staff_user_id = p_user and r.doc_type = 'staff_agreement' and r.status = 'sent' and r.sent_at < now() - interval '4 days') then
    v := v || jsonb_build_object('key', 'agreement', 'title', 'Sign your staff agreement', 'note', 'Read it and sign on the screen.',
      'path', case when sp.functions <@ array['field'] and 'field' = any (sp.functions) then '/staff/field/sign' else '/staff/sign' end);
  end if;

  -- the licence number their agreement is made from: without it no agreement is sent
  if coalesce(app.staff_agreement_needs(p_user) -> 'mine', '[]'::jsonb) @> '[{"key": "licence"}]' then
    v := v || jsonb_build_object('key', 'licence', 'title', 'Driver''s licence number', 'note', 'Your staff agreement is made from it.',
      'path', case when v_field then v_profile || '#licence' else '/staff/welcome' end);
  end if;

  -- the pay details, once a person in onboarding has settled the agreement
  if app.staff_fully_onboarded(p_user) or not app.agreement_locked(p_user) then
    -- where the pay goes. In Canada it is a bank account (Airwallex sends nothing else); an employee's needs both numbers (7419)
    select * into a from staff_payout_accounts x where x.user_id = p_user and x.is_current order by x.created_at desc limit 1;
    v_waits := exists (select 1 from field_pay_lines l join field_pay_runs r on r.id = l.run_id
                        where l.staff_id = p_user and l.status = 'pending' and l.gross_cents > 0 and l.currency = 'CAD' and r.status = 'approved');
    v_canada := v_employee or v_waits or coalesce(app.ca_postal_code(sp.home_postal_code), '') ~ '^[A-Z][0-9][A-Z] [0-9][A-Z][0-9]$';
    if a.user_id is null or (v_employee and not app.staff_bank_usable(a)) or (v_canada and a.method <> 'bank_transfer') then
      v := v || jsonb_build_object('key', 'bank', 'title', case when v_canada then 'Bank account' else 'How we pay you' end,
        'note', case when v_waits then 'Your pay is approved and waits for it. ' else '' end
                || case when v_canada then 'Your institution, transit and account numbers. Your pay goes to it by itself.' else 'Your bank account, or another way we offer.' end,
        'path', v_pay || '#pay');
    end if;

    -- payroll: an employee's legal name, SIN and void cheque (0931)
    if v_employee then
      v_id := app.pay_identity_view(p_user) -> 'missing';
      if jsonb_array_length(coalesce(v_id, '[]'::jsonb)) > 0 then
        v := v || jsonb_build_object('key', 'payroll', 'title', 'Pay details for payroll',
          'note', 'Still missing: ' || (select string_agg(m, ', ') from jsonb_array_elements_text(v_id) m) || '.', 'path', v_pay || '#pay-details');
      end if;
    end if;
  end if;

  if app.staff_home_address_missing(p_user) then
    v := v || jsonb_build_object('key', 'address', 'title', 'Home address', 'note', 'With the postal code.', 'path', v_profile || '#home-t');
  end if;
  if app.dc_staff_phone(p_user) is not null then
    v := v || jsonb_build_object('key', 'phone', 'title', 'Mobile number', 'note', 'With the area code.', 'path', v_profile);
  end if;
  if not app.staff_has_birthday(p_user) then
    v := v || jsonb_build_object('key', 'birthday', 'title', 'Birthday', 'note', 'The month and day only.', 'path', v_profile || '#bd-t');
  end if;
  return v;
end $$;

-- once a day: one email a person with everything missing. A person's error never stops the others.
create function app.job_staff_details(p_now timestamptz default now()) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r record;
  k staff_details_asks;
  v jsonb;
  v_today date := (p_now at time zone 'America/Toronto')::date;
  v_base text := rtrim(coalesce((app.settings()).notify_base_url, 'https://carmacars.ca'), '/');
  n integer := 0;
  n_wait integer := 0;
begin
  perform pg_advisory_xact_lock(hashtext('job_staff_details'));
  for r in select u.id, lower(btrim(u.email)) as email, coalesce(nullif(btrim(u.full_name), ''), u.email) as name,
                  coalesce(nullif(btrim(u.greeting_name), ''), nullif(split_part(btrim(coalesce(u.full_name, '')), ' ', 1), ''), 'there') as first_name, sp.created_at
             from staff_profiles sp join users u on u.id = sp.user_id order by u.id loop
    begin
      v := app.staff_details_missing(r.id);
      if jsonb_array_length(v) = 0 then
        delete from staff_details_asks where user_id = r.id;
        continue;
      end if;
      -- a new hire's first two days are the Welcome page's
      if r.created_at > p_now - interval '2 days' or r.email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then continue; end if;
      select * into k from staff_details_asks where user_id = r.id;
      if k.last_on is not null and v_today - k.last_on < (case when k.asks < 4 then 3 else 7 end) then n_wait := n_wait + 1; continue; end if;
      -- the pay run asked for the bank account in the last two days (7419): not twice
      if exists (select 1 from notification_outbox o where o.code = 'staff_payout_bank_needed' and o.to_address = r.email and o.created_at > p_now - interval '2 days') then
        n_wait := n_wait + 1; continue;
      end if;
      insert into notification_outbox (code, category, priority, audience, to_address, to_name, entity, entity_id, payload, missing_variables, dedupe_key, status, send_after)
      values ('staff_details_needed', 'transactional', 3, 'staff_field', r.email, r.name, 'user', r.id,
              jsonb_build_object('first_name', r.first_name, 'items', (select jsonb_agg(jsonb_build_object('title', x ->> 'title', 'note', x ->> 'note', 'url', v_base || (x ->> 'path')) order by o)
                                                                        from jsonb_array_elements(v) with ordinality e(x, o))),
              '{}'::text[], 'staff_details_needed:' || r.id || ':' || v_today, 'queued', p_now)
      on conflict (dedupe_key) do nothing;
      insert into staff_details_asks (user_id, asks, last_on, missing) values (r.id, 1, v_today, array(select x ->> 'key' from jsonb_array_elements(v) x))
      on conflict (user_id) do update set asks = staff_details_asks.asks + 1, last_on = excluded.last_on, missing = excluded.missing, updated_at = now();
      n := n + 1;
    exception when others then
      raise warning 'job_staff_details: % %', r.id, sqlerrm;
    end;
  end loop;
  return format('%s emailed, %s asked in the last days', n, n_wait);
end $$;

revoke all on function app.staff_details_missing(uuid), app.job_staff_details(timestamptz) from public, anon, authenticated;
grant execute on function app.staff_details_missing(uuid), app.job_staff_details(timestamptz) to service_role;

-- 15:15 UTC: 10:15 am in Toronto (11:15 am in summer), after the daily payroll job (14:00)
do $$
begin
  if to_regclass('cron.job') is not null then
    perform cron.schedule('carmacars-staff-details', '15 15 * * *', $q$select app.job_staff_details()$q$);
  end if;
end $$;

-- CATALOGUE 7685 START (generated by supabase/seed/gen-catalogue.mjs; do not edit by hand)
insert into notification_catalogue (code, audience, also_sent_to, category, is_digest, digest_slot, from_address, reply_to,
    subject, preheader, timing, trigger_text, replaces_template, link_path, variables, template_html, template_text) values
  ('staff_details_needed', 'staff_field', array['staff_va_cs', 'staff_va_finance', 'staff_va_fleet', 'staff_va_sales']::text[], 'transactional', false, null, 'CarmaCars <hello@carmacars.ca>', 'contact@carmacars.ca', 'We still need a few details from you', 'Each one takes a minute, in your staff portal.', 'About 10 to 11 am Toronto: every 3 days for the first four, then every 7 days', 'REQ-1383 (7685): something only the staff member can give is still missing on their own record (bank account, legal name, SIN, void cheque, birthday, home address, phone, licence number, signed agreement). One email with every missing item, each a link to the page where they enter it. It stops when nothing is missing or their access ends.', null, null, '[{"name":"company_address","type":"string","global":true},{"name":"first_name","type":"string"},{"name":"items","type":"list","fields":["title","note","url"]}]'::jsonb, 'templates/staff_details_needed.html', 'templates/staff_details_needed.txt')
on conflict (code) do update set
  audience = excluded.audience, also_sent_to = excluded.also_sent_to, category = excluded.category,
  is_digest = excluded.is_digest, digest_slot = excluded.digest_slot, from_address = excluded.from_address,
  reply_to = excluded.reply_to, subject = excluded.subject, preheader = excluded.preheader, timing = excluded.timing,
  trigger_text = excluded.trigger_text, replaces_template = excluded.replaces_template, link_path = excluded.link_path,
  variables = excluded.variables, template_html = excluded.template_html, template_text = excluded.template_text,
  in_catalogue = true, updated_at = now();
select app.notification_catalogue_refresh();
-- CATALOGUE 7685 END
-- a kind a person cannot switch off or move to a summary (Onboarding, access and suspension)
update notification_catalogue set pref_type = 'staff_onboarding', push_topic = 'documents', emitted_by = 'app.job_staff_details (7685): the daily job carmacars-staff-details' where code = 'staff_details_needed';
