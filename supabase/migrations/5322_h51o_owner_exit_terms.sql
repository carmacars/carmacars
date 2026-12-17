-- 5322 (R50 hotfix 2, REQ-172, REQ-174). The owner, Oct 5: "car owners must give us a 2 month notice if they want their
-- car back or if they want us to purchase their car. if a vehicle owner wants, we can purchase their car for the blue book
-- value plus 10% but we need that 2 month notice" (and after 6 months the company covers the transfer-back fees).
--
-- 1. Program settings exit_notice_months (2): the notice an owner gives to take a car back or to sell it to us. The
--    Notice Period (notice_period_days, 30) stays for fee changes and for CarmaCars removing a car.
-- 2. app.give_exit_notice: the Exit Date is the end of 2 months' notice (app.exit_notice_ends), or of a rental then in
--    progress. A fleet supplier's car keeps the Notice Period of its signed fleet lease terms (owner_fleet_lease_terms).
--    The transfer-back fees after 6 months on the fleet policy stay with CarmaCars (free_retransfer_months, 0022).
-- 3. The buyout request (vehicle_buyouts, 0002): the owner asks in the owner portal (ops_do owner_buyout_request); the
--    request starts the 2-month clock (closes_by), takes the car's Canadian Black Book value when one is on file
--    (vehicles.black_book_value_cents) and the price value plus the Buyout Premium (10%); an Admin gets the To do
--    "Buyout request" due at the end of the notice and the email staff_buyout_requested; the owner gets
--    owner_buyout_requested. No price is ever made up: without a value the request says the value is looked up.
-- 4. An Admin enters the value, accepts, declines or closes the sale (admin_do owner_buyout_decide); the owner gets
--    owner_buyout_decided on accept or decline. Reads: ops_read owner_buyouts (the owner's car, or staff) and
--    admin_read owner_leaving (Admin > Owners > the owner: exits, buyouts and the terms).
-- 2b. REQ-178 (Nov 28 22:27): owners on the old agreement keep 30 days until they accept the new version: the 2 months
--    applies to an owner who accepted owner-v4-5322 (or a later owner agreement version) before giving notice, signed
--    the enrollment agreement after it was published, or opened the account after it (they read the new text when they
--    sign). Everyone else keeps the Notice Period (30 days). The version is published below (requires acceptance), so
--    the one-tap screen of 0721 asks every existing owner at the next sign-in.
-- 4b. An accepted buyout raises the Admin To do "Buyout accepted: sale papers and lender payoff", done when the sale is
--    closed. A request with no answer by closes_by lapses (hourly job), its To do closes and the owner is told.
-- 5. The site facts carry exit_notice_months (the list-your-car page says "2 months").
-- 6. REQ-174: the terms of use name the Privacy Policy and the Cancellation Policy instead of "Part 2" and "Part 3".
-- No applied migration is edited: functions are replaced whole (give_exit_notice), patched in place (the patch refuses
-- when the text is not found) or wrapped (_pre5322).
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '5322: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

-- ================================================================ 1. the setting
alter table program_settings
  add column exit_notice_months integer not null default 2 check (exit_notice_months between 1 and 12);
comment on column program_settings.exit_notice_months is 'REQ-172 (5322): months of notice an owner gives to take a car back or to have CarmaCars buy it (Enrollment Agreement 12.1 and 12.5, Exit Notice Period). Fee changes and CarmaCars removing a car keep notice_period_days.';
select set_config('app.settings_gen', gen_random_uuid()::text, true);

-- ================================================================ 2. the exit notice
-- REQ-172 and REQ-178: the notice an owner gives at p_at. A fleet supplier: the Notice Period of its lease terms in
-- force then. An owner on the new agreement (accepted owner-v4-5322 or later by p_at, signed after it, or an account
-- opened after it): the Exit Notice Period (2 months). Anyone else: the Notice Period of the old agreement (30 days).
create function app.exit_notice_rule(p_owner uuid, p_at timestamptz default now()) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  d date := app.local_date(p_at);
  ps program_settings := app.settings(app.local_date(p_at));
  o owners;
  v_new timestamptz := (select v.published_at from terms_versions v where v.doc_key = 'owner_agreement' and v.version = 'owner-v4-5322');
  v_days integer;
begin
  select * into o from owners where id = p_owner;
  select t.notice_days into v_days from owner_fleet_lease_terms t
   where t.owner_id = p_owner and t.effective_from <= d and (t.effective_to is null or t.effective_to > d)
   order by t.effective_from desc limit 1;
  if v_days is not null then
    return jsonb_build_object('basis', 'fleet_lease', 'days', v_days, 'text', v_days || ' days', 'ends_on', d + v_days);
  end if;
  if v_new is not null and (
       exists (select 1 from users u where u.id = o.user_id and u.created_at >= v_new)
    or exists (select 1 from owner_agreements a where a.owner_id = p_owner and a.kind = 'enrollment' and a.status = 'signed' and a.agreement_date >= app.local_date(v_new))
    or exists (select 1 from terms_acceptances a join terms_versions v on v.id = a.version_id
                where a.user_id = o.user_id and v.doc_key = 'owner_agreement' and v.published_at >= v_new and a.accepted_at <= p_at)) then
    return jsonb_build_object('basis', 'new_agreement', 'months', ps.exit_notice_months,
      'text', ps.exit_notice_months || ' month' || case when ps.exit_notice_months = 1 then '' else 's' end,
      'ends_on', (d + make_interval(months => ps.exit_notice_months))::date);
  end if;
  return jsonb_build_object('basis', 'old_agreement', 'days', ps.notice_period_days, 'text', ps.notice_period_days || ' days',
                            'ends_on', d + ps.notice_period_days);
end $$;

create function app.exit_notice_ends(p_owner uuid, p_at timestamptz default now()) returns date
language sql stable security definer set search_path = public, app, pg_temp as $$
  select (app.exit_notice_rule(p_owner, p_at) ->> 'ends_on')::date
$$;

create or replace function app.give_exit_notice(p_vehicle uuid, p_by uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v vehicles;
  o owners;
  ps program_settings := app.settings();
  v_staff boolean := app.user_is_admin(p_by) or app.user_va_has(p_by, 'cs', 'fleet');
  v_received timestamptz := coalesce(nullif(p ->> 'notice_received_at', '')::timestamptz, now());
  v_notice_ends date;
  v_exit date;
  v_months integer;
  v_payer text;
  v_id uuid;
begin
  p := coalesce(p, '{}'::jsonb);
  select * into v from vehicles where id = p_vehicle for update;
  if v.id is null then raise exception 'Vehicle not found' using errcode = 'P0002'; end if;
  if not v_staff and not app.user_owns_vehicle(p_by, p_vehicle) then
    raise exception 'Not permitted: an owner gives notice only on their own vehicle' using errcode = '42501';
  end if;
  if v.status = 'onboarding' then
    raise exception 'This vehicle is still being onboarded: withdraw it instead of giving notice' using errcode = '23514';
  end if;
  if v.status not in ('ready_to_list', 'available', 'on_rent', 'cleaning', 'out_of_service') then
    raise exception 'Notice cannot be given on a vehicle that is %', v.status using errcode = '23514';
  end if;
  if exists (select 1 from vehicle_buyouts b where b.vehicle_id = v.id and b.status in ('offered', 'accepted')) then
    raise exception 'A buyout request for this car is open: it ends with the sale or our answer, so no exit notice is needed' using errcode = '23514';
  end if;
  ps := app.settings(app.local_date(v_received));
  -- 5322 (REQ-172, REQ-178): 2 months' notice on the new agreement, 30 days on the old one, a fleet supplier its lease terms
  v_notice_ends := app.exit_notice_ends(v.owner_id, v_received);
  select greatest(v_notice_ends, max(app.local_date(b.return_at))) into v_exit
    from bookings b
   where b.vehicle_id = v.id and b.status in ('confirmed', 'on_rent')
     and b.pickup_at < app.local_midnight(v_notice_ends + 1) and b.return_at > app.local_midnight(v_notice_ends);
  v_exit := coalesce(v_exit, v_notice_ends);
  v_months := case when v.fleet_policy_added_on is null then 0
                   else (extract(year from age(v_exit, v.fleet_policy_added_on)) * 12 + extract(month from age(v_exit, v.fleet_policy_added_on)))::integer end;
  v_payer := public.calc_retransfer_payer(v_months, false, false, false, ps.free_retransfer_months);

  insert into vehicle_exits (vehicle_id, initiated_by, reason, notice_received_at, notice_ends_on, exit_date, months_on_fleet_policy,
                             retransfer_fees_paid_by, retransfer_due_on, retransferred_to, given_by)
  values (v.id, case when v_staff and nullif(p ->> 'initiated_by', '') is not null then p ->> 'initiated_by' else 'owner' end,
          nullif(btrim(p ->> 'reason'), ''), v_received, v_notice_ends, v_exit, v_months, v_payer,
          app.add_business_days(v_exit, ps.retransfer_business_days), nullif(btrim(p ->> 'return_registration_to'), ''), p_by)
  returning id into v_id;
  update vehicles set status = 'exit_notice', exit_date = v_exit where id = v.id;
  insert into vehicle_calendar_blocks (vehicle_id, reason, starts_at, ends_at, note, created_by)
  values (v.id, 'exit', app.local_midnight(v_exit), null, 'Exit Date', p_by);

  select * into o from owners where id = v.owner_id;
  perform app.emit_event('owner_exit_notice_received', 'vehicle_exit', v_id,
    jsonb_build_object('owner_id', o.id, 'first_name', coalesce(o.first_name, split_part(o.legal_name, ' ', 1)), 'vehicle_id', v.id,
                       'vehicle_name', app.vehicle_name(v.id), 'exit_date', v_exit, 'notice_ends_on', v_notice_ends,
                       'retransfer_fees_paid_by', v_payer),
    'owner_exit_notice_received:' || v_id || ':notice');
  perform app.emit_event('staff_exit_notice_received', 'vehicle_exit', v_id,
    jsonb_build_object('owner_id', o.id, 'owner_name', o.legal_name, 'vehicle_id', v.id, 'vehicle_name', app.vehicle_name(v.id),
                       'exit_date', v_exit, 'retransfer_fees_paid_by', v_payer),
    'staff_exit_notice_received:' || v_id || ':notice');
  return jsonb_build_object('exit_id', v_id, 'notice_ends_on', v_notice_ends, 'exit_date', v_exit, 'months_on_fleet_policy', v_months,
                            'retransfer_fees_paid_by', v_payer, 'retransfer_due_on', app.add_business_days(v_exit, ps.retransfer_business_days));
end $$;

-- the exit email says which notice set the date
select pg_temp.patch_fn('app.ntf_payload_base(text, app_events, jsonb)'::regprocedure,
  $o$'exit_date_basis', 'The notice period in your Enrollment Agreement',$o$,
  $n$'exit_date_basis', 'The end of the notice in your agreement, or of a rental then in progress',$n$);

-- ================================================================ 3. the buyout request
alter table vehicle_buyouts
  add column requested_by  uuid references users (id),
  add column note          text check (char_length(note) <= 500),
  add column decided_at    timestamptz,
  add column decision_note text check (char_length(decision_note) <= 500);
comment on column vehicle_buyouts.closes_by is 'REQ-172 (5322): the end of the 2-month notice the request started (Exit Notice Period). CarmaCars answers by then; the sale closes by then.';
create unique index vehicle_buyouts_open on vehicle_buyouts (vehicle_id) where status in ('offered', 'accepted');
alter table vehicle_buyouts enable row level security;

insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, procedure_no, completion_rule, description)
values ('owner_buyout', 'admin', 'Buyout request', 'normal', 'none', null, 16, null,
        'An owner asks CarmaCars to buy their car (REQ-172). Enter the Canadian Black Book value on the owner page (the price is the value plus 10%), then accept or decline before the end of the 2-month notice. Accepting or declining closes this To do.'),
       ('owner_buyout_close', 'admin', 'Buyout accepted: sale papers and lender payoff', 'high', 'none', null, 16, null,
        'A buyout is accepted (REQ-172). Send the owner the bill of sale and transfer papers, get the lender or lease company payoff statement and pay it from the price first, then pay the owner the rest. Mark the sale done on the owner page (Sale done) by the end of the notice: that closes this To do.');

-- the price text: a value on file gives the price; no value says it is looked up (a price is never made up)
create function app.buyout_value_note(b vehicle_buyouts) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when b.black_book_value_cents is null
              then format('Canadian Black Book value plus %s%%, plus any sales tax. We look up the value and tell you the price.', trim_scale(b.premium_bps / 100.0))
              else format('Canadian Black Book value %s plus %s%%: %s, plus any sales tax', app.fmt_money(b.black_book_value_cents),
                          trim_scale(b.premium_bps / 100.0), app.fmt_money(b.price_cents)) end
$$;

create function app.buyout_row(b vehicle_buyouts) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('id', b.id, 'vehicle_id', b.vehicle_id, 'vehicle_name', app.vehicle_name(b.vehicle_id), 'status', b.status,
           'offered_on', b.offered_on, 'closes_by', b.closes_by, 'black_book_value_cents', b.black_book_value_cents,
           'premium_bps', b.premium_bps, 'price_cents', b.price_cents, 'note', b.note, 'decided_at', b.decided_at,
           'decision_note', b.decision_note, 'closed_on', b.closed_on, 'value_note', app.buyout_value_note(b))
$$;

create function app.owner_buyout_request(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v vehicles;
  o owners;
  b vehicle_buyouts;
  ps program_settings := app.settings();
  v_staff boolean := app.user_is_admin(p_by) or app.user_va_has(p_by, 'cs', 'fleet');
  v_today date := app.today();
  v_base text := rtrim(coalesce((app.settings()).notify_base_url, 'https://carmacars.ca'), '/');
begin
  p := coalesce(p, '{}'::jsonb);
  select * into v from vehicles where id = nullif(p ->> 'vehicle_id', '')::uuid for update;
  if v.id is null then raise exception 'Car not found' using errcode = 'P0002'; end if;
  if not v_staff and not app.user_owns_vehicle(p_by, v.id) then
    raise exception 'Not permitted: an owner asks for a buyout only of their own car' using errcode = '42501';
  end if;
  select * into o from owners where id = v.owner_id;
  if o.onboarding_route = 'fleet_supplier' then
    raise exception 'A car on the fleet lease has no buyout: give notice to take it back instead' using errcode = '23514';
  end if;
  if exists (select 1 from vehicle_exits e where e.vehicle_id = v.id and e.status = 'notice') then
    raise exception 'This car is under exit notice. Withdraw the notice first if you want us to buy it instead' using errcode = '23514';
  end if;
  if v.status not in ('ready_to_list', 'available', 'on_rent', 'cleaning', 'out_of_service') then
    raise exception 'A buyout cannot be asked for a car that is %', v.status using errcode = '23514';
  end if;
  if exists (select 1 from vehicle_buyouts x where x.vehicle_id = v.id and x.status in ('offered', 'accepted')) then
    raise exception 'A buyout request for this car is already open' using errcode = '23514';
  end if;
  insert into vehicle_buyouts (vehicle_id, offered_on, black_book_value_cents, premium_bps, price_cents, closes_by, requested_by, note)
  values (v.id, v_today, v.black_book_value_cents, ps.buyout_premium_bps,
          case when v.black_book_value_cents is not null then public.calc_buyout_price(v.black_book_value_cents, ps.buyout_premium_bps) end,
          app.exit_notice_ends(v.owner_id, now()), p_by, nullif(left(btrim(coalesce(p ->> 'note', '')), 500), ''))
  returning * into b;
  perform app.raise_task(p_type => 'owner_buyout', p_title => format('Buyout request: %s (%s), decide by %s', app.vehicle_name(v.id), o.legal_name, app.fmt_day(b.closes_by)),
      p_vehicle => v.id, p_owner => o.id, p_related_table => 'vehicle_buyouts', p_related_id => b.id,
      p_due_at => app.local_midnight(b.closes_by), p_dedupe => 'owner_buyout:' || b.id, p_created_by => p_by);
  perform app.emit_event('owner_buyout_requested', 'vehicle_buyout', b.id,
    jsonb_build_object('owner_id', o.id, 'vehicle_id', v.id, 'vehicle_name', app.vehicle_name(v.id), 'requested_on', app.fmt_day(v_today),
                       'decide_by', app.fmt_day(b.closes_by), 'value_note', app.buyout_value_note(b),
                       'portal_url', v_base || '/owner/vehicles/' || v.id || '#leaving'),
    'owner_buyout_requested:' || b.id);
  perform app.emit_event('staff_buyout_requested', 'vehicle_buyout', b.id,
    jsonb_build_object('owner_id', o.id, 'owner_name', o.legal_name, 'vehicle_id', v.id, 'vehicle_name', app.vehicle_name(v.id),
                       'requested_on', app.fmt_day(v_today), 'decide_by', app.fmt_day(b.closes_by),
                       'value_note', case when b.black_book_value_cents is null then 'No Canadian Black Book value on file yet' else app.buyout_value_note(b) end,
                       'note', coalesce(b.note, 'None'), 'admin_url', v_base || '/admin/owners/' || o.id || '#leaving', '_immediate', true),
    'staff_buyout_requested:' || b.id);
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (p_by, 'owner_buyout_request', 'vehicle_buyouts', b.id::text, null, to_jsonb(b));
  return app.buyout_row(b);
end $$;

-- ================================================================ 4. an Admin answers
-- p: {buyout_id, black_book_value_cents (optional), decision (optional: accepted, declined, closed), note}
create function app.owner_buyout_decide(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b vehicle_buyouts;
  b0 vehicle_buyouts;
  o owners;
  v_value bigint := nullif(btrim(coalesce(p ->> 'black_book_value_cents', '')), '')::bigint;
  v_decision text := nullif(btrim(coalesce(p ->> 'decision', '')), '');
  v_note text := nullif(left(btrim(coalesce(p ->> 'note', '')), 500), '');
  v_base text := rtrim(coalesce((app.settings()).notify_base_url, 'https://carmacars.ca'), '/');
begin
  if not app.user_is_admin(p_by) then raise exception 'Only an Admin answers a buyout request' using errcode = '42501'; end if;
  select * into b from vehicle_buyouts where id = nullif(p ->> 'buyout_id', '')::uuid for update;
  if b.id is null then raise exception 'Buyout request not found' using errcode = 'P0002'; end if;
  b0 := b;
  if v_value is null and v_decision is null then raise exception 'Enter the value or choose an answer' using errcode = '22023'; end if;
  if v_decision is not null and v_decision not in ('accepted', 'declined', 'closed') then
    raise exception 'The answer is accepted, declined or closed' using errcode = '22023';
  end if;
  if v_value is not null then
    if b.status not in ('offered', 'accepted') then raise exception 'This request is %: its value no longer changes', b.status using errcode = '23514'; end if;
    if v_value <= 0 then raise exception 'Enter the Canadian Black Book value in dollars, above 0' using errcode = '22023'; end if;
    b.black_book_value_cents := v_value;
    b.price_cents := public.calc_buyout_price(v_value, b.premium_bps);
  end if;
  if v_decision = 'accepted' then
    if b.status <> 'offered' then raise exception 'Only an open request is accepted (this one is %)', b.status using errcode = '23514'; end if;
    if b.black_book_value_cents is null then raise exception 'Enter the Canadian Black Book value before accepting: the price is that value plus the premium' using errcode = '23514'; end if;
  elsif v_decision = 'declined' then
    if b.status not in ('offered', 'accepted') then raise exception 'This request is already %', b.status using errcode = '23514'; end if;
  elsif v_decision = 'closed' then
    if b.status <> 'accepted' then raise exception 'Only an accepted buyout is closed (the sale is done)' using errcode = '23514'; end if;
    b.closed_on := app.today();
  end if;
  if v_decision is not null then
    b.status := v_decision; b.decided_by := p_by; b.decided_at := now(); b.decision_note := coalesce(v_note, b.decision_note);
  end if;
  update vehicle_buyouts set black_book_value_cents = b.black_book_value_cents, price_cents = b.price_cents, status = b.status,
         decided_by = b.decided_by, decided_at = b.decided_at, decision_note = b.decision_note, closed_on = b.closed_on
   where id = b.id;
  if v_decision = 'accepted' then
    perform app.raise_task(p_type => 'owner_buyout_close', p_title => format('Buyout accepted: %s, sale papers and lender payoff by %s', app.vehicle_name(b.vehicle_id), app.fmt_day(b.closes_by)),
        p_vehicle => b.vehicle_id, p_owner => (select v.owner_id from vehicles v where v.id = b.vehicle_id), p_related_table => 'vehicle_buyouts', p_related_id => b.id,
        p_due_at => app.local_midnight(b.closes_by), p_dedupe => 'owner_buyout_close:' || b.id, p_created_by => p_by);
  end if;
  if v_decision in ('declined', 'closed') then
    update tasks set status = case when v_decision = 'closed' then 'done' else 'cancelled' end, completed_at = now(), completed_by = p_by,
           completion_note = 'Buyout ' || v_decision
     where related_id = b.id and task_type = 'owner_buyout_close' and status in ('open', 'in_progress', 'waiting');
  end if;
  if v_decision in ('accepted', 'declined') then
    update tasks set status = 'done', completed_at = now(), completed_by = p_by, completion_note = 'Buyout ' || v_decision
     where related_id = b.id and task_type = 'owner_buyout' and status in ('open', 'in_progress', 'waiting');
    select o2.* into o from owners o2 join vehicles v on v.owner_id = o2.id where v.id = b.vehicle_id;
    perform app.emit_event('owner_buyout_decided', 'vehicle_buyout', b.id,
      jsonb_build_object('owner_id', o.id, 'vehicle_id', b.vehicle_id, 'vehicle_name', app.vehicle_name(b.vehicle_id),
        'decision_word', v_decision,
        'decision_lead', case v_decision when 'accepted' then format('We accept your offer to sell us your %s.', app.vehicle_name(b.vehicle_id))
                                         else format('We will not buy your %s. It stays in the program as before.', app.vehicle_name(b.vehicle_id)) end,
        'value_text', coalesce(app.fmt_money(b.black_book_value_cents), 'Not looked up'),
        'premium_pct', trim_scale(b.premium_bps / 100.0)::text || '%',
        'price_text', case when b.price_cents is null then 'None' else app.fmt_money(b.price_cents) || ', plus any sales tax' end,
        'decide_by', app.fmt_day(b.closes_by),
        'decision_next', case v_decision when 'accepted' then 'The sale closes by the end of the notice, as is, with clear title. Any lender or lease company is paid from the price first. We send you the papers to sign.'
                              else coalesce('Why: ' || v_note || '. ', '') || 'You can still give notice to take the car back, or ask again later.' end,
        'portal_url', v_base || '/owner/vehicles/' || b.vehicle_id || '#leaving'),
      'owner_buyout_decided:' || b.id || ':' || v_decision);
  end if;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (p_by, 'owner_buyout_decide', 'vehicle_buyouts', b.id::text, to_jsonb(b0), to_jsonb(b));
  return app.buyout_row(b);
end $$;

-- the terms in force, for the owner portal and Admin
create function app.owner_exit_terms() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('exit_notice_months', s.exit_notice_months, 'free_retransfer_months', s.free_retransfer_months,
                            'buyout_premium_bps', s.buyout_premium_bps) from app.settings() s
$$;

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5322;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_vehicle uuid;
begin
  if p_call in ('ops_do', 'va_do', 'admin_do') and p_name = 'owner_buyout_request' then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return app.owner_buyout_request(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
  if p_call = 'admin_do' and p_name = 'owner_buyout_decide' then
    perform app.door_begin(p_user, p_aal);
    return app.owner_buyout_decide(p_user, p);
  end if;
  if p_call in ('ops_read', 'va_read', 'admin_read') and p_name = 'owner_buyouts' then
    perform app.door_begin(p_user, p_aal);
    v_vehicle := nullif(p ->> 'vehicle_id', '')::uuid;
    if not (app.user_is_admin(p_user) or app.user_va_has(p_user, 'cs', 'fleet') or app.user_owns_vehicle(p_user, v_vehicle)) then
      raise exception 'Not permitted' using errcode = '42501';
    end if;
    return jsonb_build_object('terms', app.owner_exit_terms() || jsonb_build_object('exit_notice', app.exit_notice_rule((select v.owner_id from vehicles v where v.id = v_vehicle))),
      'buyouts', (select coalesce(jsonb_agg(app.buyout_row(b) order by b.created_at desc), '[]'::jsonb) from vehicle_buyouts b where b.vehicle_id = v_vehicle));
  end if;
  if p_call = 'admin_read' and p_name = 'owner_leaving' then
    perform app.door_begin(p_user, p_aal);
    if not app.user_is_admin(p_user) then raise exception 'Not permitted' using errcode = '42501'; end if;
    return jsonb_build_object('terms', app.owner_exit_terms() || jsonb_build_object('exit_notice', app.exit_notice_rule(nullif(coalesce(p ->> 'owner_id', p ->> 'owner'), '')::uuid)),
      'exits', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'vehicle_id', e.vehicle_id, 'vehicle_name', app.vehicle_name(e.vehicle_id),
                  'status', e.status, 'notice_received_at', e.notice_received_at, 'notice_ends_on', e.notice_ends_on, 'exit_date', e.exit_date,
                  'months_on_fleet_policy', e.months_on_fleet_policy, 'retransfer_fees_paid_by', e.retransfer_fees_paid_by) order by e.created_at desc), '[]'::jsonb)
                  from vehicle_exits e join vehicles v on v.id = e.vehicle_id
                 where v.owner_id::text = coalesce(p ->> 'owner_id', p ->> 'owner') and e.status in ('notice', 'exited')),
      'buyouts', (select coalesce(jsonb_agg(app.buyout_row(b) order by b.created_at desc), '[]'::jsonb)
                    from vehicle_buyouts b join vehicles v on v.id = b.vehicle_id where v.owner_id::text = coalesce(p ->> 'owner_id', p ->> 'owner')));
  end if;
  return app.door_pre5322(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre5322(uuid, text, text, text, jsonb)'::regprocedure);

-- ================================================================ 5. the site facts
select pg_temp.patch_fn('app.public_site_facts()'::regprocedure,
  $o$'notice_period_days', s.notice_period_days,$o$,
  $n$'notice_period_days', s.notice_period_days,
    'exit_notice_months', s.exit_notice_months,$n$);

-- ================================================================ 6. REQ-174: the terms name the policies
update site_content_blocks
   set body = replace(replace(body,
         'Part 2 explains how we handle personal information. Part 3 summarises refunds.',
         'Our Privacy Policy explains how we handle personal information. Our Cancellation and Refund Policy sets out refunds.'),
         'we keep records as Part 2 says.', 'we keep records as our Privacy Policy says.')
 where block_key = 'legal.terms';

-- ================================================================ 7. the emails of 3 and 4
-- CATALOGUE 5322 START (generated by supabase/seed/5322_gen_catalogue.mjs; do not edit by hand)
insert into notification_catalogue (code, audience, also_sent_to, category, is_digest, digest_slot, from_address, reply_to,
    subject, preheader, timing, trigger_text, replaces_template, link_path, variables, template_html, template_text) values
  ('owner_buyout_requested', 'owner', '{}'::text[], 'transactional', false, null, 'CarmaCars <owners@carmacars.ca>', 'owners@carmacars.ca', 'We have your buyout request for your {{vehicle_name}}', 'Our answer comes by {{decide_by}}, the end of the notice.', 'Immediate', 'REQ-172 (migration 5322): the owner asks CarmaCars to buy one of their cars, in the owner portal on the car page (Leaving). The request starts the notice (2 months on the new agreement, 30 days until the owner accepts it); an Admin gets the To do "Buyout request" and the email staff_buyout_requested at the same moment.', null, null, '[{"name":"company_address","type":"string","global":true},{"name":"contact_email","type":"string","global":true},{"name":"decide_by","type":"string"},{"name":"first_name","type":"string"},{"name":"instagram_url","type":"url","global":true},{"name":"opening_hours","type":"string","global":true},{"name":"portal_url","type":"url"},{"name":"reply_time","type":"string","global":true},{"name":"requested_on","type":"string"},{"name":"support_phone","type":"string","global":true},{"name":"tiktok_url","type":"url","global":true},{"name":"value_note","type":"string"},{"name":"vehicle_name","type":"string"}]'::jsonb, 'templates/owner_buyout_requested.html', 'templates/owner_buyout_requested.txt'),
  ('owner_buyout_decided', 'owner', '{}'::text[], 'transactional', false, null, 'CarmaCars <owners@carmacars.ca>', 'owners@carmacars.ca', 'Your buyout request for your {{vehicle_name}}: {{decision_word}}', '{{decision_lead}}', 'Immediate', 'REQ-172 (migration 5322): an Admin accepts or declines an owner''s buyout request (Admin > Owners > the owner, Leaving and buyouts), or the request lapses with no answer by the end of the notice (app.job_buyouts_lapse). Accepted needs the Canadian Black Book value on the request; the price is that value plus the Buyout Premium (10%).', null, null, '[{"name":"company_address","type":"string","global":true},{"name":"contact_email","type":"string","global":true},{"name":"decide_by","type":"string"},{"name":"decision_lead","type":"string"},{"name":"decision_next","type":"string"},{"name":"decision_word","type":"string"},{"name":"first_name","type":"string"},{"name":"instagram_url","type":"url","global":true},{"name":"opening_hours","type":"string","global":true},{"name":"portal_url","type":"url"},{"name":"premium_pct","type":"string"},{"name":"price_text","type":"string"},{"name":"reply_time","type":"string","global":true},{"name":"support_phone","type":"string","global":true},{"name":"tiktok_url","type":"url","global":true},{"name":"value_text","type":"string"},{"name":"vehicle_name","type":"string"}]'::jsonb, 'templates/owner_buyout_decided.html', 'templates/owner_buyout_decided.txt'),
  ('staff_buyout_requested', 'staff_admin', '{}'::text[], 'transactional', false, null, 'CarmaCars <owners@carmacars.ca>', 'contact@carmacars.ca', 'Buyout request: {{owner_name}}, {{vehicle_name}}, decide by {{decide_by}}', 'Enter the Canadian Black Book value, then accept or decline.', 'Immediate', 'REQ-172 (migration 5322): an owner asks CarmaCars to buy one of their cars (owner portal, the car page, Leaving). Sent to the Admins at once, with the To do "Buyout request" due at the end of the notice.', null, null, '[{"name":"admin_url","type":"url"},{"name":"company_address","type":"string","global":true},{"name":"decide_by","type":"string"},{"name":"note","type":"string"},{"name":"owner_name","type":"string"},{"name":"requested_on","type":"string"},{"name":"value_note","type":"string"},{"name":"vehicle_name","type":"string"}]'::jsonb, 'templates/staff_buyout_requested.html', 'templates/staff_buyout_requested.txt')
on conflict (code) do update set
  audience = excluded.audience, also_sent_to = excluded.also_sent_to, category = excluded.category,
  is_digest = excluded.is_digest, digest_slot = excluded.digest_slot, from_address = excluded.from_address,
  reply_to = excluded.reply_to, subject = excluded.subject, preheader = excluded.preheader, timing = excluded.timing,
  trigger_text = excluded.trigger_text, replaces_template = excluded.replaces_template, link_path = excluded.link_path,
  variables = excluded.variables, template_html = excluded.template_html, template_text = excluded.template_text,
  in_catalogue = true, updated_at = now();
select app.notification_catalogue_refresh();
-- CATALOGUE 5322 END
update notification_catalogue set emitted_by = 'app.owner_buyout_request (5322): an owner asks CarmaCars to buy their car'
 where code in ('owner_buyout_requested', 'staff_buyout_requested');
update notification_catalogue set emitted_by = 'app.owner_buyout_decide (5322): an Admin accepts or declines a buyout request'
 where code = 'owner_buyout_decided';

-- ================================================================ 4b. no answer by the end of the notice: lapsed
create function app.job_buyouts_lapse() returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b vehicle_buyouts;
  o owners;
  n integer := 0;
  v_base text := rtrim(coalesce((app.settings()).notify_base_url, 'https://carmacars.ca'), '/');
begin
  for b in select * from vehicle_buyouts where status = 'offered' and closes_by < app.today() for update skip locked loop
    update vehicle_buyouts set status = 'lapsed', decided_at = now(), decision_note = 'No answer by the end of the notice' where id = b.id;
    update tasks set status = 'cancelled', completed_at = now(), completion_note = 'Buyout request lapsed'
     where related_id = b.id and task_type = 'owner_buyout' and status in ('open', 'in_progress', 'waiting');
    select o2.* into o from owners o2 join vehicles v on v.owner_id = o2.id where v.id = b.vehicle_id;
    perform app.emit_event('owner_buyout_decided', 'vehicle_buyout', b.id,
      jsonb_build_object('owner_id', o.id, 'vehicle_id', b.vehicle_id, 'vehicle_name', app.vehicle_name(b.vehicle_id), 'decision_word', 'lapsed',
        'decision_lead', format('We did not answer your offer to sell us your %s by the end of the notice, so the request has lapsed. The car stays in the program.', app.vehicle_name(b.vehicle_id)),
        'value_text', coalesce(app.fmt_money(b.black_book_value_cents), 'Not looked up'), 'premium_pct', trim_scale(b.premium_bps / 100.0)::text || '%',
        'price_text', case when b.price_cents is null then 'None' else app.fmt_money(b.price_cents) || ', plus any sales tax' end,
        'decide_by', app.fmt_day(b.closes_by), 'decision_next', 'You can ask again, or give notice to take the car back.',
        'portal_url', v_base || '/owner/vehicles/' || b.vehicle_id || '#leaving'),
      'owner_buyout_decided:' || b.id || ':lapsed');
    n := n + 1;
  end loop;
  return n;
end $$;

do $$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    raise notice 'pg_cron is not available here: the buyout lapse job is not scheduled';
    return;
  end if;
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise warning 'pg_cron could not be created in this database (%): the buyout lapse job is not scheduled', sqlerrm;
    return;
  end;
  perform cron.schedule('carmacars-buyouts-lapse', '23 * * * *', $q$select app.job_buyouts_lapse()$q$);
end $$;

-- ================================================================ 2b. the new owner agreement version (REQ-178)
-- Published with "Requires acceptance": every existing owner sees the one-tap screen (0721) at the next sign-in. Until
-- they accept it, app.exit_notice_rule keeps their 30 days.
insert into terms_versions (doc_key, version, title, summary, body, body_sha256, requires_acceptance, published_by)
select x.doc_key, x.version, x.title, x.summary, x.body, encode(sha256(convert_to(x.body, 'UTF8')), 'hex'), true, app.system_admin()
  from (values ('owner_agreement', 'owner-v4-5322', 'Owner program agreement',
    'To take a car back, or to have us buy it, you now give 2 months'' notice instead of 30 days. We can buy your car for its Canadian Black Book value plus 10%, plus any sales tax; buying is our choice and we answer by the end of the notice. After 6 months on our fleet policy we still pay the transfer-back fees. Until you accept, your 30 days stay.',
    E'12.1 There is no minimum term. The Owner may take back or sell any Vehicle on written notice of the Exit Notice Period (2 months). Its Exit Date is the last day of that period or, if later, the end of a Rental then in progress. The Owner''s other Vehicles stay in the Program.\n\n12.2 CarmaCars may remove a Vehicle for any reason on written notice of the Notice Period (30 days).\n\n12.4 After the Free Re-Transfer Period (6 months on the Fleet Policy), CarmaCars covers the fees to transfer the Vehicle back. Before that, the Owner pays them.\n\n12.5 Buyout. CarmaCars may, at its sole option, buy a Vehicle the Owner offers to it in writing with notice of the Exit Notice Period. The price is Canadian Black Book value plus the Buyout Premium (10%), plus any sales tax. CarmaCars answers in writing by the end of that notice. The sale closes by the end of that notice, as is, with clear title, and any Finance Party is paid from the price first.')
  ) x(doc_key, version, title, summary, body)
on conflict (doc_key, version) do nothing;

-- the owner's texts (every customer email has its own text, 0096)
insert into sms_templates (code, label, body, urgent, sort_order) values
  ('owner_buyout_requested', 'Owner: buyout request received', 'CarmaCars: we have your request to sell us your {{vehicle_name}}. Our answer comes by {{decide_by}}. Details: {{link}}', false, 114),
  ('owner_buyout_decided', 'Owner: buyout answer', 'CarmaCars: your buyout request for your {{vehicle_name}} is {{decision_word}}. Details: {{link}}', false, 115)
on conflict (code) do nothing;

-- ================================================================ privileges: the server only
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname in ('exit_notice_rule', 'exit_notice_ends', 'job_buyouts_lapse', 'buyout_value_note', 'buyout_row', 'owner_buyout_request',
                    'owner_buyout_decide', 'owner_exit_terms', 'door_pre5322') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
