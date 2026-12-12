-- 6460 (REQ-976, Mahad doc 2 edit 19, Dec 11 2026): record payments on the fly. SCHEMA_MARKER 6460.
-- "Record payment button on every booking and main Admin menu: amount, date, method, who received, note or receipt photo;
-- attaches to a booking. Works before paid, after the fact, cash bookings with no online payment; one payment split across
-- bookings and several payments on one booking; list of unmatched payments with two-click match; warn on overpayment or
-- duplicate but do not block; audit trail."
--   1. money_received: every payment recorded by hand, with who received it, the payer, the proof (a photo or PDF) and how
--      much of it is matched. Each part on a booking goes through app.record_booking_payment, the path the booking's Money
--      tab uses, so every rule, receipt, booking history line and confirmation stays one implementation.
--   2. A payment with no booking yet, or the part of it a booking cannot take (a booking that is expired, cancelled or
--      declined), stays Unmatched. A part for a closed booking raises an Admin To do to revive the booking (REQ-579) and
--      match it then; nothing is lost.
--   3. Warnings, not blocks: more than the booking still owes, or a payment that looks like one already recorded (same
--      booking, amount and method within 3 days, or the same reference). The first call answers needs_confirm with the
--      warnings; the same call with confirm true records it. Each confirmed warning is kept on the row and in the audit log.
--   4. The unmatched list (money_in_unmatched): payments recorded with no booking, bank deposits not matched (bank lines,
--      3480) and Airwallex payments no booking knows (the airwallex_untied To dos, 5730), oldest first, with booking
--      suggestions for each payment recorded by hand (same amount still owed, or the payer's name).
--   5. Admins, Finance and customer service record and match; set aside needs a reason; only an Admin voids, and only a
--      payment with nothing matched. Card and Airwallex payments are not recorded here: they record themselves, and one
--      taken outside the site is linked with Record card payment on the booking (an Admin), as before.
-- No applied migration is edited.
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

-- ================================================================ 1. the tables
create table if not exists money_received (
  id                 uuid primary key default gen_random_uuid(),
  received_on        date not null,
  amount_cents       bigint not null check (amount_cents > 0),
  method             text not null check (method in ('e_transfer', 'cash', 'cheque', 'bank_transfer', 'other')),
  reference          text check (char_length(reference) <= 120),
  payer_name         text check (char_length(payer_name) <= 160),
  received_by        uuid references users (id) on delete set null,
  note               text check (char_length(note) <= 500),
  proof_document_id  uuid references documents (id),
  status             text not null default 'unmatched' check (status in ('unmatched', 'matched', 'set_aside', 'void')),
  matched_cents      bigint not null default 0 check (matched_cents >= 0),
  set_aside_reason   text check (char_length(set_aside_reason) <= 300),
  warnings           jsonb not null default '[]'::jsonb,
  created_by         uuid not null references users (id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check (matched_cents <= amount_cents),
  check (status <> 'set_aside' or set_aside_reason is not null)
);
create index if not exists money_received_open_idx on money_received (received_on) where status = 'unmatched';
comment on table money_received is 'REQ-976 (6460): each payment recorded by hand (Record a payment): date, amount, method, who received it, the payer, the proof, and how much is matched to bookings. Written only by app.money_in_record and app.money_in_match.';

create table if not exists money_received_parts (
  id                 uuid primary key default gen_random_uuid(),
  received_id        uuid not null references money_received (id),
  booking_id         uuid not null references bookings (id),
  covers             text not null check (covers in ('both', 'rental', 'fees', 'deposit', 'later')),
  amount_cents       bigint not null check (amount_cents > 0),
  manual_payment_id  uuid references manual_payments (id),
  payment_id         uuid references payments (id),
  created_by         uuid references users (id),
  created_at         timestamptz not null default now()
);
create index if not exists money_received_parts_received_idx on money_received_parts (received_id);
create index if not exists money_received_parts_booking_idx on money_received_parts (booking_id);
comment on table money_received_parts is 'REQ-976 (6460): the part of a payment recorded by hand that went on a booking (one payment split across bookings, or one booking paid in several parts).';

do $$
declare t text;
begin
  foreach t in array array['money_received', 'money_received_parts'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy admin_all on %I for all to authenticated using (app.is_admin()) with check (app.is_admin())', t);
    execute format('create trigger audit_%s after insert or update or delete on %I for each row execute function app.audit_row()', t, t);
    execute format('revoke all on %I from public, anon, authenticated', t);
    execute format('grant all on %I to service_role', t);
  end loop;
end $$;

insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description) values
  ('payment_closed_booking', 'admin', 'A payment came in for a closed booking', 'high', 'end_of_day', null,
   'REQ-976 (6460): money was recorded for a booking that is expired, cancelled or declined. It waits in Unmatched payments: revive the booking (Revive, REQ-579) and match it, or match it to the right booking.')
on conflict (task_type) do nothing;

-- ================================================================ 2. helpers
create or replace function app.money_in_may(p_by uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.user_is_admin(p_by) or app.user_va_has(p_by, 'finance', 'cs')
$$;

-- what a booking still owes: the rental and the fees, and the deposit not yet taken
create or replace function app.money_in_open(p_booking uuid) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(app.booking_part_open(p_booking, 'rental'), 0) + coalesce(app.booking_part_open(p_booking, 'fees'), 0)
$$;

-- the warnings of one part: more than owed, looks like a payment already recorded, a closed booking
create or replace function app.money_in_part_warnings(p_booking uuid, p_covers text, p_amount bigint, p_method text, p_ref text, p_on date) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  w jsonb := '[]'::jsonb;
  v_open bigint;
  v_dup text;
begin
  select * into b from bookings where id = p_booking;
  if b.id is null then return w; end if;
  if b.status in ('cancelled', 'declined', 'expired') then
    w := w || jsonb_build_array(jsonb_build_object('code', 'closed', 'booking', b.booking_number,
      'text', format('Booking %s is %s: the money waits in Unmatched payments and an Admin gets a To do to revive it.', b.booking_number, b.status)));
    return w;
  end if;
  if p_covers in ('both', 'rental', 'fees') then
    v_open := app.money_in_open(b.id);
    if p_amount > v_open then
      w := w || jsonb_build_array(jsonb_build_object('code', 'overpay', 'booking', b.booking_number,
        'text', format('%s is more than booking %s still owes (%s).', app.fmt_money(p_amount), b.booking_number, app.fmt_money(v_open))));
    end if;
  end if;
  select format('%s by %s on %s%s', app.fmt_money(m.amount_cents), app.payment_method_label(m.method), to_char(m.received_on, 'Mon FMDD'), coalesce(' (' || m.reference || ')', ''))
    into v_dup
    from manual_payments m
   where m.booking_id = b.id and m.voided_at is null
     and ((p_ref is not null and lower(m.reference) = lower(p_ref))
          or (m.amount_cents = p_amount and m.method = p_method and abs(m.received_on - p_on) <= 3))
   order by m.recorded_at desc limit 1;
  if v_dup is not null then
    w := w || jsonb_build_array(jsonb_build_object('code', 'duplicate', 'booking', b.booking_number,
      'text', format('Booking %s already has a payment that looks the same: %s.', b.booking_number, v_dup)));
  end if;
  return w;
end $$;

-- the booking parts given (booking number or id, covers, amount), checked
create or replace function app.money_in_parts(p jsonb) returns table (booking_id uuid, covers text, amount_cents bigint)
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  x jsonb;
  b uuid;
begin
  if p is null or jsonb_typeof(p) <> 'array' then return; end if;
  for x in select value from jsonb_array_elements(p) loop
    if nullif(btrim(coalesce(x ->> 'booking', '')), '') is null and coalesce(nullif(x ->> 'amount_cents', '')::bigint, 0) = 0 then continue; end if;
    select id into b from bookings where id::text = x ->> 'booking' or booking_number = upper(btrim(coalesce(x ->> 'booking', ''))) limit 1;
    if b is null then raise exception 'Booking % not found', coalesce(nullif(btrim(x ->> 'booking'), ''), '(none)') using errcode = 'P0002'; end if;
    if coalesce(x ->> 'covers', 'both') not in ('both', 'rental', 'fees', 'deposit', 'later') then
      raise exception 'Choose what the payment covers: the rental and fees, the rental, the fees, the deposit or a later charge' using errcode = '22023';
    end if;
    if coalesce(nullif(x ->> 'amount_cents', '')::bigint, 0) <= 0 then raise exception 'Enter the amount for booking %', x ->> 'booking' using errcode = '22023'; end if;
    booking_id := b; covers := coalesce(nullif(x ->> 'covers', ''), 'both'); amount_cents := (x ->> 'amount_cents')::bigint;
    return next;
  end loop;
end $$;

-- put parts of one payment on their bookings (the row is locked by the caller)
create or replace function app.money_in_apply(p_by uuid, r money_received, p_parts jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  x record;
  b bookings;
  v jsonb;
  v_done jsonb := '[]'::jsonb;
  v_waiting jsonb := '[]'::jsonb;
  v_n integer := (select count(*) from money_received_parts where received_id = r.id);
  v_who text := (select u.full_name from users u where u.id = r.received_by);
  v_task uuid;
begin
  for x in select * from app.money_in_parts(p_parts) loop
    select * into b from bookings where id = x.booking_id;
    if b.status in ('cancelled', 'declined', 'expired') then
      v_task := app.raise_task(p_type => 'payment_closed_booking',
        p_title => format('%s came in for booking %s, which is %s: revive it and match the payment', app.fmt_money(x.amount_cents), b.booking_number, b.status),
        p_detail => format('Recorded %s by %s on %s%s. It waits in Finance > Unmatched payments. Revive the booking (REQ-579), then press Match on the payment.',
                           app.fmt_money(x.amount_cents), app.payment_method_label(r.method), to_char(r.received_on, 'Mon FMDD, YYYY'), coalesce(', reference ' || r.reference, '')),
        p_booking => b.id, p_related_table => 'money_received', p_related_id => r.id, p_dedupe => 'payment_closed_booking:' || r.id || ':' || b.id, p_queue => 'admin');
      v_waiting := v_waiting || jsonb_build_array(jsonb_build_object('booking', b.booking_number, 'amount_cents', x.amount_cents, 'status', b.status, 'task_id', v_task));
      continue;
    end if;
    if r.matched_cents + x.amount_cents > r.amount_cents then
      raise exception 'The parts add up to more than the payment of %', app.fmt_money(r.amount_cents) using errcode = '22023';
    end if;
    v_n := v_n + 1;
    v := app.record_booking_payment(p_by, jsonb_strip_nulls(jsonb_build_object('booking', b.id, 'covers', x.covers, 'method', r.method, 'amount_cents', x.amount_cents,
      -- a reference repeated on one booking is a repeat to record_booking_payment: each further part of the same payment is numbered
      -- a reference already on this booking was confirmed past the duplicate warning: it is recorded as a further payment
      'reference', case when r.reference is not null and v_n > 1 then r.reference || ' (part ' || v_n || ')'
                        when r.reference is not null and exists (select 1 from manual_payments m where m.booking_id = b.id and m.voided_at is null and lower(m.reference) = lower(r.reference))
                          then r.reference || ' (again ' || to_char(now() at time zone 'America/Toronto', 'Mon FMDD HH24:MI') || ')'
                        else r.reference end,
      'received_on', r.received_on,
      'note', left(concat_ws(' ', r.note, case when r.payer_name is not null then '[from ' || r.payer_name || ']' end, case when v_who is not null then '[received by ' || v_who || ']' end), 500))));
    if coalesce((v ->> 'repeat')::boolean, false) then
      raise exception 'Booking % already has this payment (same method and reference): nothing was recorded twice', b.booking_number using errcode = '23505';
    end if;
    insert into money_received_parts (received_id, booking_id, covers, amount_cents, manual_payment_id, payment_id, created_by)
    values (r.id, b.id, x.covers, x.amount_cents,
            (select m.id from manual_payments m where m.id::text = coalesce(v ->> 'id', '') or m.payment_id::text = coalesce(v ->> 'payment_id', '') limit 1),
            nullif(v ->> 'payment_id', '')::uuid, p_by);
    -- the proof goes on the booking's payment too
    if r.proof_document_id is not null then
      update manual_payments set proof_document_id = r.proof_document_id
       where (id::text = coalesce(v ->> 'id', '') or payment_id::text = coalesce(v ->> 'payment_id', '')) and proof_document_id is null;
    end if;
    update money_received set matched_cents = matched_cents + x.amount_cents, updated_at = now() where id = r.id returning * into r;
    v_done := v_done || jsonb_build_array(jsonb_build_object('booking', b.booking_number, 'covers', x.covers, 'amount_cents', x.amount_cents,
      'confirmed', coalesce((v ->> 'confirmed')::boolean, false)));
  end loop;
  update money_received set status = case when matched_cents >= amount_cents then 'matched' else 'unmatched' end, updated_at = now()
   where id = r.id and status in ('unmatched', 'matched') returning * into r;
  return jsonb_build_object('recorded', v_done, 'waiting', v_waiting, 'matched_cents', r.matched_cents, 'left_cents', r.amount_cents - r.matched_cents, 'status', r.status);
end $$;

-- ================================================================ 3. record a payment
-- p: amount_cents, received_on, method, reference, payer_name, received_by (a staff member's id; empty: the caller), note,
--    proof {path, mime, sha256} (the server stored it under payments/<year>/<caller>/<uuid>), parts [{booking, covers,
--    amount_cents}] (empty: unmatched), confirm (true: record despite the warnings)
create or replace function app.money_in_record(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r money_received;
  v_amount bigint := nullif(p ->> 'amount_cents', '')::bigint;
  v_on date := coalesce(nullif(p ->> 'received_on', '')::date, app.today());
  v_method text := coalesce(nullif(p ->> 'method', ''), 'e_transfer');
  v_ref text := nullif(left(btrim(coalesce(p ->> 'reference', '')), 120), '');
  v_note text := nullif(left(btrim(coalesce(p ->> 'note', '')), 500), '');
  v_by uuid := coalesce(nullif(p ->> 'received_by', '')::uuid, p_by);
  v_sum bigint := 0;
  w jsonb := '[]'::jsonb;
  x record;
  v_doc uuid;
  v_out jsonb;
begin
  if not app.money_in_may(p_by) then raise exception 'An Admin, Finance or customer service records payments' using errcode = '42501'; end if;
  if v_amount is null or v_amount <= 0 then raise exception 'Enter the amount received' using errcode = '22023'; end if;
  if v_method in ('card', 'airwallex') then
    raise exception 'A card or Airwallex payment records itself. One taken outside the site: open the booking, Money, Record card payment, or match it from Unmatched payments' using errcode = '22023';
  end if;
  if v_method not in ('e_transfer', 'cash', 'cheque', 'bank_transfer', 'other') then
    raise exception 'Choose how it was paid: e-Transfer, cash, cheque, bank transfer or another way' using errcode = '22023';
  end if;
  if v_method in ('e_transfer', 'cheque', 'bank_transfer') and (v_ref is null or length(v_ref) < 3) then
    raise exception '%', case v_method when 'cheque' then 'Enter the cheque number' when 'e_transfer' then 'Enter the e-Transfer reference number' else 'Enter the reference of the bank transfer' end using errcode = '22023';
  end if;
  if v_method = 'other' and v_note is null then raise exception 'Say how it was paid in the note' using errcode = '22023'; end if;
  if v_on > app.today() then raise exception 'The date received cannot be in the future' using errcode = '22023'; end if;
  if v_on < app.today() - 730 then raise exception 'The date received is more than two years ago: check it' using errcode = '22023'; end if;
  if not exists (select 1 from users u where u.id = v_by and u.status = 'active' and app.is_staff(u.id)) then
    raise exception 'Who received it: choose a staff member' using errcode = '22023';
  end if;
  for x in select * from app.money_in_parts(p -> 'parts') loop
    v_sum := v_sum + x.amount_cents;
    w := w || app.money_in_part_warnings(x.booking_id, x.covers, x.amount_cents, v_method, v_ref, v_on);
  end loop;
  if v_sum > v_amount then
    raise exception 'The bookings add up to %, more than the payment of %', app.fmt_money(v_sum), app.fmt_money(v_amount) using errcode = '22023';
  end if;
  if v_ref is not null and exists (select 1 from money_received m where m.status <> 'void' and m.method = v_method and lower(m.reference) = lower(v_ref)) then
    w := w || jsonb_build_array(jsonb_build_object('code', 'duplicate', 'text', format('A payment with reference %s was already recorded here.', v_ref)));
  elsif v_ref is null and nullif(btrim(coalesce(p ->> 'payer_name', '')), '') is not null and exists (select 1 from money_received m
      where m.status <> 'void' and m.method = v_method and m.amount_cents = v_amount and m.received_on = v_on and lower(m.payer_name) = lower(btrim(p ->> 'payer_name'))) then
    -- cash or another way has no reference: the same amount, way, day and named payer is most likely a second click (a payment
    -- for a booking is also checked against that booking's payments by money_in_part_warnings)
    w := w || jsonb_build_array(jsonb_build_object('code', 'duplicate', 'text', format('%s by %s on this day from the same payer was already recorded here.', app.fmt_money(v_amount), app.payment_method_label(v_method))));
  end if;
  if jsonb_array_length(w) > 0 and not coalesce((p ->> 'confirm')::boolean, false) then
    return jsonb_build_object('ok', false, 'needs_confirm', true, 'warnings', w);
  end if;
  if jsonb_typeof(p -> 'proof') = 'object' and nullif(p #>> '{proof,path}', '') is not null then
    if (p #>> '{proof,path}') !~ ('^payments/(' || extract(year from app.today())::int || '|' || (extract(year from app.today())::int - 1) || ')/' || p_by::text || '/[0-9a-f-]{36}\.(jpg|png|pdf)$') then
      raise exception 'Unknown proof file' using errcode = '22023';
    end if;
    if exists (select 1 from documents d where d.storage_bucket = 'documents' and d.storage_path = p #>> '{proof,path}') then raise exception 'This proof file is already filed' using errcode = '23505'; end if;
    insert into documents (kind, title, storage_bucket, storage_path, mime_type, sha256, retention, uploaded_by)
    values ('receipt', left(format('Payment received %s, %s', app.fmt_money(v_amount), to_char(v_on, 'Mon FMDD, YYYY')), 200), 'documents', p #>> '{proof,path}',
            nullif(p #>> '{proof,mime}', ''), nullif(p #>> '{proof,sha256}', ''), 'records_7y', p_by)
    returning id into v_doc;
  end if;
  insert into money_received (received_on, amount_cents, method, reference, payer_name, received_by, note, proof_document_id, warnings, created_by)
  values (v_on, v_amount, v_method, v_ref, nullif(left(btrim(coalesce(p ->> 'payer_name', '')), 160), ''), v_by, v_note, v_doc, w, p_by)
  returning * into r;
  v_out := app.money_in_apply(p_by, r, p -> 'parts');
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'money_in_record', 'money_received', r.id::text, jsonb_build_object('amount_cents', v_amount, 'method', v_method, 'reference', v_ref, 'received_on', v_on,
          'received_by', v_by, 'parts', p -> 'parts', 'warnings_confirmed', w, 'result', v_out));
  return jsonb_build_object('ok', true, 'id', r.id, 'warnings', w) || v_out;
end $$;

-- match what is left of a payment recorded by hand (Unmatched payments): p {id, parts, confirm}
create or replace function app.money_in_match(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r money_received;
  x record;
  w jsonb := '[]'::jsonb;
  v_sum bigint := 0;
  v_out jsonb;
begin
  if not app.money_in_may(p_by) then raise exception 'An Admin, Finance or customer service matches payments' using errcode = '42501'; end if;
  select * into r from money_received where id::text = p ->> 'id' for update;
  if r.id is null then raise exception 'Payment not found' using errcode = 'P0002'; end if;
  if r.status not in ('unmatched', 'set_aside') then raise exception 'This payment is % already', r.status using errcode = '23514'; end if;
  for x in select * from app.money_in_parts(p -> 'parts') loop
    v_sum := v_sum + x.amount_cents;
    w := w || app.money_in_part_warnings(x.booking_id, x.covers, x.amount_cents, r.method, r.reference, r.received_on);
  end loop;
  if v_sum = 0 then raise exception 'Enter the booking and the amount' using errcode = '22023'; end if;
  if v_sum > r.amount_cents - r.matched_cents then
    raise exception 'Only % of this payment is left to match', app.fmt_money(r.amount_cents - r.matched_cents) using errcode = '22023';
  end if;
  if jsonb_array_length(w) > 0 and not coalesce((p ->> 'confirm')::boolean, false) then
    return jsonb_build_object('ok', false, 'needs_confirm', true, 'warnings', w);
  end if;
  update money_received set status = 'unmatched', set_aside_reason = null, warnings = warnings || w, updated_at = now() where id = r.id returning * into r;
  v_out := app.money_in_apply(p_by, r, p -> 'parts');
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'money_in_match', 'money_received', r.id::text, jsonb_build_object('parts', p -> 'parts', 'warnings_confirmed', w, 'result', v_out));
  return jsonb_build_object('ok', true, 'id', r.id, 'warnings', w) || v_out;
end $$;

-- set aside with what it is (not a renter's payment), or back to unmatched; void (an Admin, nothing matched): p {id, reason, undo, void}
create or replace function app.money_in_set_aside(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r money_received;
  v_reason text := nullif(left(btrim(coalesce(p ->> 'reason', '')), 300), '');
begin
  if not app.money_in_may(p_by) then raise exception 'An Admin, Finance or customer service handles payments' using errcode = '42501'; end if;
  select * into r from money_received where id::text = p ->> 'id' for update;
  if r.id is null then raise exception 'Payment not found' using errcode = 'P0002'; end if;
  if coalesce((p ->> 'void')::boolean, false) then
    if not app.user_is_admin(p_by) then raise exception 'Only an Admin voids a payment' using errcode = '42501'; end if;
    if r.matched_cents > 0 then raise exception 'Part of this payment is on a booking: void it there (Money tab) first' using errcode = '23514'; end if;
    if v_reason is null then raise exception 'Give the reason' using errcode = '22023'; end if;
    update money_received set status = 'void', set_aside_reason = v_reason, updated_at = now() where id = r.id;
  elsif coalesce((p ->> 'undo')::boolean, false) then
    if r.status <> 'set_aside' then raise exception 'This payment is not set aside' using errcode = '23514'; end if;
    update money_received set status = 'unmatched', set_aside_reason = null, updated_at = now() where id = r.id;
  else
    if r.status <> 'unmatched' then raise exception 'This payment is % already', r.status using errcode = '23514'; end if;
    if v_reason is null then raise exception 'Say what it is (a transfer between our accounts, a refund back to us...)' using errcode = '22023'; end if;
    update money_received set status = 'set_aside', set_aside_reason = v_reason, updated_at = now() where id = r.id;
  end if;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (p_by, 'money_in_set_aside', 'money_received', r.id::text, jsonb_build_object('status', r.status),
          jsonb_build_object('status', (select status from money_received where id = r.id), 'reason', v_reason));
  return jsonb_build_object('ok', true, 'id', r.id, 'status', (select status from money_received where id = r.id));
end $$;

-- ================================================================ 4. the unmatched list
create or replace function app.money_in_unmatched(p_by uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_status text := case when coalesce(p ->> 'status', '') in ('unmatched', 'matched', 'set_aside', 'void', 'all') then p ->> 'status' else 'unmatched' end;
begin
  if not app.money_in_may(p_by) then raise exception 'An Admin, Finance or customer service sees payments' using errcode = '42501'; end if;
  return jsonb_build_object(
    'status', v_status,
    'manual', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'received_on', r.received_on, 'amount_cents', r.amount_cents, 'left_cents', r.amount_cents - r.matched_cents,
        'method', r.method, 'reference', r.reference, 'payer_name', r.payer_name, 'note', r.note, 'status', r.status, 'set_aside_reason', r.set_aside_reason,
        'received_by', (select u.full_name from users u where u.id = r.received_by), 'recorded_by', (select u.full_name from users u where u.id = r.created_by),
        'proof_document_id', r.proof_document_id, 'warnings', r.warnings, 'created_at', r.created_at,
        'parts', coalesce((select jsonb_agg(jsonb_build_object('booking', b.booking_number, 'covers', x.covers, 'amount_cents', x.amount_cents) order by x.created_at)
                             from money_received_parts x join bookings b on b.id = x.booking_id where x.received_id = r.id), '[]'::jsonb),
        -- two clicks: the bookings that fit (the amount still owed, or the payer's name), newest first
        'suggest', case when r.status = 'unmatched' then coalesce((select jsonb_agg(s) from (
            select jsonb_build_object('booking', b.booking_number, 'renter', (select rn.legal_name from renters rn where rn.id = b.renter_id), 'open_cents', app.money_in_open(b.id), 'status', b.status) s
              from bookings b
             where b.status in ('pending_payment', 'confirmed', 'on_rent', 'returned', 'expired')
               and b.created_at > r.received_on - 120 and b.booking_type::text not in ('owner', 'placeholder')
               and (app.money_in_open(b.id) = r.amount_cents - r.matched_cents
                    or (r.payer_name is not null and length(r.payer_name) >= 3
                        and lower(coalesce((select rn.legal_name from renters rn where rn.id = b.renter_id), '')) like '%' || lower(split_part(btrim(r.payer_name), ' ', -1)) || '%'))
             order by b.created_at desc limit 5) q), '[]'::jsonb) else '[]'::jsonb end)
        order by r.received_on, r.created_at)
       from money_received r where v_status = 'all' or r.status = v_status), '[]'::jsonb),
    -- bank deposits not matched yet (3480): matched on the Bank lines tab
    'bank', case when v_status = 'unmatched' and app.user_runs_finance(p_by) then coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'posted_on', l.posted_on, 'amount_cents', l.amount_cents, 'description', l.description) order by l.posted_on)
       from bank_lines l where l.status = 'unmatched' and l.amount_cents > 0), '[]'::jsonb) else '[]'::jsonb end,
    -- Airwallex payments no booking knows (5730): linked with Record card payment on the booking
    'airwallex', case when v_status = 'unmatched' and app.user_runs_finance(p_by) then coalesce((select jsonb_agg(jsonb_build_object('task_id', t.id, 'title', t.title, 'detail', t.detail, 'created_at', t.created_at,
         'intent_id', substring(t.dedupe_key from 'airwallex_untied:(.*)$'), 'booking', (select b.booking_number from bookings b where b.id = t.booking_id)) order by t.created_at)
       from tasks t where t.task_type = 'airwallex_untied' and t.status in ('open', 'in_progress', 'waiting')), '[]'::jsonb) else '[]'::jsonb end,
    'counts', jsonb_build_object(
      'manual', (select count(*) from money_received r where r.status = 'unmatched'),
      'manual_cents', (select coalesce(sum(r.amount_cents - r.matched_cents), 0) from money_received r where r.status = 'unmatched'),
      'bank', (select count(*) from bank_lines l where l.status = 'unmatched' and l.amount_cents > 0),
      'airwallex', (select count(*) from tasks t where t.task_type = 'airwallex_untied' and t.status in ('open', 'in_progress', 'waiting'))),
    'staff', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'name', u.full_name) order by u.full_name)
       from users u where app.is_staff(u.id) and u.full_name is not null and u.status = 'active'), '[]'::jsonb));
end $$;

-- the number the menus and the monthly sync (REQ-977) show
create or replace function app.money_in_unmatched_count() returns integer
language sql stable security definer set search_path = public, app, pg_temp as $$
  select ((select count(*) from money_received r where r.status = 'unmatched')
        + (select count(*) from bank_lines l where l.status = 'unmatched' and l.amount_cents > 0)
        + (select count(*) from tasks t where t.task_type = 'airwallex_untied' and t.status in ('open', 'in_progress', 'waiting')))::integer
$$;

-- ================================================================ 5. the door
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6460;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v jsonb := coalesce(p, '{}'::jsonb) - '_va';
begin
  if p_call in ('ops_do', 'admin_do', 'va_do') and p_name in ('money_in_record', 'money_in_match', 'money_in_set_aside') then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return case p_name when 'money_in_record' then app.money_in_record(p_user, v) when 'money_in_match' then app.money_in_match(p_user, v)
                       else app.money_in_set_aside(p_user, v) end;
  end if;
  if p_call in ('ops_read', 'admin_read', 'va_read') and p_name = 'money_in_unmatched' then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return app.money_in_unmatched(p_user, v);
  end if;
  return app.door_pre6460(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre6460(uuid, text, text, text, jsonb)'::regprocedure);

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'app'::regnamespace
            and p.proname in ('money_in_may', 'money_in_open', 'money_in_part_warnings', 'money_in_parts', 'money_in_apply', 'money_in_record', 'money_in_match',
                              'money_in_set_aside', 'money_in_unmatched', 'money_in_unmatched_count') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- join paths (99_r35sec indexes check)
create index if not exists money_received_proof_idx on money_received (proof_document_id) where proof_document_id is not null;
create index if not exists money_received_received_by_idx on money_received (received_by);
create index if not exists money_received_parts_payment_idx on money_received_parts (payment_id) where payment_id is not null;
create index if not exists money_received_parts_manual_idx on money_received_parts (manual_payment_id) where manual_payment_id is not null;
