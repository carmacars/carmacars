-- 5350 (R50 hotfix 2; REQ-127, REQ-038, REQ-037). The owner: "Need to implement e-transfer requests when someone wants
-- to pay via e-transfer" (Nov 27), "e-Transfers paid are recorded on their bookings from Quo and bank emails" (Nov 25) and
-- the dispute pack for CC-10468 "with renter ID, selfie and partner ID; deadline Dec 7" (Nov 25).
--
-- A. REQ-127, the e-Transfer request. A renter who pays by e-Transfer (card payments paused, or "Pay by e-Transfer
--    instead" on Sign and pay) gets the email renter_etransfer_request: the exact amount (the rental and fees, the deposit
--    by e-Transfer), the company e-Transfer email and the booking number as the message. etransfer_requests keeps one
--    open request a booking; the same amounts are never emailed twice, new amounts replace the request and email again.
--    The booking waits for it: an unpaid hold runs at least 24 hours from the request (app.unpaid_hold_until).
-- B. REQ-038 and REQ-127, the match. The bank's e-Transfer email (from the mailbox, /api/inbound/etransfer) and an Interac
--    text to the Quo line (the Quo webhook) are each one etransfer_receipts row (once: source and reference are unique).
--    The booking is found by itself: its number in the e-Transfer message, else the one open request of that amount whose
--    renter has the sender's name. A match becomes the Check e-Transfer item of 3610 (or joins the renter's open one), so
--    Finance confirms it in one tap as before; nothing is recorded without that tap (an email or a text can be forged).
--    No match: the Finance To do "Match e-Transfer" and the notice staff_etransfer_unmatched, until Finance matches it to a
--    booking or marks it not a booking payment with the reason. Sent back by Finance: the receipt is open to match again.
--    So no paid e-Transfer stays unrecorded without a To do on it.
-- C. REQ-037, the dispute pack. An Admin or Finance sets the deadline and prepares the pack (dispute_packs.due_at, for a
--    dispute Stripe cannot send while the account is closed), adds another person's ID (the renter's partner, a second
--    driver: a JPEG or PNG, kept on legal hold and printed beside the renter's licence and selfie), sees the checklist,
--    and the owner submits it in the Stripe Dashboard and presses Mark submitted. The Admin To do "Submit the dispute
--    pack" is due at the deadline; the alerts 5, 2 and 1 days before (3192) now also use due_at.
-- D. The connector: etransfer_receipts, etransfer_receipt_match, dispute_pack, dispute_pack_prepare and
--    dispute_pack_mark_submitted (each write previewed, then confirmed). No money goes out anywhere here.
-- Security definer functions run with search_path public, app, pg_temp; the server role alone executes them.
-- No applied migration is edited: app.etransfer_decide, app.renter_etransfer_state, public.server_dispute_evidence,
-- app.door and app.api_call are wrapped (_pre5350); app.unpaid_hold_until and app.etransfer_reports_view are patched in
-- place; app.dispute_deadline_alerts is replaced. SCHEMA_MARKER 5350.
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

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then
    raise exception '5350: the text to change was not found in %: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. the tables
create table if not exists etransfer_requests (
  id                uuid primary key default gen_random_uuid(),
  booking_id        uuid not null references bookings (id),
  rental_cents      bigint not null default 0 check (rental_cents >= 0),
  deposit_cents     bigint not null default 0 check (deposit_cents >= 0),
  total_cents       bigint not null check (total_cents > 0),
  e_transfer_email  text not null,
  message           text not null,
  source            text not null check (source in ('renter_chose', 'card_off', 'staff')),
  status            text not null default 'open' check (status in ('open', 'paid', 'replaced')),
  sent_at           timestamptz not null default now(),
  closed_at         timestamptz,
  created_by        uuid references users (id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (total_cents = rental_cents + deposit_cents),
  check ((status = 'open') = (closed_at is null))
);
create unique index if not exists etransfer_requests_one_open on etransfer_requests (booking_id) where status = 'open';
create index if not exists etransfer_requests_booking_idx on etransfer_requests (booking_id, sent_at desc);
comment on table etransfer_requests is 'e-Transfer requests (5350, REQ-127): what a renter paying by e-Transfer was emailed (the exact amounts, the company e-Transfer email, the booking number as the message). One open a booking; it holds the booking at least 24 hours.';

create sequence if not exists etransfer_receipt_seq start 1001;
create table if not exists etransfer_receipts (
  id              uuid primary key default gen_random_uuid(),
  receipt_number  text not null unique default ('ER-' || nextval('etransfer_receipt_seq')::text),
  source          text not null check (source in ('bank_email', 'quo_sms')),
  ref             text not null check (length(ref) between 1 and 200),
  sender_name     text check (sender_name is null or length(sender_name) between 1 and 120),
  amount_cents    bigint not null check (amount_cents between 1 and 10000000),
  memo            text check (memo is null or length(memo) <= 400),
  bank_reference  text check (bank_reference is null or length(bank_reference) <= 120),
  sent_at         timestamptz,
  verified        boolean not null default false,
  status          text not null default 'unmatched' check (status in ('matched', 'unmatched', 'recorded', 'ignored')),
  booking_id      uuid references bookings (id),
  report_id       uuid references etransfer_reports (id),
  match_how       text check (match_how is null or length(match_how) <= 300),
  ignore_reason   text check (ignore_reason is null or length(ignore_reason) between 5 and 500),
  decided_by      uuid references users (id),
  todo_task_ids   uuid[] not null default '{}',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (source, ref),
  check (status <> 'ignored' or ignore_reason is not null),
  check (status not in ('matched', 'recorded') or (booking_id is not null and report_id is not null))
);
create index if not exists etransfer_receipts_booking_idx on etransfer_receipts (booking_id);
create index if not exists etransfer_receipts_report_idx on etransfer_receipts (report_id);
create index if not exists etransfer_receipts_open_idx on etransfer_receipts (created_at) where status = 'unmatched';
comment on table etransfer_receipts is 'e-Transfers received (5350, REQ-038): each bank e-Transfer email or Interac text to the Quo line, once. Matched to its booking by itself (the booking number in the message, or the one open request of that amount from that renter) into a Check e-Transfer item, or left for Finance to match. Only the parsed fields are kept, never the message.';

alter table etransfer_reports alter column reported_by drop not null;
alter table etransfer_reports alter column proof_document_id drop not null;
alter table etransfer_reports add column if not exists receipt_id uuid references etransfer_receipts (id);
create index if not exists etransfer_reports_receipt_idx on etransfer_reports (receipt_id);
alter table etransfer_reports add constraint etransfer_reports_who check (reported_by is not null or receipt_id is not null);
alter table etransfer_reports add constraint etransfer_reports_proof check (proof_document_id is not null or receipt_id is not null);
comment on column etransfer_reports.receipt_id is 'The bank email or Interac text that shows this e-Transfer arrived (5350); with no person reporting it, the report was made by the match itself.';

alter table dispute_packs add column if not exists due_at timestamptz;
comment on column dispute_packs.due_at is 'The evidence deadline set by an Admin or Finance (5350, REQ-037), for a dispute Stripe cannot send here; a Stripe dispute''s own evidence_due_at comes first.';

create trigger etransfer_requests_updated before update on etransfer_requests for each row execute function app.set_updated_at();
create trigger audit_etransfer_requests after insert or update or delete on etransfer_requests for each row execute function app.audit_row();
create trigger etransfer_receipts_updated before update on etransfer_receipts for each row execute function app.set_updated_at();
create trigger audit_etransfer_receipts after insert or update or delete on etransfer_receipts for each row execute function app.audit_row();
alter table etransfer_requests enable row level security;
alter table etransfer_receipts enable row level security;
create policy admin_all on etransfer_requests for select to authenticated using (app.is_admin());
create policy finance_read on etransfer_requests for select to authenticated using (app.va_has('finance'));
create policy admin_all on etransfer_receipts for select to authenticated using (app.is_admin());
create policy finance_read on etransfer_receipts for select to authenticated using (app.va_has('finance'));
revoke all on etransfer_requests, etransfer_receipts from public, anon, authenticated;
grant select on etransfer_requests, etransfer_receipts to authenticated;
grant all on etransfer_requests, etransfer_receipts to service_role;
revoke all on sequence etransfer_receipt_seq from public, anon, authenticated;
grant usage, select on sequence etransfer_receipt_seq to service_role;

insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, procedure_no, completion_rule, description) values
  ('etransfer_match', 'finance', 'Match e-Transfer', 'high', 'opening_minutes', 120, 2, null,
   'An e-Transfer arrived (the bank email or an Interac text to the Quo line, 5350) and no booking could be found by itself: no booking number in its message and no single open request of that amount from that sender. Match it to its booking (it becomes a Check e-Transfer to confirm), or mark it not a booking payment with the reason.'),
  ('dispute_pack_submit', 'admin', 'Submit the dispute pack', 'high', 'none', null, null, null,
   'A dispute evidence pack was prepared with its deadline (5350). Check the pack on the booking (Agreement card: the renter''s licence and selfie, other IDs, the agreement, the messages, the charges), submit it in the Stripe Dashboard before the deadline, then press Mark submitted.')
on conflict (task_type) do nothing;

-- ================================================================ 2. A: what is owed by e-Transfer, and the request
create or replace function app.etransfer_owed(p_booking uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  d deposits;
  v_card jsonb := app.card_payments_state();
  v_dep_method text;
  v_dep bigint := 0;
  v_rent bigint := 0;
begin
  select * into b from bookings where id = p_booking;
  if b.id is null then return null; end if;
  select * into d from deposits where booking_id = b.id;
  v_dep_method := case when b.deposit_pay_method = 'card' and not coalesce((v_card ->> 'on')::boolean, true) then 'e_transfer' else b.deposit_pay_method end;
  if coalesce(b.deposit_cents, 0) > 0 and b.booking_type <> 'owner' and v_dep_method = 'e_transfer' then
    v_dep := case when d.id is null or d.status in ('pending', 'failed') then app.deposit_for_method(b, 'e_transfer')
                  when d.method = 'offline' and d.status = 'captured' then greatest(app.deposit_for_method(b, 'e_transfer') - d.amount_cents, 0)
                  else 0 end;
  end if;
  if coalesce(b.rental_pay_method, 'card') in ('card', 'e_transfer') and (b.status = 'pending_payment' or coalesce(app.booking_link_due(b), false)) then
    v_rent := greatest(app.booking_part_open(b.id, 'rental') + app.booking_part_open(b.id, 'fees'), 0);
  end if;
  return jsonb_build_object('rental_cents', v_rent, 'deposit_cents', coalesce(v_dep, 0), 'total_cents', v_rent + coalesce(v_dep, 0),
    'e_transfer_email', v_card ->> 'e_transfer_email', 'card_on', coalesce((v_card ->> 'on')::boolean, true));
end $$;

-- p_source: renter_chose (card payments on, the renter chose e-Transfer), card_off, staff
create or replace function app.etransfer_request_send(p_booking uuid, p_by uuid, p_source text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  o jsonb;
  q etransfer_requests;
  n etransfer_requests;
  v_rent bigint;
  v_dep bigint;
  v_email text;
begin
  if p_source not in ('renter_chose', 'card_off', 'staff') then raise exception 'Unknown request source' using errcode = '22023'; end if;
  select * into b from bookings where id = p_booking for update;
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  if b.status not in ('pending_payment', 'confirmed', 'on_rent') then
    raise exception 'Booking % is %: nothing waits for an e-Transfer', b.booking_number, replace(b.status::text, '_', ' ') using errcode = '23514';
  end if;
  if exists (select 1 from etransfer_reports r where r.booking_id = b.id and r.status = 'open') then
    return jsonb_build_object('ok', true, 'sent', false, 'why', 'An e-Transfer is already with Finance on this booking');
  end if;
  o := app.etransfer_owed(b.id);
  v_rent := (o ->> 'rental_cents')::bigint;
  v_dep := (o ->> 'deposit_cents')::bigint;
  v_email := nullif(btrim(coalesce(o ->> 'e_transfer_email', '')), '');
  if v_rent + v_dep <= 0 then raise exception 'Nothing is owed by e-Transfer on booking %', b.booking_number using errcode = '23514'; end if;
  if v_email is null then raise exception 'The company e-Transfer email is not set: an Admin sets it in Admin > Settings > Program' using errcode = '23514'; end if;
  select * into q from etransfer_requests where booking_id = b.id and status = 'open' for update;
  if q.id is not null and q.rental_cents = v_rent and q.deposit_cents = v_dep and q.e_transfer_email = v_email then
    return jsonb_build_object('ok', true, 'sent', false, 'why', 'Already sent with these amounts', 'id', q.id, 'total_cents', q.total_cents, 'sent_at', q.sent_at);
  end if;
  if q.id is not null then update etransfer_requests set status = 'replaced', closed_at = now() where id = q.id; end if;
  insert into etransfer_requests (booking_id, rental_cents, deposit_cents, total_cents, e_transfer_email, message, source, created_by)
  values (b.id, v_rent, v_dep, v_rent + v_dep, v_email, b.booking_number, p_source, p_by) returning * into n;
  perform app.ntf_emit('renter_etransfer_request', 'booking', b.id, n.id::text,
    jsonb_build_object('booking_id', b.id, 'etransfer_amount', app.fmt_money(n.total_cents), 'etransfer_rental', app.fmt_money(n.rental_cents),
      'etransfer_deposit', app.fmt_money(n.deposit_cents), 'has_rental', n.rental_cents > 0, 'has_deposit', n.deposit_cents > 0,
      'e_transfer_email', v_email, 'etransfer_message', b.booking_number));
  perform app.log_booking_event(b.id, 'adjusted', b.status::text, b.status::text, b.current_offer_version,
    format('e-Transfer request emailed to the renter: %s to %s with %s as the message%s', app.fmt_money(n.total_cents), v_email, b.booking_number,
           case when q.id is not null then ' (the amounts changed: it replaces the earlier request)' else '' end),
    p_by, case when p_by is null then 'system' when app.user_is_staff(p_by) or app.user_is_admin(p_by) then 'staff' else 'renter' end,
    jsonb_build_object('etransfer_request_id', n.id, 'total_cents', n.total_cents, 'source', p_source));
  return jsonb_build_object('ok', true, 'sent', true, 'id', n.id, 'total_cents', n.total_cents, 'rental_cents', n.rental_cents, 'deposit_cents', n.deposit_cents,
    'sent_at', n.sent_at, 'replaced', q.id is not null);
end $$;

-- the renter: Sign and pay asks for it (card payments paused) or the renter pressed Pay by e-Transfer instead
create or replace function public.server_renter_etransfer_request(p_booking uuid, p_user uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_b uuid;
begin
  select x.id into v_b from bookings x join renters r on r.id = x.renter_id where x.id = p_booking and r.user_id = p_user;
  if v_b is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  perform app.card_off_prepare(v_b);
  return app.etransfer_request_send(v_b, p_user, case when app.card_payments_on() then 'renter_chose' else 'card_off' end);
end $$;

-- the renter's e-Transfer box also shows the open request
alter function app.renter_etransfer_state(uuid, uuid) rename to renter_etransfer_state_pre5350;
create function app.renter_etransfer_state(p_booking uuid, p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.renter_etransfer_state_pre5350(p_booking, p_user);
begin
  if v is null then return v; end if;
  return v || jsonb_build_object('request', (select jsonb_build_object('total_cents', q.total_cents, 'rental_cents', q.rental_cents, 'deposit_cents', q.deposit_cents, 'sent_at', q.sent_at)
                                               from etransfer_requests q where q.booking_id = p_booking and q.status = 'open'));
end $$;
select pg_temp.copy_grants('app.renter_etransfer_state(uuid, uuid)'::regprocedure, 'app.renter_etransfer_state_pre5350(uuid, uuid)'::regprocedure);

-- the booking waits for it: an unpaid hold runs at least 24 hours from the request
select pg_temp.patch_fn('app.unpaid_hold_until(bookings)'::regprocedure,
  $o$    then greatest($o$,
  $n$    then greatest((select q.sent_at + interval '24 hours' from etransfer_requests q where q.booking_id = b.id and q.status = 'open'),$n$);

-- ================================================================ 3. B: the match
-- the sender's full name is the renter's: at least two words of the sender, each of two letters or more, all in the
-- renter's name ("NORA FIELDSTONE" and "Nora L Fieldstone"; not "Nora F" or a shared first name alone)
create or replace function app.etransfer_names_match(a text, b text) returns boolean
language sql immutable set search_path = public, app, pg_temp as $$
  select coalesce(a, '') <> '' and coalesce(b, '') <> ''
     and (select count(*) >= 2 and bool_and(w = any (regexp_split_to_array(lower(b), '[^[:alpha:]]+')))
            from regexp_split_to_table(lower(a), '[^[:alpha:]]+') w where length(w) >= 2)
$$;

create or replace function app.etransfer_source_words(p_source text) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select case p_source when 'bank_email' then 'The bank email' when 'quo_sms' then 'An Interac text to the Quo line (unverified: any phone can send it)' else 'A bank notice' end
$$;

-- no booking found: Finance's To do and the notice
create or replace function app.etransfer_receipt_unmatched(p_receipt uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r etransfer_receipts;
  v_fin uuid;
  v_adm uuid;
  v_title text;
  v_detail text;
begin
  select * into r from etransfer_receipts where id = p_receipt for update;
  -- the receipt number in the title: two e-Transfers of the same amount and sender are two To dos (0325 merges same titles)
  v_title := format('Match e-Transfer: %s from %s (%s)', app.fmt_money(r.amount_cents), coalesce(r.sender_name, 'an unknown sender'), r.receipt_number);
  v_detail := format('%s (%s): %s from %s, message "%s"%s. %s. Match it to its booking, or mark it not a booking payment with the reason.',
    app.etransfer_source_words(r.source), r.receipt_number, app.fmt_money(r.amount_cents), coalesce(r.sender_name, 'an unknown sender'), coalesce(r.memo, 'none'),
    coalesce(', reference ' || r.bank_reference, ''), p_reason);
  v_fin := app.raise_task(p_type => 'etransfer_match', p_title => v_title, p_detail => v_detail, p_related_table => 'etransfer_receipts', p_related_id => r.id,
    p_dedupe => 'etransfer_match:' || r.id || ':' || cardinality(r.todo_task_ids) || ':finance', p_queue => 'finance');
  if app.va_function_staffed('finance') then
    v_adm := app.raise_task(p_type => 'etransfer_match', p_title => v_title, p_detail => v_detail, p_related_table => 'etransfer_receipts', p_related_id => r.id,
      p_dedupe => 'etransfer_match:' || r.id || ':' || cardinality(r.todo_task_ids) || ':admin', p_queue => 'admin');
  end if;
  update etransfer_receipts set status = 'unmatched', booking_id = null, report_id = null, match_how = left(p_reason, 300),
         todo_task_ids = todo_task_ids || array_remove(array[v_fin, v_adm], null) where id = r.id returning * into r;
  perform app.ntf_emit('staff_etransfer_unmatched', 'etransfer_receipt', r.id, r.id::text || ':' || cardinality(r.todo_task_ids),
    jsonb_build_object('etransfer_amount', app.fmt_money(r.amount_cents), 'etransfer_sender', coalesce(r.sender_name, 'Not given'), 'etransfer_memo', coalesce(r.memo, 'None'),
      'etransfer_receipt', r.receipt_number, 'etransfer_source', app.etransfer_source_words(r.source), 'unmatched_reason', p_reason));
  return jsonb_build_object('ok', true, 'id', r.id, 'receipt_number', r.receipt_number, 'status', r.status, 'why', p_reason);
end $$;

-- a booking found: the Check e-Transfer of 3610 (a new one, or the renter's open one gets the bank notice)
-- p_covers: what it pays, when Finance says so (empty: worked out from what is owed)
create or replace function app.etransfer_receipt_attach(p_receipt uuid, p_booking uuid, p_by uuid, p_how text, p_covers text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r etransfer_receipts;
  b bookings;
  o etransfer_reports;
  x etransfer_reports;
  t tips;
  ow jsonb;
  v_rent bigint;
  v_dep bigint;
  v_covers text := nullif(btrim(coalesce(p_covers, '')), '');
  v_due bigint;
  v_tip bigint := 0;
  v_who text;
  v_fin uuid;
  v_adm uuid;
begin
  select * into r from etransfer_receipts where id = p_receipt for update;
  select * into b from bookings where id = p_booking for update;
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  v_who := app.etransfer_source_words(r.source) || case when r.verified then ' (sender checked)' else '' end;
  if b.status not in ('pending_payment', 'confirmed', 'on_rent') then
    if p_by is not null then raise exception 'Booking % is %: an e-Transfer is matched to a booking waiting for payment, confirmed or on rent', b.booking_number, replace(b.status::text, '_', ' ') using errcode = '23514'; end if;
    return app.etransfer_receipt_unmatched(r.id, format('Its message names booking %s, which is %s', b.booking_number, replace(b.status::text, '_', ' ')));
  end if;
  select * into o from etransfer_reports where booking_id = b.id and status = 'open' for update;
  if o.id is not null then
    update etransfer_reports set receipt_id = coalesce(receipt_id, r.id),
           note = left(concat_ws('. ', note, format('%s shows %s from %s arrived (%s)', v_who, app.fmt_money(r.amount_cents), coalesce(r.sender_name, 'the sender'), r.receipt_number)), 500)
     where id = o.id;
    update etransfer_receipts set status = 'matched', booking_id = b.id, report_id = o.id, match_how = left(p_how, 300), decided_by = coalesce(p_by, decided_by) where id = r.id;
    perform app.log_booking_event(b.id, 'adjusted', b.status::text, b.status::text, b.current_offer_version,
      format('%s shows an e-Transfer of %s from %s (%s), matched to the report waiting for Finance (%s): %s', v_who, app.fmt_money(r.amount_cents),
             coalesce(r.sender_name, 'the sender'), r.receipt_number, o.report_number, p_how),
      p_by, case when p_by is null then 'system' else 'staff' end, jsonb_build_object('etransfer_receipt_id', r.id, 'etransfer_report_id', o.id));
    return jsonb_build_object('ok', true, 'id', r.id, 'receipt_number', r.receipt_number, 'status', 'matched', 'booking_number', b.booking_number, 'report_number', o.report_number, 'joined', true);
  end if;
  perform app.card_off_prepare(b.id);
  select * into b from bookings where id = b.id;
  ow := app.etransfer_owed(b.id);
  v_rent := (ow ->> 'rental_cents')::bigint;
  v_dep := (ow ->> 'deposit_cents')::bigint;
  if v_covers is not null and v_covers not in ('rental', 'deposit', 'both') then raise exception 'covers: rental, deposit or both' using errcode = '22023'; end if;
  v_covers := coalesce(v_covers, case
    when v_rent > 0 and v_dep > 0 and r.amount_cents >= v_rent + v_dep then 'both'
    when v_rent > 0 and v_dep > 0 and r.amount_cents = v_dep then 'deposit'
    when v_rent > 0 then 'rental'
    when v_dep > 0 then 'deposit' end);
  if v_covers is null then
    if p_by is not null then raise exception 'Nothing is owed by e-Transfer on booking %: mark it not a booking payment, or record it on the booking', b.booking_number using errcode = '23514'; end if;
    return app.etransfer_receipt_unmatched(r.id, format('%s points to booking %s, but nothing is owed on it by e-Transfer', p_how, b.booking_number));
  end if;
  -- the tip the renter pledged goes with it (5255): what was sent beyond what it covers, up to the pledge
  t := app.tip_pledged(b.id);
  v_due := case v_covers when 'rental' then v_rent when 'deposit' then v_dep else v_rent + v_dep end;
  if t.id is not null and t.method = 'e_transfer' and r.amount_cents > v_due then v_tip := least(t.amount_cents, r.amount_cents - v_due); end if;
  begin
    insert into etransfer_reports (booking_id, amount_cents, covers, sender_name, note, proof_document_id, reported_by, receipt_id, tip_cents)
    values (b.id, r.amount_cents, v_covers, r.sender_name,
            left(format('%s (%s): %s%s. Matched: %s', v_who, r.receipt_number, coalesce('message "' || r.memo || '"', 'no message'), coalesce(', reference ' || r.bank_reference, ''), p_how), 500),
            null, null, r.id, v_tip) returning * into x;
  exception when unique_violation then
    raise exception 'An e-Transfer report is already waiting for Finance on booking %', b.booking_number using errcode = '23505';
  end;
  v_fin := app.raise_task(p_type => 'etransfer_check',
    p_title => format('Check e-Transfer: %s on %s', app.fmt_money(r.amount_cents), b.booking_number),
    p_detail => format('%s shows %s from %s for %s (%s, %s). Check the bank, then Confirm received or Not received on the booking''s Money tab.',
                       v_who, app.fmt_money(r.amount_cents), coalesce(r.sender_name, 'the sender'), app.etransfer_covers_words(v_covers), x.report_number, p_how),
    p_booking => b.id, p_related_table => 'etransfer_reports', p_related_id => x.id, p_dedupe => 'etransfer_check:' || x.id || ':finance', p_queue => 'finance', p_created_by => p_by);
  if app.va_function_staffed('finance') then
    v_adm := app.raise_task(p_type => 'etransfer_check',
      p_title => format('Check e-Transfer: %s on %s', app.fmt_money(r.amount_cents), b.booking_number),
      p_detail => format('%s shows %s from %s for %s (%s). Confirm received records it; Not received sends it back to be matched again.',
                         v_who, app.fmt_money(r.amount_cents), coalesce(r.sender_name, 'the sender'), app.etransfer_covers_words(v_covers), x.report_number),
      p_booking => b.id, p_related_table => 'etransfer_reports', p_related_id => x.id, p_dedupe => 'etransfer_check:' || x.id || ':admin', p_queue => 'admin', p_created_by => p_by);
  end if;
  update etransfer_reports set todo_task_ids = array_remove(array[v_fin, v_adm], null) where id = x.id returning * into x;
  update etransfer_receipts set status = 'matched', booking_id = b.id, report_id = x.id, match_how = left(p_how, 300), decided_by = coalesce(p_by, decided_by) where id = r.id;
  perform app.ntf_emit('staff_etransfer_reported', 'booking', b.id, x.id::text,
    jsonb_build_object('booking_id', b.id, 'report_id', x.id, 'etransfer_amount', app.fmt_money(r.amount_cents), 'etransfer_covers', app.etransfer_covers_words(v_covers),
                       'etransfer_sender', coalesce(r.sender_name, 'Not given'), 'etransfer_number', x.report_number, 'reporter_name', app.etransfer_source_words(r.source)));
  perform app.log_booking_event(b.id, 'adjusted', b.status::text, b.status::text, b.current_offer_version,
    format('%s shows an e-Transfer of %s from %s for %s (%s, %s): waiting for Finance. Nothing is recorded yet. Matched: %s', v_who, app.fmt_money(r.amount_cents),
           coalesce(r.sender_name, 'the sender'), app.etransfer_covers_words(v_covers), x.report_number, r.receipt_number, p_how),
    p_by, case when p_by is null then 'system' else 'staff' end, jsonb_build_object('etransfer_report_id', x.id, 'etransfer_receipt_id', r.id, 'amount_cents', r.amount_cents, 'covers', v_covers));
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'etransfer_receipt_match', 'etransfer_receipts', r.id::text, jsonb_build_object('booking_id', b.id, 'report_id', x.id, 'report_number', x.report_number,
          'amount_cents', r.amount_cents, 'covers', v_covers, 'how', p_how));
  return jsonb_build_object('ok', true, 'id', r.id, 'receipt_number', r.receipt_number, 'status', 'matched', 'booking_number', b.booking_number,
    'report_number', x.report_number, 'covers', v_covers, 'tip_cents', v_tip, 'joined', false);
end $$;

-- One e-Transfer received, from the inbound email route or the Quo webhook (only the parsed fields).
-- p: source (bank_email | quo_sms), ref (the message id), sender_name, amount_cents, memo, bank_reference, sent_at, verified
create or replace function app.etransfer_receive(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r etransfer_receipts;
  v_source text := btrim(coalesce(p ->> 'source', ''));
  v_ref text := left(btrim(coalesce(p ->> 'ref', '')), 200);
  v_amount bigint := nullif(p ->> 'amount_cents', '')::bigint;
  v_num text;
  v_b uuid;
  v_n integer;
  v_how text;
begin
  if v_source not in ('bank_email', 'quo_sms') then raise exception 'source: bank_email or quo_sms' using errcode = '22023'; end if;
  if v_ref = '' then raise exception 'ref: the message id' using errcode = '22023'; end if;
  if v_amount is null or v_amount < 1 or v_amount > 10000000 then raise exception 'amount_cents: the amount received' using errcode = '22023'; end if;
  insert into etransfer_receipts (source, ref, sender_name, amount_cents, memo, bank_reference, sent_at, verified)
  values (v_source, v_ref, left(nullif(btrim(coalesce(p ->> 'sender_name', '')), ''), 120), v_amount, left(nullif(btrim(coalesce(p ->> 'memo', '')), ''), 400),
          left(nullif(btrim(coalesce(p ->> 'bank_reference', '')), ''), 120), nullif(p ->> 'sent_at', '')::timestamptz, coalesce((p ->> 'verified')::boolean, false))
  on conflict (source, ref) do nothing returning * into r;
  if r.id is null then return jsonb_build_object('ok', true, 'duplicate', true); end if;
  -- 1. the booking number in the e-Transfer message (what the request asks the renter to write)
  v_num := substring(upper(coalesce(r.memo, '')) from 'CC[^0-9A-Z]{0,2}([0-9]{4,7})');
  if v_num is not null then
    select id into v_b from bookings where booking_number = 'CC-' || v_num;
    if v_b is not null then
      v_how := format('booking number %s in the e-Transfer message', 'CC-' || v_num);
      if r.sender_name is not null and not exists (select 1 from bookings x join renters rr on rr.id = x.renter_id left join users u on u.id = rr.user_id
                                                     where x.id = v_b and app.etransfer_names_match(r.sender_name, concat_ws(' ', rr.legal_name, u.full_name))) then
        v_how := v_how || '; the sender name does not match the renter';
      end if;
    end if;
  end if;
  -- 2. else the one open request of exactly this amount whose renter has the sender's name
  if v_b is null then
    select count(*), (array_agg(q.booking_id))[1] into v_n, v_b
      from etransfer_requests q join bookings x on x.id = q.booking_id join renters rr on rr.id = x.renter_id left join users u on u.id = rr.user_id
     where q.status = 'open' and x.status in ('pending_payment', 'confirmed', 'on_rent')
       and v_amount in (q.total_cents, nullif(q.rental_cents, 0), nullif(q.deposit_cents, 0))
       and app.etransfer_names_match(r.sender_name, concat_ws(' ', rr.legal_name, u.full_name));
    if v_n = 1 then v_how := 'the amount of its e-Transfer request and the renter''s name'; else v_b := null; end if;
  end if;
  if v_b is null then
    return app.etransfer_receipt_unmatched(r.id, case
      when v_num is not null then format('Its message names CC-%s, which is not a booking', v_num)
      when coalesce(v_n, 0) > 1 then 'More than one open e-Transfer request has this amount and name'
      else 'No booking number in its message and no open e-Transfer request of this amount from this sender' end);
  end if;
  return app.etransfer_receipt_attach(r.id, v_b, null, v_how);
end $$;

create or replace function public.server_etransfer_receive(p jsonb) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$ select app.etransfer_receive(p) $$;

create or replace function app.etransfer_receipt_find(p jsonb) returns etransfer_receipts
language sql stable security definer set search_path = public, app, pg_temp as $$
  select r.* from etransfer_receipts r
   where r.id::text = coalesce(p ->> 'receipt', p ->> 'id', '') or r.receipt_number = upper(btrim(coalesce(p ->> 'receipt', p ->> 'id', '')))
   limit 1
$$;

-- Finance or an Admin: match an e-Transfer to its booking, or mark it not a booking payment.
-- p: receipt (ER-... or id), decision (match | ignore), booking (match), covers (match, optional), reason (ignore)
create or replace function app.etransfer_receipt_decide(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r etransfer_receipts;
  b bookings;
  v_dec text := lower(btrim(coalesce(p ->> 'decision', 'match')));
  v_reason text := nullif(btrim(coalesce(p ->> 'reason', '')), '');
  v_name text := coalesce((select u.full_name from users u where u.id = p_by), 'Finance');
  v jsonb;
begin
  if not app.user_runs_finance(p_by) then raise exception 'Only Finance or an Admin matches an e-Transfer' using errcode = '42501'; end if;
  r := app.etransfer_receipt_find(p);
  if r.id is null then raise exception 'e-Transfer received not found' using errcode = 'P0002'; end if;
  select * into r from etransfer_receipts where id = r.id for update;
  if r.status <> 'unmatched' then
    raise exception 'e-Transfer % is already %', r.receipt_number, case r.status when 'ignored' then 'marked not a booking payment' else r.status || ' to a booking' end using errcode = '23514';
  end if;
  if v_dec = 'ignore' then
    if v_reason is null or length(v_reason) < 5 then raise exception 'Say why it is not a booking payment (5 characters or more)' using errcode = '22023'; end if;
    if length(v_reason) > 500 then raise exception 'The reason is too long (500 characters at most)' using errcode = '22023'; end if;
    update etransfer_receipts set status = 'ignored', ignore_reason = v_reason, decided_by = p_by where id = r.id returning * into r;
    v := jsonb_build_object('ok', true, 'id', r.id, 'receipt_number', r.receipt_number, 'status', r.status);
  elsif v_dec = 'match' then
    select * into b from bookings where id::text = coalesce(p ->> 'booking', '') or booking_number = upper(btrim(coalesce(p ->> 'booking', '')));
    if b.id is null then raise exception 'Booking not found: give its number, for example CC-10482' using errcode = 'P0002'; end if;
    v := app.etransfer_receipt_attach(r.id, b.id, p_by, 'matched by ' || v_name, p ->> 'covers');
  else
    raise exception 'decision: match or ignore' using errcode = '22023';
  end if;
  update tasks set status = 'done', completed_at = now(), completed_by = p_by,
         completion_note = left(case v_dec when 'ignore' then 'Not a booking payment: ' || v_reason else 'Matched to ' || b.booking_number end, 500), wake_at = null
   where id = any (r.todo_task_ids) and status in ('open', 'in_progress', 'waiting');
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'etransfer_receipt_' || v_dec, 'etransfer_receipts', r.id::text, jsonb_build_object('booking_id', b.id, 'reason', v_reason, 'result', v));
  return v;
end $$;

create or replace function app.etransfer_receipts_view(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_status text := nullif(btrim(coalesce(p ->> 'status', '')), '');
begin
  if not app.user_runs_finance(p_by) then raise exception 'Finance or an Admin' using errcode = '42501'; end if;
  return jsonb_build_object('receipts', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'receipt_number', r.receipt_number, 'source', r.source,
      'sender_name', r.sender_name, 'amount_cents', r.amount_cents, 'memo', r.memo, 'bank_reference', r.bank_reference, 'sent_at', r.sent_at, 'received_at', r.created_at,
      'verified', r.verified, 'status', r.status, 'booking_number', x.booking_number, 'report_number', e.report_number, 'report_status', e.status,
      'match_how', r.match_how, 'ignore_reason', r.ignore_reason) order by r.created_at desc)
    from (select * from etransfer_receipts y where v_status is null or y.status = v_status order by y.created_at desc limit 100) r
    left join bookings x on x.id = r.booking_id left join etransfer_reports e on e.id = r.report_id), '[]'::jsonb),
    'unmatched', (select count(*) from etransfer_receipts where status = 'unmatched'));
end $$;

-- a report with no person behind it (made by the match) is decided by any Finance member
select pg_temp.patch_fn('app.etransfer_reports_view(uuid, jsonb)'::regprocedure,
  $o$(o.reported_by <> p_by or app.user_is_admin(p_by))$o$, $n$(o.reported_by is distinct from p_by or app.user_is_admin(p_by))$n$);
select pg_temp.patch_fn('app.etransfer_reports_view(uuid, jsonb)'::regprocedure,
  $o$'own_report', o.id is not null and o.reported_by = p_by$o$, $n$'own_report', coalesce(o.id is not null and o.reported_by = p_by, false)$n$);

-- Finance's decision: the request is paid once nothing is owed; a receipt sent back is open to match again
alter function app.etransfer_decide(uuid, jsonb, text) rename to etransfer_decide_pre5350;
create function app.etransfer_decide(p_by uuid, p jsonb, p_aal text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.etransfer_decide_pre5350(p_by, p, p_aal);
  r etransfer_reports;
  k record;
begin
  select * into r from etransfer_reports where id = nullif(v ->> 'id', '')::uuid;
  if r.id is null then return v; end if;
  if r.status = 'confirmed' then
    if (app.etransfer_owed(r.booking_id) ->> 'total_cents')::bigint <= 0 then
      update etransfer_requests set status = 'paid', closed_at = now() where booking_id = r.booking_id and status = 'open';
    end if;
    -- recorded: the receipt the report was made from, and a joined one that is the same transfer (same amount, same
    -- sender: the bank email and the Quo text of one e-Transfer); any other joined receipt goes back to be matched
    update etransfer_receipts e set status = 'recorded' where e.report_id = r.id and e.status = 'matched'
       and (e.id = r.receipt_id or (e.amount_cents = r.amount_cents
            and (r.sender_name is null or e.sender_name is null or app.etransfer_names_match(e.sender_name, r.sender_name) or app.etransfer_names_match(r.sender_name, e.sender_name))));
    for k in select e.id from etransfer_receipts e where e.report_id = r.id and e.status = 'matched' loop
      perform app.etransfer_receipt_unmatched(k.id, format('Finance confirmed %s on %s for %s, which is not this e-Transfer (another amount or sender): match it again', r.report_number,
        (select x.booking_number from bookings x where x.id = r.booking_id), app.fmt_money(r.amount_cents)));
    end loop;
  elsif r.status = 'declined' then
    for k in select e.id from etransfer_receipts e where e.report_id = r.id and e.status = 'matched' loop
      perform app.etransfer_receipt_unmatched(k.id, format('Finance sent %s back on %s: %s', r.report_number,
        (select x.booking_number from bookings x where x.id = r.booking_id), r.decline_reason));
    end loop;
  end if;
  return v;
end $$;
select pg_temp.copy_grants('app.etransfer_decide(uuid, jsonb, text)'::regprocedure, 'app.etransfer_decide_pre5350(uuid, jsonb, text)'::regprocedure);

-- ================================================================ 4. C: the dispute pack
create or replace function app.dispute_pack_view(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  v_ids jsonb;
  v_lic boolean;
  v_selfie boolean;
  v_signed boolean;
  v_pack jsonb;
begin
  if not (app.user_is_admin(p_by) or app.user_runs_finance(p_by)) then raise exception 'An Admin or Finance' using errcode = '42501'; end if;
  select * into b from bookings where id::text = coalesce(p ->> 'booking', '') or booking_number = upper(btrim(coalesce(p ->> 'booking', '')));
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  v_lic := exists (select 1 from verification_uploads u where u.booking_id = b.id and u.kind = 'licence_front' and u.status in ('submitted', 'approved'))
       and exists (select 1 from verification_uploads u where u.booking_id = b.id and u.kind = 'licence_back' and u.status in ('submitted', 'approved'));
  v_selfie := exists (select 1 from verification_uploads u where u.booking_id = b.id and u.kind = 'selfie' and u.status in ('submitted', 'approved'));
  v_signed := exists (select 1 from documents d where d.booking_id = b.id and d.kind = 'rental_agreement' and d.title ilike 'signed%' and d.purged_at is null);
  -- other people: the IDs staff added, and the licences of the other drivers
  v_ids := coalesce((select jsonb_agg(x order by x ->> 'added_at') from (
      select jsonb_build_object('id', d.id, 'whose', substr(d.title, 5), 'added_at', d.created_at, 'kind', 'added') x
        from documents d where d.booking_id = b.id and d.kind = 'id_front' and d.title like 'ID: %' and d.storage_path is not null and d.purged_at is null
      union all
      select jsonb_build_object('id', dv.id, 'whose', dv.full_name || ' (driver)', 'added_at', min(u.uploaded_at), 'kind', 'driver')
        from verification_uploads u join drivers dv on dv.id = u.driver_id join booking_drivers bd on bd.booking_id = u.booking_id and bd.driver_id = u.driver_id
       where u.booking_id = b.id and bd.role <> 'renter' and u.kind = 'licence_front' and u.status in ('submitted', 'approved')
       group by dv.id, dv.full_name) y), '[]'::jsonb);
  v_pack := (select jsonb_build_object('id', k.id, 'status', k.status, 'variant', k.variant, 'due_at', coalesce(d.evidence_due_at, k.due_at), 'built_at', k.built_at,
               'submitted_at', k.submitted_at, 'document_id', k.document_id, 'error', k.error, 'stripe_dispute_ref', k.stripe_dispute_ref)
               from dispute_packs k left join disputes d on d.id = k.dispute_id where k.booking_id = b.id order by k.created_at desc limit 1);
  return jsonb_build_object('booking_id', b.id, 'booking_number', b.booking_number, 'is_admin', app.user_is_admin(p_by), 'pack', v_pack, 'other_ids', v_ids,
    'checklist', jsonb_build_array(
      jsonb_build_object('key', 'renter_licence', 'label', 'The renter''s licence, front and back', 'done', v_lic),
      jsonb_build_object('key', 'renter_selfie', 'label', 'The renter''s selfie', 'done', v_selfie),
      jsonb_build_object('key', 'other_ids', 'label', 'Other IDs (a partner, a second driver)', 'done', jsonb_array_length(v_ids) > 0, 'count', jsonb_array_length(v_ids)),
      jsonb_build_object('key', 'agreement', 'label', 'The signed rental agreement', 'done', v_signed),
      jsonb_build_object('key', 'pack', 'label', 'The pack is built with all of it', 'done', coalesce(coalesce(v_pack ->> 'document_id', '') <> ''
          and (v_pack ->> 'built_at')::timestamptz >= coalesce((select max(d.created_at) from documents d where d.booking_id = b.id and d.kind = 'id_front' and d.title like 'ID: %'), '-infinity'), false)),
      jsonb_build_object('key', 'submitted', 'label', 'Submitted by the owner', 'done', coalesce(v_pack ->> 'status' = 'submitted', false))));
end $$;

-- p: booking, due_at (the evidence deadline), variant (card by default)
create or replace function app.dispute_pack_prepare(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  k dispute_packs;
  v_due timestamptz := nullif(p ->> 'due_at', '')::timestamptz;
  v_variant text := coalesce(nullif(p ->> 'variant', ''), 'card');
  v_id uuid;
begin
  if not (app.user_is_admin(p_by) or app.user_runs_finance(p_by)) then raise exception 'An Admin or Finance prepares a dispute pack' using errcode = '42501'; end if;
  select * into b from bookings where id::text = coalesce(p ->> 'booking', '') or booking_number = upper(btrim(coalesce(p ->> 'booking', '')));
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  if v_due is null then raise exception 'due_at: the evidence deadline' using errcode = '22023'; end if;
  if v_due < now() - interval '1 day' then raise exception 'The deadline % has passed', to_char(v_due at time zone 'America/Toronto', 'Mon FMDD') using errcode = '22023'; end if;
  select * into k from dispute_packs where booking_id = b.id and status not in ('submitted', 'failed') order by created_at desc limit 1;
  if k.id is null then
    v_id := (app.dispute_pack_build_variant(p_by, jsonb_build_object('booking', b.id, 'variant', v_variant)) ->> 'id')::uuid;
  else
    v_id := k.id;
  end if;
  update dispute_packs set due_at = v_due where id = v_id;
  perform app.raise_task(p_type => 'dispute_pack_submit',
    p_title => format('Submit the dispute pack: %s by %s', b.booking_number, to_char(v_due at time zone 'America/Toronto', 'Mon FMDD')),
    p_detail => format('The evidence pack for %s is on the booking (Agreement card). Check it has the renter''s licence and selfie and the other IDs, submit it in the Stripe Dashboard (Payments, Disputes) before %s, then press Mark submitted.',
                       b.booking_number, to_char(v_due at time zone 'America/Toronto', 'Dy Mon FMDD at FMHH12:MI am')),
    p_booking => b.id, p_related_table => 'dispute_packs', p_related_id => v_id, p_due_at => v_due, p_priority => 'high',
    p_dedupe => 'dispute_pack_submit:' || b.id, p_queue => 'admin', p_created_by => p_by);
  perform app.log_booking_event(b.id, 'dispute_pack', null, null, null,
    format('Dispute evidence pack prepared, due %s: the owner submits it', to_char(v_due at time zone 'America/Toronto', 'Mon FMDD')), p_by, 'staff', jsonb_build_object('pack_id', v_id, 'due_at', v_due));
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'dispute_pack_prepare', 'dispute_packs', v_id::text, jsonb_build_object('booking_id', b.id, 'due_at', v_due, 'new_pack', k.id is null));
  return app.dispute_pack_view(p_by, jsonb_build_object('booking', b.id));
end $$;

-- another person's ID (the renter's partner, a second driver): p booking, whose, path, sha256, mime (the web stored it)
create or replace function app.dispute_pack_add_id(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  k dispute_packs;
  v_whose text := nullif(btrim(coalesce(p ->> 'whose', '')), '');
  v_doc uuid;
  v_new uuid;
begin
  if not (app.user_is_admin(p_by) or app.user_runs_finance(p_by)) then raise exception 'An Admin or Finance adds an ID to a dispute pack' using errcode = '42501'; end if;
  select * into b from bookings where id::text = coalesce(p ->> 'booking', '') or booking_number = upper(btrim(coalesce(p ->> 'booking', '')));
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  if v_whose is null or length(v_whose) < 2 or length(v_whose) > 80 then raise exception 'Whose ID is it (2 to 80 characters, for example "Partner: Jordan Lee")' using errcode = '22023'; end if;
  if lower(coalesce(p ->> 'sha256', '')) !~ '^[0-9a-f]{64}$' or coalesce(p ->> 'path', '') !~ ('^dispute-ids/' || b.id || '/[0-9a-f-]{36}\.(jpg|png)$')
     or coalesce(p ->> 'mime', '') not in ('image/jpeg', 'image/png') then
    raise exception 'Add a photo of the ID (JPEG or PNG)' using errcode = '22023';
  end if;
  insert into documents (kind, title, storage_bucket, storage_path, mime_type, sha256, uploaded_by, booking_id, legal_hold)
  values ('id_front', 'ID: ' || v_whose, 'documents', p ->> 'path', p ->> 'mime', lower(p ->> 'sha256'), p_by, b.id, true) returning id into v_doc;
  -- the pack waiting to be submitted is built again with it
  select * into k from dispute_packs where booking_id = b.id and status not in ('submitted', 'failed') order by created_at desc limit 1;
  if k.id is not null and k.status <> 'queued' then
    v_new := app.dispute_pack_queue(b.id, k.dispute_id, p_by);
    update dispute_packs set variant = k.variant, due_at = k.due_at where id = v_new;
    update tasks set related_id = v_new where dedupe_key = 'dispute_pack_submit:' || b.id and status in ('open', 'in_progress', 'waiting');
  end if;
  perform app.log_booking_event(b.id, 'dispute_pack', null, null, null, format('ID added to the dispute pack: %s', v_whose), p_by, 'staff', jsonb_build_object('document_id', v_doc, 'pack_id', coalesce(v_new, k.id)));
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'dispute_pack_add_id', 'documents', v_doc::text, jsonb_build_object('booking_id', b.id, 'whose', v_whose, 'rebuilt_pack', v_new));
  return app.dispute_pack_view(p_by, jsonb_build_object('booking', b.id)) || jsonb_build_object('document_id', v_doc, 'rebuilt', v_new is not null);
end $$;

-- the owner submitted it in the Stripe Dashboard. p: booking, pack (optional: the latest built one)
create or replace function app.dispute_pack_mark_submitted(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  k dispute_packs;
begin
  if not app.user_is_admin(p_by) then raise exception 'An Admin marks a dispute pack submitted' using errcode = '42501'; end if;
  select * into b from bookings where id::text = coalesce(p ->> 'booking', '') or booking_number = upper(btrim(coalesce(p ->> 'booking', '')));
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  select * into k from dispute_packs where booking_id = b.id and (nullif(p ->> 'pack', '') is null or id::text = p ->> 'pack') order by created_at desc limit 1;
  if k.id is null then raise exception 'Booking % has no dispute pack: prepare it first', b.booking_number using errcode = 'P0002'; end if;
  if k.status = 'submitted' then raise exception 'The pack was already marked submitted on %', to_char(k.submitted_at at time zone 'America/Toronto', 'Mon FMDD') using errcode = '23514'; end if;
  if k.document_id is null then raise exception 'The pack is not built yet: wait a minute, then submit the PDF and mark it' using errcode = '23514'; end if;
  perform public.server_dispute_pack_submitted(k.id, p_by);
  update tasks set status = 'done', completed_at = now(), completed_by = p_by, completion_note = 'Submitted by the owner', wake_at = null
   where dedupe_key = 'dispute_pack_submit:' || b.id and status in ('open', 'in_progress', 'waiting');
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (p_by, 'dispute_pack_mark_submitted', 'dispute_packs', k.id::text, jsonb_build_object('status', k.status), jsonb_build_object('status', 'submitted', 'booking_id', b.id));
  return app.dispute_pack_view(p_by, jsonb_build_object('booking', b.id));
end $$;

-- the PDF prints the other IDs beside the renter's licence and selfie
alter function public.server_dispute_evidence(uuid) rename to server_dispute_evidence_pre5350;
create function public.server_dispute_evidence(p_pack uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := public.server_dispute_evidence_pre5350(p_pack);
  v_booking uuid := (select k.booking_id from dispute_packs k where k.id = p_pack);
begin
  if v is null then return v; end if;
  return v || jsonb_build_object('licence', coalesce(v -> 'licence', '[]'::jsonb) || coalesce((select jsonb_agg(jsonb_build_object('kind', 'other_id', 'status', 'added by staff',
      'driver', substr(d.title, 5), 'bucket', d.storage_bucket, 'path', d.storage_path, 'mime', d.mime_type, 'uploaded_at', d.created_at) order by d.created_at)
    from documents d where d.booking_id = v_booking and d.kind = 'id_front' and d.title like 'ID: %' and d.storage_path is not null and d.purged_at is null), '[]'::jsonb));
end $$;
select pg_temp.copy_grants('public.server_dispute_evidence(uuid)'::regprocedure, 'public.server_dispute_evidence_pre5350(uuid)'::regprocedure);

-- the deadline alerts (3192) also for a pack with its own deadline
create or replace function app.dispute_deadline_alerts(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  k record;
  v_day integer;
  n integer := 0;
begin
  for k in select p.id, p.booking_id, p.alerts_sent, coalesce(d.evidence_due_at, p.due_at) as due, d.amount_cents, d.reason, b.booking_number
             from dispute_packs p left join disputes d on d.id = p.dispute_id join bookings b on b.id = p.booking_id
            where p.status <> 'submitted' and (d.id is null or d.status = 'open') and coalesce(d.evidence_due_at, p.due_at) is not null
              and coalesce(d.evidence_due_at, p.due_at) > p_now and coalesce(d.evidence_due_at, p.due_at) <= p_now + interval '5 days' loop
    v_day := case when k.due <= p_now + interval '1 day' then 1 when k.due <= p_now + interval '2 days' then 2 else 5 end;
    if v_day = any (k.alerts_sent) then continue; end if;
    update dispute_packs set alerts_sent = alerts_sent || v_day where id = k.id;
    perform app.staff_alert('dispute_deadline', 'dispute_packs', k.id, v_day::text,
      format('Dispute evidence due in %s: %s', case v_day when 1 then 'under a day' else v_day || ' days' end, k.booking_number),
      format('%s, reason %s. Check the evidence pack on the booking and submit it before %s.', coalesce(app.fmt_money(k.amount_cents), 'Amount not known'), coalesce(k.reason, 'not given'),
             to_char(k.due at time zone 'America/Toronto', 'Mon FMDD at FMHH12:MI a.m.')),
      jsonb_build_object('path_admin', '/admin/bookings/' || k.booking_number));
    n := n + 1;
  end loop;
  return n;
end $$;

-- ================================================================ 5. the door
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5350;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  p_ jsonb := coalesce(p, '{}'::jsonb);
begin
  if (p_call in ('ops_read', 'va_read', 'admin_read') and p_name in ('etransfer_receipts', 'dispute_pack_view'))
     or (p_call in ('ops_do', 'va_do', 'admin_do') and p_name in ('etransfer_receipt_decide', 'dispute_pack_prepare', 'dispute_pack_add_id', 'dispute_pack_mark_submitted')) then
    if p_user is not null and app.staff_is_member(p_user) and not app.staff_fully_onboarded(p_user) then
      raise exception 'Finish your onboarding first: the academy, your staff agreement, then the WhatsApp groups (Welcome shows the next step)' using errcode = '42501';
    end if;
    if p_ ? '_va' then perform set_config('app.va_active', coalesce(p_ ->> '_va', ''), true); end if;
    p_ := p_ - '_va';
    perform app.door_begin(p_user, p_aal);
    return case p_name
      when 'etransfer_receipts' then app.etransfer_receipts_view(p_user, p_)
      when 'dispute_pack_view' then app.dispute_pack_view(p_user, p_)
      when 'etransfer_receipt_decide' then app.etransfer_receipt_decide(p_user, p_)
      when 'dispute_pack_prepare' then app.dispute_pack_prepare(p_user, p_)
      when 'dispute_pack_add_id' then app.dispute_pack_add_id(p_user, p_)
      else app.dispute_pack_mark_submitted(p_user, p_) end;
  end if;
  return app.door_pre5350(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre5350(uuid, text, text, text, jsonb)'::regprocedure);

-- ================================================================ 6. the connector (reads; writes previewed, then confirmed)
create or replace function app.api_5350_run(p_user uuid, p_tool text, a jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  return case p_tool
    when 'etransfer_receipts' then app.etransfer_receipts_view(p_user, a)
    when 'dispute_pack' then app.dispute_pack_view(p_user, a)
    when 'etransfer_receipt_match' then app.etransfer_receipt_decide(p_user, a)
    when 'dispute_pack_prepare' then app.dispute_pack_prepare(p_user, a)
    when 'dispute_pack_mark_submitted' then app.dispute_pack_mark_submitted(p_user, a) end;
end $$;

alter function app.api_call(text, text, jsonb, text) rename to api_call_pre5350;
create function app.api_call(p_hash text, p_tool text, p_args jsonb, p_client text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a jsonb := case when jsonb_typeof(p_args) = 'object' then p_args else '{}'::jsonb end;
  v_read boolean := p_tool in ('etransfer_receipts', 'dispute_pack');
  chk jsonb;
  k api_keys;
  v_args jsonb;
  v_confirm boolean;
  pv api_previews;
  v_out jsonb;
  v_result jsonb;
  v_target text := left(coalesce(nullif(a ->> 'receipt', ''), nullif(a ->> 'booking', ''), p_tool), 200);
begin
  if p_tool not in ('etransfer_receipts', 'dispute_pack', 'etransfer_receipt_match', 'dispute_pack_prepare', 'dispute_pack_mark_submitted') then
    return app.api_call_pre5350(p_hash, p_tool, p_args, p_client);
  end if;
  v_args := a - 'confirm' - 'preview_id';
  chk := app.api_key_check(p_hash, case when v_read then 'admin:read' else 'admin:write' end, p_tool, v_args, p_client);
  if not (chk ->> 'ok')::boolean then return chk; end if;
  k := jsonb_populate_record(null::api_keys, chk -> 'key');
  perform app.door_begin(k.user_id, 'aal2');
  v_confirm := coalesce((a ->> 'confirm')::boolean, false);
  begin
    if v_read then
      v_result := app.api_5350_run(k.user_id, p_tool, v_args);
    elsif not v_confirm then
      -- the dry run: done, read back, undone
      begin
        v_out := app.api_5350_run(k.user_id, p_tool, v_args);
        raise exception using errcode = 'P0001', message = 'cc_preview_undo';
      exception when others then
        if sqlerrm <> 'cc_preview_undo' then raise; end if;
      end;
      insert into api_previews (key_id, user_id, tool, args, before, after) values (k.id, k.user_id, p_tool, v_args, '{}'::jsonb, v_out) returning * into pv;
      v_result := jsonb_build_object('preview', true, 'preview_id', pv.id, 'tool', p_tool, 'expires_at', pv.created_at + interval '10 minutes', 'would_be', v_out,
        'will_do', case p_tool
          when 'etransfer_receipt_match' then case when lower(coalesce(v_args ->> 'decision', 'match')) = 'ignore'
              then format('Mark e-Transfer %s not a booking payment: "%s". Nothing is recorded.', v_args ->> 'receipt', v_args ->> 'reason')
              else format('Match e-Transfer %s to booking %s: it becomes the Check e-Transfer %s for Finance to confirm in one tap. Nothing is recorded yet.',
                          v_args ->> 'receipt', coalesce(v_out ->> 'booking_number', v_args ->> 'booking'), coalesce(v_out ->> 'report_number', '')) end
          when 'dispute_pack_prepare' then format('Prepare the dispute pack of %s with the deadline %s and give the Admins the To do to submit it.', v_args ->> 'booking', v_args ->> 'due_at')
          else format('Mark the dispute pack of %s submitted (the owner submitted it in the Stripe Dashboard).', v_args ->> 'booking') end,
        'next', 'Nothing was changed. To do it, call this tool again with exactly the same arguments plus "confirm": true and "preview_id": "' || pv.id || '".');
    else
      select * into pv from api_previews where id = case when a ->> 'preview_id' ~* '^[0-9a-f-]{36}$' then (a ->> 'preview_id')::uuid end for update;
      if pv.id is null or pv.key_id <> k.id or pv.tool <> p_tool then raise exception 'Preview first: call without confirm, then confirm with its preview_id' using errcode = '22023'; end if;
      if pv.used_at is not null then raise exception 'This preview was already used: preview again' using errcode = '22023'; end if;
      if pv.created_at < now() - interval '10 minutes' then raise exception 'This preview is more than 10 minutes old: preview again' using errcode = '22023'; end if;
      if pv.args is distinct from v_args then raise exception 'The arguments differ from the preview: preview again with these' using errcode = '22023'; end if;
      update api_previews set used_at = now() where id = pv.id;
      v_out := app.api_5350_run(k.user_id, p_tool, v_args);
      v_result := jsonb_build_object('done', true, 'tool', p_tool, 'result', v_out);
    end if;
  exception when others then
    insert into api_calls (key_id, user_id, tool, target, args, ok, error, client)
    values (k.id, k.user_id, p_tool, v_target, v_args, false, left(sqlerrm, 500), left(p_client, 64));
    return jsonb_build_object('ok', false, 'status', case sqlstate when 'P0002' then 404 when '42501' then 403 else 400 end, 'error', regexp_replace(sqlerrm, '^.*?ERROR:\s*', ''));
  end;
  insert into api_calls (key_id, user_id, tool, target, args, after, ok, client)
  values (k.id, k.user_id, case when v_read or v_confirm then p_tool else p_tool || ':preview' end, v_target, v_args, case when v_read then null else v_out end, true, left(p_client, 64));
  return jsonb_build_object('ok', true, 'result', v_result);
end $$;
select pg_temp.copy_grants('app.api_call(text, text, jsonb, text)'::regprocedure, 'app.api_call_pre5350(text, text, jsonb, text)'::regprocedure);

-- ================================================================ 7. the notices (email, in-app and push)
-- CATALOGUE 5350 START (generated by supabase/seed/5350_gen_catalogue.mjs; do not edit by hand)
insert into notification_catalogue (code, audience, also_sent_to, category, is_digest, digest_slot, from_address, reply_to,
    subject, preheader, timing, trigger_text, replaces_template, link_path, variables, template_html, template_text) values
  ('renter_etransfer_request', 'renter', '{}'::text[], 'transactional', false, null, 'CarmaCars <billing@carmacars.ca>', 'billing@carmacars.ca', 'Send {{etransfer_amount}} by e-Transfer for booking {{booking_number}}', 'To {{e_transfer_email}}, with {{etransfer_message}} as the message.', 'Immediate', 'R50 hotfix 2 (5350, REQ-127): a renter pays by e-Transfer (card payments are paused, or they pressed Pay by e-Transfer instead on Sign and pay). The exact amount, the company e-Transfer email and the booking number as the message. Once per amount: new amounts replace the request and send it again.', null, '/account/bookings/{{booking_number}}', '[{"name":"booking_number","type":"string"},{"name":"company_address","type":"string","global":true},{"name":"contact_email","type":"string","global":true},{"name":"e_transfer_email","type":"string"},{"name":"etransfer_amount","type":"string"},{"name":"etransfer_deposit","type":"string"},{"name":"etransfer_message","type":"string"},{"name":"etransfer_rental","type":"string"},{"name":"first_name","type":"string"},{"name":"instagram_url","type":"url","global":true},{"name":"opening_hours","type":"string","global":true},{"name":"reply_time","type":"string","global":true},{"name":"support_phone","type":"string","global":true},{"name":"tiktok_url","type":"url","global":true}]'::jsonb, 'templates/renter_etransfer_request.html', 'templates/renter_etransfer_request.txt'),
  ('staff_etransfer_unmatched', 'staff_va_finance', array['staff_admin']::text[], 'transactional', false, null, 'CarmaCars <billing@carmacars.ca>', 'contact@carmacars.ca', 'Match e-Transfer: {{etransfer_amount}} from {{etransfer_sender}}', '{{unmatched_reason}}', 'Immediate', 'R50 hotfix 2 (5350, REQ-038): an e-Transfer arrived (the bank email or an Interac text to the Quo line) and no booking was found by itself, or Finance sent its Check e-Transfer back. A Match e-Transfer To do is raised for Finance and the Admins. Immediate, once each time it needs a match.', null, '/admin', '[{"name":"company_address","type":"string","global":true},{"name":"etransfer_amount","type":"string"},{"name":"etransfer_memo","type":"string"},{"name":"etransfer_receipt","type":"string"},{"name":"etransfer_sender","type":"string"},{"name":"etransfer_source","type":"string"},{"name":"unmatched_reason","type":"string"}]'::jsonb, 'templates/staff_etransfer_unmatched.html', 'templates/staff_etransfer_unmatched.txt')
on conflict (code) do update set
  audience = excluded.audience, also_sent_to = excluded.also_sent_to, category = excluded.category,
  is_digest = excluded.is_digest, digest_slot = excluded.digest_slot, from_address = excluded.from_address,
  reply_to = excluded.reply_to, subject = excluded.subject, preheader = excluded.preheader, timing = excluded.timing,
  trigger_text = excluded.trigger_text, replaces_template = excluded.replaces_template, link_path = excluded.link_path,
  variables = excluded.variables, template_html = excluded.template_html, template_text = excluded.template_text,
  in_catalogue = true, updated_at = now();
select app.notification_catalogue_refresh();
-- CATALOGUE 5350 END
update notification_catalogue set emitted_by = 'app.etransfer_request_send (5350): a renter pays by e-Transfer (card payments paused, or Pay by e-Transfer instead)' where code = 'renter_etransfer_request';
update notification_catalogue set emitted_by = 'app.etransfer_receipt_unmatched (5350): an e-Transfer arrived and no booking was found' where code = 'staff_etransfer_unmatched';
update notification_catalogue set no_text = true, push_topic = 'payments', hold_to_merge = false, priority = 2 where code = 'renter_etransfer_request';
update notification_catalogue set no_text = true, push_topic = 'payments', hold_to_merge = false, priority = 2 where code = 'staff_etransfer_unmatched';

-- ================================================================ 8. privileges: the server only
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where (n.nspname = 'app' and p.proname in ('etransfer_owed', 'etransfer_request_send', 'renter_etransfer_state_pre5350', 'etransfer_names_match', 'etransfer_source_words',
                     'etransfer_receipt_unmatched', 'etransfer_receipt_attach', 'etransfer_receive', 'etransfer_receipt_find', 'etransfer_receipt_decide', 'etransfer_receipts_view',
                     'etransfer_decide_pre5350', 'dispute_pack_view', 'dispute_pack_prepare', 'dispute_pack_add_id', 'dispute_pack_mark_submitted', 'dispute_deadline_alerts',
                     'door_pre5350', 'api_5350_run', 'api_call_pre5350'))
               or (n.nspname = 'public' and p.proname in ('server_renter_etransfer_request', 'server_etransfer_receive', 'server_dispute_evidence_pre5350')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
