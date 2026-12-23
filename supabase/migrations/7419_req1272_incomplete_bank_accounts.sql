-- 7419 (REQ-1272, Dec 23): a bank account saved without its institution or transit number cannot be paid, and nobody was told: the
-- "add your bank account" email skipped anyone with any bank account, and the portal said the pay "goes here by itself". Now:
--   1. such an account counts as missing: its person is asked by one email per pay run, and their portal asks for the numbers;
--   2. an employee cannot save a bank account without both numbers;
--   3. the daily payroll job asks anyone added to a run after it was approved;
--   4. a staff payout carries the person's home address: Airwallex refused the first one for its missing country and address (Dec 23).
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '7419: the text to change was not found in %', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

-- the same test as app.payout_bank: an account Airwallex can send to
create function app.staff_bank_usable(a staff_payout_accounts) returns boolean
language sql immutable set search_path = public, app, pg_temp as $$
  select a.method = 'bank_transfer' and coalesce(a.institution_no, '') ~ '^\d{3}$' and coalesce(a.transit_no, '') ~ '^\d{5}$' and a.account_no is not null
$$;

-- one email per person and run (the key is the one the approval used), for released runs; p_run: that run only
create function app.staff_bank_ask(p_run uuid default null) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer;
begin
  insert into notification_outbox (code, category, priority, audience, to_address, to_name, entity, entity_id, payload, missing_variables, dedupe_key, status, send_after)
  select distinct on (l.staff_id, l.run_id) 'staff_payout_bank_needed', 'transactional', 2, 'staff_field', lower(btrim(u.email)), coalesce(u.full_name, u.email),
         'field_pay_run', l.run_id,
         jsonb_build_object('first_name', coalesce(nullif(split_part(btrim(coalesce(u.full_name, '')), ' ', 1), ''), 'there'),
           'bank_url', rtrim(coalesce((app.settings()).notify_base_url, 'https://carmacars.ca'), '/')
                       || case when app.user_is_field(l.staff_id) then '/staff/field/pay#pay' else '/staff/profile#pay' end),
         '{}'::text[], 'staff_payout_bank_needed:' || l.staff_id || ':' || l.run_id, 'queued', now()
    from field_pay_lines l join field_pay_runs r on r.id = l.run_id join users u on u.id = l.staff_id
   where r.status = 'approved' and (l.run_id = p_run or (p_run is null and r.payouts_held_at is null))
     and l.status = 'pending' and l.gross_cents > 0 and l.currency = 'CAD' and not app.staff_is_test(l.staff_id)
     and u.email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' and not app.pay_line_on_airwallex(l.id)
     -- the transfer is with the bank already
     and not exists (select 1 from payout_sources s join payouts q on q.id = s.payout_id
                      where s.source = 'field_pay_line' and s.source_id = l.id and s.released_at is null and q.awx_transfer_id is not null)
     -- only an employee needs the two Canadian numbers; anyone else with a bank account (it may be abroad) is not asked, as before
     and not exists (select 1 from staff_payout_accounts a where a.user_id = l.staff_id and a.is_current and a.method = 'bank_transfer'
                      and (app.staff_bank_usable(a) or not app.pays_as_employee(l.staff_id)))
  on conflict (dedupe_key) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- the approval uses it in place of its own copy of the insert
do $$
declare
  d text := pg_get_functiondef('app.field_pay_run_approve(uuid, jsonb)'::regprocedure);
  a integer := position('  insert into notification_outbox' in d);
  e text := 'on conflict (dedupe_key) do nothing;';
  b integer;
begin
  b := position(e in substr(d, a));
  if a = 0 or b = 0 or position('staff_payout_bank_needed' in substr(d, a, b)) = 0 then raise exception '7419: the email of field_pay_run_approve was not found'; end if;
  execute left(d, a - 1) || '  perform app.staff_bank_ask(r.id);' || substr(d, a + b - 1 + length(e));
end $$;
select pg_temp.patch_fn('app.payroll_upkeep(date)'::regprocedure, 'perform app.payroll_release_held();', E'perform app.payroll_release_held();\n  perform app.staff_bank_ask();');

-- what the portal shows: is this person paid as an employee in Canada, and is their account missing its numbers
select pg_temp.patch_fn('app.staff_payout_read(uuid)'::regprocedure, $o$'at', x.created_at)$o$,
  $n$'at', x.created_at, 'incomplete', x.method = 'bank_transfer' and app.pays_as_employee(p_user) and not app.staff_bank_usable(x))$n$);
select pg_temp.patch_fn('app.staff_payout_read(uuid)'::regprocedure, $o$'methods', $o$, $n$'employee', app.pays_as_employee(p_user), 'methods', $n$);
select pg_temp.patch_fn('app.staff_payout_submit(uuid, jsonb)'::regprocedure, $o$  if v_m in ('e_transfer', 'paypal', 'wise') and$o$,
  $n$  if v_m = 'bank_transfer' and app.pays_as_employee(p_user)
     and (coalesce(p ->> 'institution_no', '') !~ '^\d{3}$' or coalesce(p ->> 'transit_no', '') !~ '^\d{5}$') then
    raise exception 'Enter the 3-digit institution number and the 5-digit transit number' using errcode = '22023';
  end if;
  if v_m in ('e_transfer', 'paypal', 'wise') and$n$);

-- the payee of a staff payout: the home address on file when it is in Canada, split into the parts Airwallex takes
select pg_temp.patch_fn('app.payout_payee(payouts)'::regprocedure, $o$'email', u.email) from users u where u.id = p.staff_user_id)$o$,
  $n$'email', u.email,
        'street', concat_ws('-', h.a ->> 'unit', h.a ->> 'address_line1'), 'city', h.a ->> 'city', 'province', h.a ->> 'province',
        'postal_code', coalesce(app.ca_postal_code(h.postal), h.a ->> 'postal_code'))
        from users u left join lateral (select app.split_ca_address(sp.home_address) as a, sp.home_postal_code as postal from staff_profiles sp where sp.user_id = u.id
                             and coalesce(app.ca_postal_code(sp.home_postal_code), '') ~ '^[A-Z][0-9][A-Z] [0-9][A-Z][0-9]$') h on true
       where u.id = p.staff_user_id)$n$);

do $$
declare f text;
begin
  foreach f in array array['app.staff_bank_usable(staff_payout_accounts)', 'app.staff_bank_ask(uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- CATALOGUE 7419 START (generated by supabase/seed/gen-catalogue.mjs; do not edit by hand)
insert into notification_catalogue (code, audience, also_sent_to, category, is_digest, digest_slot, from_address, reply_to,
    subject, preheader, timing, trigger_text, replaces_template, link_path, variables, template_html, template_text) values
  ('staff_payout_bank_needed', 'staff_field', array['staff_va_cs', 'staff_va_finance', 'staff_va_fleet', 'staff_va_sales']::text[], 'transactional', false, null, 'CarmaCars <hello@carmacars.ca>', 'contact@carmacars.ca', 'Add your bank account so your pay goes out by itself', 'We pay staff by bank transfer. Add your account in your staff profile.', 'Immediate, when the pay is approved', 'REQ-793 (6060), REQ-1080 (6680): a staff member''s pay is approved but they have no bank account on file, or one without its institution or transit number, so Airwallex cannot send it. Once a payout, or once a monthly run (7419).', null, null, '[{"name":"bank_url","type":"url"},{"name":"company_address","type":"string","global":true},{"name":"first_name","type":"string"}]'::jsonb, 'templates/staff_payout_bank_needed.html', 'templates/staff_payout_bank_needed.txt')
on conflict (code) do update set
  audience = excluded.audience, also_sent_to = excluded.also_sent_to, category = excluded.category,
  is_digest = excluded.is_digest, digest_slot = excluded.digest_slot, from_address = excluded.from_address,
  reply_to = excluded.reply_to, subject = excluded.subject, preheader = excluded.preheader, timing = excluded.timing,
  trigger_text = excluded.trigger_text, replaces_template = excluded.replaces_template, link_path = excluded.link_path,
  variables = excluded.variables, template_html = excluded.template_html, template_text = excluded.template_text,
  in_catalogue = true, updated_at = now();
select app.notification_catalogue_refresh();
-- CATALOGUE 7419 END

-- everyone waiting now
select app.staff_bank_ask();
