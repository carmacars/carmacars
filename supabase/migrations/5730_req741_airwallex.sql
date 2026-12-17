-- REQ-741 (Dec 4 2026): Airwallex is the card processor, fully integrated. REQ-580: every Airwallex charge is paired to a
-- booking or flagged. REQ-689 (part): Stripe closed the account and Helcim rejected it, so the card switch moves to Airwallex;
-- Stripe and Helcim records stay readable for history and reconciliation.
--   1. The card switch: Program settings card_provider and the processor state take airwallex; production moves to it.
--   2. Payments know Airwallex: an intent id int_... or a refund rfd_... is Airwallex's, whatever the recording function wrote.
--   3. A payment taken outside the site (an Airwallex payment link, the dashboard) links to its booking as a Stripe one does.
--   4. Airwallex's refunds and disputes, recorded once each from its webhook, with To dos for Finance and the Admins.
--   5. A payment no booking knows: a To do to pair it (REQ-580).
--   6. Payouts: Airwallex settlements into Payout reconciliation (processor airwallex).
--   7. The connector: airwallex_account, airwallex_find_payments, airwallex_record_paid, airwallex_payment_link,
--      airwallex_import_payouts. Reads and money stay in the web layer (api/mcp airwallexTool); nothing charges or refunds.

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '5730: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. the card switch
alter table program_settings drop constraint if exists program_settings_card_provider_check;
alter table program_settings add constraint program_settings_card_provider_check check (card_provider in ('airwallex', 'stripe', 'helcim'));
alter table program_settings alter column card_provider set default 'airwallex';
-- the row in force and any later one; dated history rows keep the processor they had
update program_settings set card_provider = 'airwallex'
 where card_provider is distinct from 'airwallex'
   and effective_from >= coalesce((select max(effective_from) from program_settings where effective_from <= now()), '-infinity');
comment on column program_settings.card_provider is
  'The card processor (3650; REQ-741 Dec 2026): airwallex. stripe (account closed) and helcim (rejected) are kept for history. Card payments are off by themselves while the processor cannot take charges or has no keys on the server.';

alter table card_processor_state drop constraint if exists card_processor_state_provider_check;
alter table card_processor_state add constraint card_processor_state_provider_check check (provider in ('airwallex', 'stripe', 'helcim'));
select pg_temp.patch_fn('app.card_processor_report(text, boolean, boolean, text)'::regprocedure,
  $o$not in ('stripe', 'helcim')$o$, $n$not in ('airwallex', 'stripe', 'helcim')$n$);

-- ================================================================ 2. the provider of each payment
alter table payments drop constraint if exists payments_provider_check;
alter table payments add constraint payments_provider_check check (provider is null or provider in ('airwallex', 'stripe', 'helcim'));
comment on column payments.provider is 'r50 (3710), REQ-741: the card processor that took this payment (airwallex, or stripe and helcim for history); empty for money taken another way (e-Transfer, bank transfer, cash). Set from its processor details.';

create or replace function app.processor_details_provider() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if coalesce(new.processor_payment_id, '') like 'hc\_%' or coalesce(new.processor_refund_id, '') like 'hcr\_%' then new.processor := 'helcim'; end if;
  -- REQ-741: Airwallex's PaymentIntents are int_..., its refunds rfd_...
  if coalesce(new.processor_payment_id, '') like 'int\_%' or coalesce(new.processor_refund_id, '') like 'rfd\_%' then new.processor := 'airwallex'; end if;
  return new;
end $$;
create or replace function app.processor_details_after() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  update payments set provider = new.processor where id = new.payment_id and new.processor in ('airwallex', 'stripe', 'helcim') and provider is distinct from new.processor;
  if new.processor = 'helcim' and exists (select 1 from helcim_intents h where h.id = new.processor_payment_id and h.held_as_charge) then
    update deposits set held_as_charge = true, hold_expires_at = null, hold_expiry_from_bank = false where hold_payment_id = new.payment_id and not held_as_charge;
  end if;
  return null;
end $$;

-- ================================================================ 3. a payment taken outside the site, linked to its booking
select pg_temp.patch_fn('app.stripe_untied_plan(uuid, bigint, text, text, text)'::regprocedure,
  $o$'^(pi|hc)_[A-Za-z0-9_]{6,}$'$o$, $n$'^(pi|hc|int)_[A-Za-z0-9_]{6,}$'$n$);
select pg_temp.patch_fn('public.server_stripe_link_untied(uuid, uuid, jsonb)'::regprocedure,
  $o$v_note text := 'Card taken in the Stripe Dashboard (no booking in Stripe), linked by the connector';$o$,
  $n$v_note text := case when coalesce(p_verified ->> 'intent_id', '') like 'int\_%' then 'Card taken in Airwallex (a payment link or the dashboard), linked to the booking'
                         else 'Card taken in the Stripe Dashboard (no booking in Stripe), linked by the connector' end;$n$);

-- the Admin link and the card record accept an Airwallex payment (int_) as they accept a Stripe one; the processor label
-- follows the id (processor_details_after), so the duplicate check looks at both processors
select pg_temp.patch_fn('app.link_stripe_payment(uuid, jsonb)'::regprocedure,
  $o$v_intent !~ '^pi_[A-Za-z0-9_]{6,}$'$o$, $n$v_intent !~ '^(pi|int)_[A-Za-z0-9_]{6,}$'$n$);
select pg_temp.patch_fn('app.record_card_payment_pre0203(uuid, jsonb)'::regprocedure,
  $o$v_sid !~ '^(pi|ch)_[A-Za-z0-9_]{6,}$'$o$, $n$v_sid !~ '^(pi|ch|int)_[A-Za-z0-9_]{6,}$'$n$);
select pg_temp.patch_fn('app.record_card_payment_pre0203(uuid, jsonb)'::regprocedure,
  $o$where x.processor = 'stripe' and (x.processor_payment_id = v_intent$o$, $n$where x.processor in ('stripe', 'airwallex') and (x.processor_payment_id = v_intent$n$);

-- ================================================================ 4. refunds and disputes from Airwallex's webhook
insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description) values
  ('airwallex_untied', 'finance', 'An Airwallex payment is not on any booking', 'high', 'end_of_day', null, 'REQ-580: a payment taken in Airwallex (a payment link or the dashboard) that no booking knows: pair it with airwallex_record_paid, or explain it (5730).'),
  ('airwallex_refund_outside', 'finance', 'A refund was made in Airwallex, not from the site', 'normal', 'end_of_day', null, 'refund.accepted for a payment the site did not refund: the refund is recorded on the booking; check why (5730).'),
  ('airwallex_refund_failed', 'finance', 'An Airwallex refund failed', 'high', 'end_of_day', null, 'refund.failed: give the money back another way (5730).'),
  ('airwallex_dispute', 'admin', 'An Airwallex card payment is disputed (chargeback)', 'urgent', 'business_days', 2, 'payment_dispute.requires_response: gather the agreement, photos and messages and answer in Airwallex before the due date (5730).'),
  ('airwallex_dispute_finance', 'finance', 'An Airwallex card payment is disputed: hold the owner''s share', 'high', 'business_days', 1, 'payment_dispute: the disputed amount is withheld from the owner until the dispute is decided (5730).')
on conflict (task_type) do nothing;

-- A refund's state from Airwallex (refund.accepted, refund.settled, refund.failed): the site's own refund settles or fails;
-- one made in Airwallex's dashboard is recorded against its payment with a To do for Finance. Idempotent by the refund's id.
create or replace function public.server_airwallex_refund_event(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_ref text := nullif(p ->> 'refund_id', '');
  v_status text := coalesce(nullif(p ->> 'status', ''), 'succeeded');
  v_amount bigint := nullif(p ->> 'amount_cents', '')::bigint;
  rp payments;
  pay payments;
  rf refunds;
  v_new uuid;
begin
  if v_ref is null then return jsonb_build_object('ignored', 'no refund id'); end if;
  -- a deposit refund the runner issued, reported before the runner recorded it: kept on the runner's own payment
  select * into rp from payments where id::text = coalesce(p ->> 'site_refund_id', '') and kind = 'refund' and purpose = 'deposit' and server_action is not null;
  if rp.id is not null and not exists (select 1 from payment_processor_details pd where pd.payment_id = rp.id) then
    insert into payment_processor_details (payment_id, processor, processor_payment_id, processor_refund_id, raw)
    values (rp.id, 'airwallex', nullif(p ->> 'intent_id', ''), v_ref, jsonb_build_object('source', 'webhook'))
    on conflict (payment_id) do nothing;
  end if;
  select x.* into rp from payments x join payment_processor_details pd on pd.payment_id = x.id where pd.processor_refund_id = v_ref and x.kind = 'refund' limit 1;
  if rp.id is not null then
    select * into rf from refunds where refund_payment_id = rp.id;
    if v_status = 'succeeded' and rp.status <> 'succeeded' then
      update payments set status = 'succeeded', processed_at = coalesce(processed_at, now()) where id = rp.id;
      update refunds set status = 'paid', paid_at = coalesce(paid_at, now()) where id = rf.id and status <> 'paid';
      return jsonb_build_object('refund', v_ref, 'settled', true);
    elsif v_status = 'failed' and rp.status <> 'failed' then
      update payments set status = 'failed' where id = rp.id;
      update refunds set status = 'failed', note = concat_ws(' | ', note, 'Airwallex: ' || coalesce(nullif(p ->> 'failure_reason', ''), 'failed')) where id = rf.id;
      perform app.raise_task(p_type => 'airwallex_refund_failed', p_title => format('Airwallex refund of %s failed: give it back another way', app.fmt_money(rp.amount_cents)),
        p_booking => rp.booking_id, p_related_table => 'refunds', p_related_id => rf.id, p_dedupe => 'airwallex_refund_failed:' || v_ref);
      return jsonb_build_object('refund', v_ref, 'failed', true);
    end if;
    return jsonb_build_object('refund', v_ref, 'unchanged', true);
  end if;
  -- the site's refund still being issued (its finish has not run yet): the finish records it
  if exists (select 1 from refunds r where r.id::text = p ->> 'site_refund_id' and r.status = 'processing') then
    return jsonb_build_object('refund', v_ref, 'waiting_for_finish', true);
  end if;
  pay := app.stripe_payment_of(nullif(p ->> 'intent_id', ''), null);
  if pay.id is null then return jsonb_build_object('refund', v_ref, 'ignored', 'no payment of ours'); end if;
  if v_status = 'failed' then return jsonb_build_object('refund', v_ref, 'ignored', v_status); end if;
  insert into payments (booking_id, renter_id, owner_id, purpose, kind, method, amount_cents, currency, status, parent_payment_id, card_brand, card_last4, processed_at)
  values (pay.booking_id, pay.renter_id, pay.owner_id, pay.purpose, 'refund', pay.method, coalesce(v_amount, pay.amount_cents), pay.currency, 'succeeded', pay.id, pay.card_brand, pay.card_last4, now())
  returning id into v_new;
  insert into payment_processor_details (payment_id, processor, processor_payment_id, processor_refund_id, raw)
  values (v_new, 'airwallex', nullif(p ->> 'intent_id', ''), v_ref, jsonb_build_object('source', 'airwallex_dashboard', 'status', v_status));
  if pay.booking_id is not null then
    perform app.log_booking_event(pay.booking_id, 'adjusted', null, null, null,
      format('%s refunded in Airwallex (not from the site), reference %s', app.fmt_money(coalesce(v_amount, pay.amount_cents)), v_ref), null, 'system', jsonb_build_object('payment_id', v_new));
  end if;
  perform app.raise_task(p_type => 'airwallex_refund_outside', p_title => format('%s was refunded in Airwallex, not from the site: check why and record the reason', app.fmt_money(coalesce(v_amount, pay.amount_cents))),
    p_booking => pay.booking_id, p_owner => pay.owner_id, p_related_table => 'payments', p_related_id => v_new, p_dedupe => 'airwallex_refund_outside:' || v_ref);
  return jsonb_build_object('refund', v_ref, 'recorded', true, 'payment_id', v_new);
end $$;

-- A dispute (chargeback) from Airwallex: recorded once per dispute and kept current; the Admins and Finance get To dos.
create or replace function public.server_airwallex_dispute_event(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_ref text := nullif(p ->> 'dispute_id', '');
  v_status text := case when p ->> 'status' in ('open', 'evidence_submitted', 'won', 'lost') then p ->> 'status' else 'open' end;
  pay payments;
  d disputes;
begin
  if v_ref is null then return jsonb_build_object('ignored', 'no dispute id'); end if;
  select * into d from disputes where processor_dispute_ref = v_ref for update;
  if d.id is null then
    pay := app.stripe_payment_of(nullif(p ->> 'intent_id', ''), null);
    if pay.id is null then return jsonb_build_object('dispute', v_ref, 'ignored', 'no payment of ours'); end if;
    insert into disputes (payment_id, booking_id, processor_dispute_ref, amount_cents, reason, status, evidence_due_at, resolved_at)
    values (pay.id, pay.booking_id, v_ref, greatest(coalesce(nullif(p ->> 'amount_cents', '')::bigint, pay.amount_cents), 1), nullif(p ->> 'reason', ''), v_status,
            nullif(p ->> 'evidence_due_at', '')::timestamptz, case when v_status in ('won', 'lost') then now() end)
    returning * into d;
    perform app.raise_task(p_type => 'airwallex_dispute', p_title => format('Card payment of %s disputed (%s): answer in Airwallex by %s', app.fmt_money(d.amount_cents), coalesce(d.reason, 'no reason given'),
              coalesce(app.fmt_date(d.evidence_due_at), 'the due date')),
      p_booking => d.booking_id, p_related_table => 'disputes', p_related_id => d.id, p_due_at => d.evidence_due_at, p_dedupe => 'airwallex_dispute:' || v_ref);
    perform app.raise_task(p_type => 'airwallex_dispute_finance', p_title => format('Disputed card payment of %s: hold the owner''s share until it is decided', app.fmt_money(d.amount_cents)),
      p_booking => d.booking_id, p_related_table => 'disputes', p_related_id => d.id, p_dedupe => 'airwallex_dispute_finance:' || v_ref);
    if d.booking_id is not null then
      perform app.log_booking_event(d.booking_id, 'adjusted', null, null, null, format('Card payment disputed in Airwallex: %s (%s)', app.fmt_money(d.amount_cents), coalesce(d.reason, 'no reason')), null, 'system',
        jsonb_build_object('dispute_id', d.id));
    end if;
    return jsonb_build_object('dispute', v_ref, 'recorded', true, 'status', v_status);
  end if;
  -- a decided dispute (won or lost) stays decided: a late event never moves it back
  if d.status is distinct from v_status and d.status not in ('won', 'lost') then
    update disputes set status = v_status, resolved_at = case when v_status in ('won', 'lost') then coalesce(resolved_at, now()) end,
           evidence_due_at = coalesce(nullif(p ->> 'evidence_due_at', '')::timestamptz, evidence_due_at)
     where id = d.id;
    if d.booking_id is not null and v_status in ('won', 'lost') then
      perform app.log_booking_event(d.booking_id, 'adjusted', null, null, null, format('Dispute %s: %s', v_status, app.fmt_money(d.amount_cents)), null, 'system', jsonb_build_object('dispute_id', d.id));
    end if;
  end if;
  return jsonb_build_object('dispute', v_ref, 'status', v_status);
end $$;

-- ================================================================ 5. a payment no booking knows (REQ-580)
create or replace function public.server_airwallex_untied(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_intent text := nullif(p ->> 'intent_id', '');
  v_amount bigint := nullif(p ->> 'amount_cents', '')::bigint;
  b bookings;
  v_task uuid;
begin
  if v_intent is null then return jsonb_build_object('ignored', 'no payment id'); end if;
  if (app.stripe_payment_of(v_intent, null)).id is not null then return jsonb_build_object('intent', v_intent, 'already_recorded', true); end if;
  select * into b from bookings where id::text = coalesce(p ->> 'booking_id', '');
  v_task := app.raise_task(p_type => 'airwallex_untied',
    p_title => format('Airwallex payment of %s is on no booking%s: pair it', app.fmt_money(coalesce(v_amount, 0)), coalesce(' (' || nullif(p ->> 'title', '') || ')', '')),
    p_detail => concat_ws(' ', format('Airwallex payment %s%s.', v_intent, coalesce(', ' || nullif(p ->> 'card', ''), '')),
                case when b.id is not null then format('Its link was for booking %s, but it was not recorded: %s.', b.booking_number, coalesce(nullif(p ->> 'why', ''), 'see the connector')) end,
                'Record it on its booking with the connector (airwallex_record_paid) or explain it.'),
    p_booking => b.id, p_dedupe => 'airwallex_untied:' || v_intent);
  return jsonb_build_object('intent', v_intent, 'task', v_task);
end $$;

-- which Airwallex payments the site knows, and on which booking (airwallex_find_payments): {intent: {booking_number, recorded}}
create or replace function public.server_airwallex_known(p_ids text[]) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_object_agg(x.pid, jsonb_build_object('booking_number', x.booking_number, 'recorded', x.recorded, 'status', x.status)), '{}'::jsonb)
    from (select distinct on (d.processor_payment_id) d.processor_payment_id pid, b.booking_number, p.status::text status, p.status in ('succeeded', 'authorized') recorded
            from payment_processor_details d join payments p on p.id = d.payment_id left join bookings b on b.id = p.booking_id
           where d.processor_payment_id = any (coalesce(p_ids, '{}')) and p.kind in ('charge', 'capture')
           order by d.processor_payment_id, p.created_at desc) x
$$;

-- ================================================================ 6. payouts: Airwallex settlements into Payout reconciliation
create or replace function public.server_airwallex_payout_record(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_id uuid;
begin
  if not app.user_runs_finance(p_by) then raise exception 'Finance or an Admin imports payouts' using errcode = '42501'; end if;
  v_id := app.record_processor_payout(p ->> 'ref', (p ->> 'paid_on')::date, (p ->> 'amount_cents')::bigint, coalesce(p -> 'items', '[]'::jsonb), 'airwallex', p_by);
  return (select jsonb_build_object('id', r.id, 'ref', r.processor_payout_ref, 'status', r.status, 'amount_cents', r.amount_cents, 'unmatched_cents', r.unmatched_cents, 'items', r.item_count)
            from payout_reconciliations r where r.id = v_id);
end $$;

-- ================================================================ 6b. the pairing sweep (REQ-580)
-- Every Airwallex payment is paired or flagged: the deposit guard reads Airwallex once the key is set. The first run reads
-- every payment since Nov 1 2026 (the one-off pairing of the charges taken before the site took Airwallex); later runs
-- the three days before the last good run. Every 6 hours; a failed run is tried again after an hour.
create table airwallex_sweeps (
  id         bigint generated always as identity primary key,
  ran_at     timestamptz not null default now(),
  ok         boolean not null,
  since      timestamptz not null,
  until      timestamptz not null,
  checked    integer not null default 0,
  recorded   integer not null default 0,
  flagged    integer not null default 0,
  error      text
);
alter table airwallex_sweeps enable row level security;
revoke all on airwallex_sweeps from public, anon, authenticated;
create policy admin_all on airwallex_sweeps for select to authenticated using (app.is_admin());
create trigger audit_airwallex_sweeps after insert or update or delete on airwallex_sweeps for each row execute function app.audit_row();
comment on table airwallex_sweeps is 'REQ-580 (5730): each run of the Airwallex pairing sweep: the window read, payments checked, recorded on bookings and flagged as To dos.';

create or replace function public.server_airwallex_sweep_due() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object(
    'due', not exists (select 1 from airwallex_sweeps s where s.ok and s.ran_at > now() - interval '6 hours')
           and not exists (select 1 from airwallex_sweeps s where not s.ok and s.ran_at > now() - interval '1 hour'),
    'since', coalesce((select max(s.until) - interval '3 days' from airwallex_sweeps s where s.ok), '2026-11-01 00:00 America/Toronto'::timestamptz))
$$;

create or replace function public.server_airwallex_sweep_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r airwallex_sweeps;
begin
  insert into airwallex_sweeps (ok, since, until, checked, recorded, flagged, error)
  values (coalesce((p ->> 'ok')::boolean, false), (p ->> 'since')::timestamptz, coalesce((p ->> 'until')::timestamptz, now()),
          coalesce((p ->> 'checked')::int, 0), coalesce((p ->> 'recorded')::int, 0), coalesce((p ->> 'flagged')::int, 0), left(nullif(p ->> 'error', ''), 300))
  returning * into r;
  return jsonb_build_object('id', r.id, 'ok', r.ok);
end $$;
revoke all on function public.server_airwallex_sweep_due() from public, anon, authenticated;
revoke all on function public.server_airwallex_sweep_save(jsonb) from public, anon, authenticated;
grant execute on function public.server_airwallex_sweep_due() to service_role;
grant execute on function public.server_airwallex_sweep_save(jsonb) to service_role;
grant select, insert on airwallex_sweeps to service_role;

-- ================================================================ 7. the connector
alter function app.api_call(text, text, jsonb, text) rename to api_call_pre5730;
create function app.api_call(p_hash text, p_tool text, p_args jsonb, p_client text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a jsonb := case when jsonb_typeof(p_args) = 'object' then p_args else '{}'::jsonb end;
  v_write boolean := p_tool in ('airwallex_record_paid', 'airwallex_payment_link', 'airwallex_import_payouts');
  chk jsonb;
  k api_keys;
  v_args jsonb;
  v_confirm boolean;
  pv api_previews;
  v_rec jsonb;
  v_to timestamptz;
  v_from timestamptz;
  v_hours numeric;
  v_amount bigint;
  v_result jsonb;
  v_will text;
  v_run text;
  v_params jsonb;
  v_target text := left(coalesce(nullif(a ->> 'booking', ''), p_tool), 200);
begin
  if p_tool not in ('airwallex_account', 'airwallex_find_payments', 'airwallex_record_paid', 'airwallex_payment_link', 'airwallex_import_payouts') then
    return app.api_call_pre5730(p_hash, p_tool, p_args, p_client);
  end if;
  chk := app.api_key_check(p_hash, case when v_write then 'admin:write' else 'admin:read' end, p_tool, a, p_client);
  if not (chk ->> 'ok')::boolean then return chk; end if;
  k := jsonb_populate_record(null::api_keys, chk -> 'key');
  perform app.door_begin(k.user_id, 'aal2');
  v_confirm := coalesce((a ->> 'confirm')::boolean, false);
  v_args := a - 'confirm' - 'preview_id';
  begin
    if p_tool = 'airwallex_account' then
      v_result := jsonb_build_object('run', 'airwallex_account');
    elsif p_tool = 'airwallex_find_payments' then
      v_to := coalesce(nullif(a ->> 'to', '')::timestamptz, now());
      if v_to > now() then v_to := now(); end if;
      v_hours := coalesce(nullif(a ->> 'hours', '')::numeric, 24);
      if v_hours <= 0 or v_hours > 2160 then raise exception 'hours: from 1 to 2160 (90 days)' using errcode = '22023'; end if;
      v_from := coalesce(nullif(a ->> 'from', '')::timestamptz, v_to - make_interval(secs => v_hours * 3600));
      if v_from >= v_to then raise exception 'from must be before to' using errcode = '22023'; end if;
      if v_to - v_from > interval '90 days' then raise exception 'The window is 90 days at most' using errcode = '22023'; end if;
      v_amount := nullif(a ->> 'amount_cents', '')::bigint;
      if v_amount is not null and v_amount <= 0 then raise exception 'amount_cents: a positive amount in cents' using errcode = '22023'; end if;
      v_result := jsonb_build_object('run', 'airwallex_find', 'from', v_from, 'to', v_to, 'amount_cents', v_amount);
    else
      if p_tool = 'airwallex_record_paid' then
        v_rec := app.stripe_booking_recorded(v_args ->> 'booking');
        v_target := v_rec ->> 'booking_number';
        if coalesce(v_args ->> 'payment_intent', '') !~ '^int_[A-Za-z0-9_]{6,60}$' then
          raise exception 'payment_intent: the Airwallex payment id (int_...) that airwallex_find_payments lists' using errcode = '22023';
        end if;
        if (app.stripe_payment_of(v_args ->> 'payment_intent', null)).id is not null then
          raise exception 'Airwallex payment % is already recorded', v_args ->> 'payment_intent' using errcode = '23514';
        end if;
        v_run := 'airwallex_record';
        v_params := jsonb_build_object('id', v_rec ->> 'booking_id', 'booking_number', v_target, 'payment_intent', v_args ->> 'payment_intent');
        v_will := format('Record the Airwallex payment %s on booking %s, exactly as the webhook would. Nothing is charged, captured or refunded: it is recorded only if Airwallex shows it succeeded and, taken outside the site, its amount is exactly what is open on the booking.',
                         v_args ->> 'payment_intent', v_target);
      elsif p_tool = 'airwallex_payment_link' then
        v_rec := app.stripe_booking_recorded(v_args ->> 'booking');
        v_target := v_rec ->> 'booking_number';
        v_amount := nullif(v_args ->> 'amount_cents', '')::bigint;
        if v_amount is null or v_amount <= 0 or v_amount > 5000000 then raise exception 'amount_cents: a positive amount in cents (up to 50,000 dollars)' using errcode = '22023'; end if;
        if coalesce(v_rec ->> 'status', '') in ('cancelled', 'declined') then raise exception 'Booking % is %: no payment link', v_target, v_rec ->> 'status' using errcode = '23514'; end if;
        v_run := 'airwallex_link';
        v_params := jsonb_build_object('id', v_rec ->> 'booking_id', 'booking_number', v_target, 'amount_cents', v_amount, 'note', left(coalesce(v_args ->> 'note', ''), 120));
        v_will := format('Make an Airwallex payment link of %s for booking %s (one use, expires in 7 days). Nothing is sent to the renter: you send the link. When it is paid, the payment is recorded on the booking by itself.',
                         app.fmt_money(v_amount), v_target);
      else
        v_to := coalesce(nullif(a ->> 'to', '')::date, (now() at time zone 'America/Toronto')::date);
        v_from := coalesce(nullif(a ->> 'from', '')::date, v_to::date - 30);
        if v_from > v_to or v_to::date - v_from::date > 92 then raise exception 'from and to: a window of 92 days at most' using errcode = '22023'; end if;
        v_target := 'payouts';
        v_run := 'airwallex_payouts';
        v_params := jsonb_build_object('from', v_from::date, 'to', v_to::date);
        v_will := format('Import the Airwallex settlements paid from %s to %s into Payout reconciliation and match them to the payments they hold. Nothing moves money.', v_from::date, v_to::date);
      end if;
      if not v_confirm then
        insert into api_previews (key_id, user_id, tool, args, before, after) values (k.id, k.user_id, p_tool, v_args, v_rec -> 'payments', null) returning * into pv;
        v_result := jsonb_build_object('preview', true, 'preview_id', pv.id, 'tool', p_tool, 'expires_at', pv.created_at + interval '10 minutes', 'run', v_run || '_preview',
          'params', v_params, 'will_do', v_will,
          'next', 'Nothing was changed. To do it, call this tool again with exactly the same arguments plus "confirm": true and "preview_id": "' || pv.id || '".');
      else
        select * into pv from api_previews where id = nullif(a ->> 'preview_id', '')::uuid for update;
        if pv.id is null or pv.key_id <> k.id or pv.tool <> p_tool then raise exception 'Preview first: call without confirm, then confirm with its preview_id' using errcode = '22023'; end if;
        if pv.used_at is not null then raise exception 'This preview was already used: preview again' using errcode = '22023'; end if;
        if pv.created_at < now() - interval '10 minutes' then raise exception 'This preview is more than 10 minutes old: preview again' using errcode = '22023'; end if;
        if pv.args is distinct from v_args then raise exception 'The arguments differ from the preview: preview again with these' using errcode = '22023'; end if;
        update api_previews set used_at = now() where id = pv.id;
        v_result := jsonb_build_object('run', v_run, 'actor', k.user_id, 'params', v_params);
      end if;
    end if;
  exception when others then
    insert into api_calls (key_id, user_id, tool, target, args, ok, error, client) values (k.id, k.user_id, p_tool, v_target, v_args, false, left(sqlerrm, 500), left(p_client, 64));
    return jsonb_build_object('ok', false, 'status', case sqlstate when 'P0002' then 404 when '42501' then 403 else 400 end, 'error', regexp_replace(sqlerrm, '^.*?ERROR:\s*', ''));
  end;
  insert into api_calls (key_id, user_id, tool, target, args, ok, client)
  values (k.id, k.user_id, case when v_write and not v_confirm then p_tool || ':preview' else p_tool end, v_target, v_args, true, left(p_client, 64));
  return jsonb_build_object('ok', true, 'result', v_result);
end $$;
select pg_temp.copy_grants('app.api_call(text, text, jsonb, text)'::regprocedure, 'app.api_call_pre5730(text, text, jsonb, text)'::regprocedure);

-- ================================================================ 8. privileges: the server only
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where (n.nspname = 'public' and p.proname in ('server_airwallex_refund_event', 'server_airwallex_dispute_event', 'server_airwallex_untied', 'server_airwallex_known', 'server_airwallex_payout_record'))
               or (n.nspname = 'app' and p.proname in ('api_call_pre5730')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
