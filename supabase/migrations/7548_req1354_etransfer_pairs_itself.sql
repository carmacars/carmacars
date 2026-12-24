-- 7548 (REQ-1354; Abbas Dec 24 2026 20:19 UTC: "You're supposed to pair all incoming e-transfers to bookings yourself. ...
-- make sure that in the future, every single time it gets done automatically", and 20:28 UTC: "We have a recurring problem with
-- recording e-transfers. Fix it. Don't make me have to go through this again."): an e-Transfer the bank deposited was only put
-- in front of a person, matching ran once on arrival, and nothing stopped one e-Transfer being recorded twice.
--   1. A deposited e-Transfer whose email is proven to be Interac's (DKIM checked by the website) and that points to exactly
--      one booking is recorded on it at once, split between the rental and the deposit. Each e-Transfer is its own payment.
--   2. The evidence: the booking number in its message, the renter's or a driver's name, the amount owed (the doubled or the
--      plain deposit too), the exact amount written in the booking's texts, a screenshot or a text around the time it was sent.
--   3. app.job_etransfer_pair, every minute: looks again as new texts arrive. A person gets a To do only after 10 minutes, with
--      the best guesses in it.
--   4. One e-Transfer is recorded once: a payment already recorded by hand settles its notice, Confirm received records nothing
--      a second time, and a hand payment is refused when that e-Transfer is already on a booking.
--   5. An e-Transfer payment with no bank email behind it after a day raises one Admin To do; a voided one goes back on the list.
-- SCHEMA_MARKER 7548.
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

-- ================================================================ 1. what a receipt keeps
alter table etransfer_receipts
  add column deposited boolean not null default false,
  add column sender_check text check (length(sender_check) <= 200),
  add column recorded_payment_ids uuid[] not null default '{}',
  add column not_on uuid[] not null default '{}';
comment on column etransfer_receipts.not_on is '7548 (REQ-1354): bookings where its payment was voided: never placed there again by itself.';
comment on column etransfer_receipts.deposited is '7548 (REQ-1354): Interac says the money was automatically deposited (it is in the account, nothing to accept).';
comment on column etransfer_receipts.sender_check is '7548 (REQ-1354): how the email was proven to be Interac''s, or why it was not.';
comment on column etransfer_receipts.recorded_payment_ids is '7548 (REQ-1354): the payments that are this e-Transfer. A payment belongs to one receipt.';
-- recorded without a Check e-Transfer report: its payments stand in for the report
alter table etransfer_receipts drop constraint etransfer_receipts_check1;
alter table etransfer_receipts add constraint etransfer_receipts_check1
  check (status not in ('matched', 'recorded') or (booking_id is not null and (report_id is not null or (status = 'recorded' and recorded_payment_ids <> '{}'))));
update etransfer_receipts r set recorded_payment_ids = e.payment_ids
  from etransfer_reports e where e.id = r.report_id and r.status = 'recorded' and e.payment_ids <> '{}'
   and not exists (select 1 from etransfer_receipts x where x.report_id = r.report_id and x.status = 'recorded' and x.id <> r.id
                     and (x.id = e.receipt_id or (r.id <> e.receipt_id and x.created_at < r.created_at)));

-- ================================================================ 2. small readers
-- the bank reference inside a payment's reference: "CA1x (deposit)", "CA1x (part 2)" and "CA1x (credit from CC-1)" are CA1x
create function app.etransfer_ref(p text) returns text language sql immutable set search_path = public, app, pg_temp as $$
  select nullif(lower(btrim(split_part(coalesce(p, ''), ' (', 1))), '')
$$;
-- looks like a reference the bank gave: 8 or more letters and digits, both kinds
create function app.etransfer_ref_real(p text) returns boolean language sql immutable set search_path = public, app, pg_temp as $$
  select coalesce(app.etransfer_ref(p) ~ '^[a-z0-9]{8,}$' and app.etransfer_ref(p) ~ '[a-z]' and app.etransfer_ref(p) ~ '[0-9]', false)
$$;
-- a pattern that finds this exact amount in a text: 1440.41 and 1,440.41; whole dollars only with a $ beside them or as 500.00
create function app.amount_pattern(p_cents bigint) returns text language sql immutable set search_path = public, app, pg_temp as $$
  select case when p_cents % 100 <> 0 then format('(^|[^0-9.,])(%s|%s)\.%s([^0-9]|$)', d, c, r)
              else format('(\$ ?(%s|%s)(\.00)?([^0-9.,]|[.,]([^0-9]|$)|$))|((^|[^0-9.,])(%s|%s)(\.00([^0-9]|$)| ?\$))', d, c, d, c) end
    from (select (p_cents / 100)::text d, to_char(p_cents / 100, 'FM999,999,990') c, lpad((p_cents % 100)::text, 2, '0') r) x
$$;

-- the payments that are this e-Transfer already: its bank reference on a payment (any booking), or a payment written by hand
-- on that booking, the same amount within days, that belongs to no other e-Transfer
create function app.etransfer_recorded_as(p_receipt uuid, p_booking uuid default null) returns uuid[]
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  r etransfer_receipts;
  v uuid[];
  v_day date;
begin
  select * into r from etransfer_receipts where id = p_receipt;
  if r.bank_reference is not null then
    select array_agg(m.payment_id) into v from manual_payments m where m.voided_at is null and app.etransfer_ref(m.reference) = app.etransfer_ref(r.bank_reference);
    if v is not null then return v; end if;
  end if;
  if p_booking is null then return '{}'; end if;
  v_day := (coalesce(r.sent_at, r.created_at) at time zone 'America/Toronto')::date;
  with free as (
    select m.payment_id, m.amount_cents, m.received_on, m.recorded_at from manual_payments m
     where m.booking_id = p_booking and m.method = 'e_transfer' and m.voided_at is null and m.received_on between v_day - 1 and v_day + 3
       -- a real bank reference that is not this one is another e-Transfer
       and not (app.etransfer_ref_real(m.reference) and r.bank_reference is not null)
       and not exists (select 1 from etransfer_receipts x where x.id <> r.id
                         and (m.payment_id = any (x.recorded_payment_ids) or app.etransfer_ref(x.bank_reference) = app.etransfer_ref(m.reference)))
       -- another e-Transfer of this amount, not settled yet, arrived closer to when it was written down
       and not exists (select 1 from etransfer_receipts x where x.id <> r.id and x.amount_cents = r.amount_cents and x.recorded_payment_ids = '{}'
                         and (x.booking_id = p_booking or app.etransfer_ref(x.sender_name) is not distinct from app.etransfer_ref(r.sender_name))
                         and abs(extract(epoch from m.recorded_at - coalesce(x.sent_at, x.created_at))) < abs(extract(epoch from m.recorded_at - coalesce(r.sent_at, r.created_at))))),
  fits as (
    select array_agg(payment_id) ids, max(recorded_at) at, 1 ord from free group by received_on having sum(amount_cents) = r.amount_cents
    union all
    select array[payment_id], recorded_at, 2 from free where amount_cents = r.amount_cents)
  select ids into v from fits order by ord, abs(extract(epoch from at - coalesce(r.sent_at, r.created_at))) limit 1;
  return coalesce(v, '{}');
end $$;

-- ================================================================ 3. the bookings an e-Transfer may be for, with the evidence
create function app.etransfer_candidates(p_receipt uuid)
returns table (booking_id uuid, booking_number text, status text, by_number boolean, name_full boolean, name_part boolean, rent bigint, dep bigint, tip bigint,
               covers text, dep_part bigint, fits boolean, quoted boolean, timing boolean, live boolean, refused boolean, why text)
language sql stable security definer set search_path = public, app, pg_temp as $$
  with r as materialized (
    select e.*, coalesce(e.sent_at, e.created_at) at, app.name_words(e.sender_name) words, app.amount_pattern(e.amount_cents) pat,
           'CC-' || substring(upper(coalesce(e.memo, '')) from 'CC[^0-9A-Z]{0,2}([0-9]{4,7})') num
      from etransfer_receipts e where e.id = p_receipt),
  b as materialized (
    select x.id, x.booking_number, x.status::text status, x.renter_id, x.deposit_cents, x.booking_type,
           o.rent,
           -- a car already back takes only what is still open on its rental
           x.status in ('pending_payment', 'confirmed', 'on_rent') or (x.status = 'returned' and o.rent > 0) live,
           -- what the deposit still needs by e-Transfer, whichever way it was going to be paid
           case when coalesce(x.deposit_cents, 0) <= 0 or x.status in ('returned', 'expired') then 0
                when d.id is null or d.status in ('pending', 'failed') then app.deposit_for_method(x, 'e_transfer')
                when d.method = 'offline' and d.status = 'captured' then greatest(app.deposit_for_method(x, 'e_transfer') - d.amount_cents, 0) else 0 end dep,
           -- the plain deposit, when staff agreed to it instead of the doubled one
           case when x.status not in ('returned', 'expired') and (d.id is null or d.status in ('pending', 'failed')) then coalesce(x.deposit_cents, 0) else 0 end dep1,
           coalesce((select t.amount_cents from app.tip_pledged(x.id) t where t.method = 'e_transfer'), 0) tip,
           concat_ws(' ', rr.legal_name, u.full_name) names, rr.legal_name, u.full_name
      from bookings x
      join renters rr on rr.id = x.renter_id
      left join users u on u.id = rr.user_id
      left join deposits d on d.booking_id = x.id
      -- open on the rental and fees, as Finance's own split reads it (5256): a weekly renter pays while on rent
      cross join lateral (select case when coalesce(x.rental_pay_method, 'card') in ('card', 'e_transfer') and x.status <> 'expired'
                                      then greatest(app.booking_part_open(x.id, 'rental') + app.booking_part_open(x.id, 'fees'), 0) else 0 end rent) o
     where x.booking_type <> 'owner' and not coalesce(x.is_placeholder, false)
       and (x.status in ('pending_payment', 'confirmed', 'on_rent') or (x.status in ('returned', 'expired') and x.updated_at > now() - interval '14 days'))),
  e as materialized (
    select b.*, r.amount_cents amt, b.booking_number = r.num by_number,
           app.etransfer_names_close(r.sender_name, b.legal_name) or app.etransfer_names_close(r.sender_name, b.full_name)
             or exists (select 1 from booking_drivers bd where bd.booking_id = b.id and app.etransfer_names_close(r.sender_name, bd.full_name)) name_full,
           exists (select 1 from unnest(r.words) w where length(w) >= 3
                     and (w = any (app.name_words(b.names)) or exists (select 1 from booking_drivers bd where bd.booking_id = b.id and w = any (app.name_words(bd.full_name))))) name_part,
           exists (select 1 from phone_activity a where (a.booking_id = b.id or (a.booking_id is null and a.renter_id = b.renter_id)) and a.kind = 'text'
                     and a.started_at between r.at - interval '72 hours' and r.at + interval '24 hours' and a.body ~ r.pat) quoted,
           exists (select 1 from phone_activity a where (a.booking_id = b.id or (a.booking_id is null and a.renter_id = b.renter_id)) and a.kind = 'text' and a.direction = 'in'
                     and a.started_at between r.at - interval '30 minutes' and r.at + interval '30 minutes'
                     and (jsonb_array_length(coalesce(a.media, '[]'::jsonb)) > 0 or a.body ~* 'e.?transfer|\m(sent|send|sending|paid|deposit|interac|transferred|payment|envoy\w*)\M')) timing,
           -- Finance sent it back from this booking, or its payment there was voided: never placed there again by itself
           b.id = any (r.not_on) or exists (select 1 from etransfer_reports q where q.booking_id = b.id and q.status = 'declined' and q.receipt_id = r.id)
             or (r.bank_reference is not null and exists (select 1 from manual_payments m where m.booking_id = b.id and m.voided_at is not null
                                                            and app.etransfer_ref(m.reference) = app.etransfer_ref(r.bank_reference))) refused
      from b cross join r),
  s as (
    select e.*, c.covers, c.dep_part, c.fits from e cross join lateral (
      select * from (values
        (1, e.rent > 0 and e.amt = e.rent, 'rental', 0::bigint, true),
        (2, e.dep > 0 and e.amt in (e.dep, e.dep1), 'deposit', e.amt, true),
        (3, e.rent > 0 and e.dep > 0 and e.amt = e.rent + e.dep, 'both', e.dep, true),
        (4, e.rent > 0 and e.dep > 0 and e.dep1 > 0 and e.amt = e.rent + e.dep1, 'both', e.dep1, true),
        (5, e.rent > 0 and e.tip > 0 and e.amt = e.rent + e.tip, 'rental', 0::bigint, true),
        (6, e.rent > 0 and e.dep > 0 and e.tip > 0 and e.amt = e.rent + e.dep + e.tip, 'both', e.dep, true),
        -- part of what is owed: the rental first, the rest to the deposit
        (7, e.rent > 0 and e.amt < e.rent, 'rental', 0::bigint, false),
        (8, e.rent > 0 and e.amt > e.rent and e.amt < e.rent + e.dep, 'both', e.amt - e.rent, false),
        (9, e.rent = 0 and e.amt < e.dep, 'deposit', e.amt, false),
        (10, true, null, 0::bigint, false)) v (n, hit, covers, dep_part, fits)
      where v.hit order by v.n limit 1) c)
  select s.id, s.booking_number, s.status, coalesce(s.by_number, false), coalesce(s.name_full, false), coalesce(s.name_part, false), s.rent, s.dep,
         case when s.tip > 0 and s.amt in (s.rent + s.tip, s.rent + s.dep + s.tip) and s.fits and s.amt > s.rent + s.dep_part then s.tip else 0 end,
         s.covers, s.dep_part, s.fits, s.quoted, s.timing, s.live, s.refused,
         concat_ws(', ', case when s.by_number then 'its number is in the message' end,
           case when s.name_full then 'the sender has the renter''s or a driver''s name' when s.name_part then 'the sender shares a name with the renter' end,
           case when s.fits then 'the amount is what is owed' end, case when s.quoted then 'the exact amount is in its texts' end,
           case when s.timing then 'the renter texted about it around when it was sent' end)
    from s
   where s.by_number or s.name_full or s.quoted or s.fits or s.name_part or s.timing
$$;

-- the sender is someone we know who is not that booking's renter: an owner, a partner, or another renter
create function app.etransfer_sender_known(p_name text, p_booking uuid default null) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select w from (
    select 'the owner ' || o.legal_name w, 1 n from owners o
     where app.etransfer_names_close(p_name, o.legal_name) or app.etransfer_names_close(p_name, o.corporation_name) or app.etransfer_names_close(p_name, concat_ws(' ', o.first_name, o.last_name))
    union all
    select 'the partner ' || p.business_name, 2 from partners p
     where app.etransfer_names_close(p_name, p.business_name) or app.etransfer_names_close(p_name, p.legal_name) or app.etransfer_names_close(p_name, p.contact_name)
    union all
    select 'the renter ' || rr.legal_name, 3 from renters rr
     where p_booking is not null and rr.merged_into is null and app.etransfer_names_close(p_name, rr.legal_name)
       and rr.id <> (select b.renter_id from bookings b where b.id = p_booking)
       and not exists (select 1 from bookings b join renters r2 on r2.id = b.renter_id where b.id = p_booking and app.etransfer_names_close(p_name, r2.legal_name))) x
  order by n limit 1
$$;

-- ================================================================ 4. settle one e-Transfer
create function app.etransfer_settle(p_receipt uuid, p_booking uuid, p_payments uuid[], p_how text, p_report uuid default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r etransfer_receipts; v_num text; t record;
begin
  select booking_number into v_num from bookings where id = p_booking;
  update etransfer_receipts set status = 'recorded', booking_id = p_booking, report_id = coalesce(p_report, report_id), recorded_payment_ids = p_payments, match_how = left(p_how, 300)
   where id = p_receipt returning * into r;
  update tasks set status = 'done', completed_at = now(), completion_note = left('Closed by the site: recorded on ' || v_num, 500), wake_at = null
   where id = any (r.todo_task_ids) and status in ('open', 'in_progress', 'waiting');
  -- the Interac text of the same e-Transfer
  for t in select e.id, e.todo_task_ids from etransfer_receipts e where e.source = 'quo_sms' and e.status = 'unmatched' and r.source = 'bank_email' and e.amount_cents = r.amount_cents
              and abs(extract(epoch from coalesce(e.sent_at, e.created_at) - coalesce(r.sent_at, r.created_at))) < 3600
              order by abs(extract(epoch from coalesce(e.sent_at, e.created_at) - coalesce(r.sent_at, r.created_at))) limit 1 loop
    update etransfer_receipts set status = 'ignored', ignore_reason = 'The text of the same e-Transfer as ' || r.receipt_number where id = t.id;
    update tasks set status = 'done', completed_at = now(), completion_note = 'Closed by the site: the same e-Transfer as ' || r.receipt_number, wake_at = null
     where id = any (t.todo_task_ids) and status in ('open', 'in_progress', 'waiting');
  end loop;
  return jsonb_build_object('ok', true, 'id', r.id, 'receipt_number', r.receipt_number, 'status', 'recorded', 'booking_number', v_num, 'payment_ids', to_jsonb(p_payments));
end $$;

-- the money itself: the booking's own payment path (its receipt, its confirmation), as the Admin account, never Finance's report
create function app.etransfer_auto_record(p_receipt uuid, p_booking uuid, p_covers text, p_dep bigint, p_tip bigint, p_how text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r etransfer_receipts;
  b bookings;
  o etransfer_reports;
  d deposits;
  v_by uuid := app.system_admin();
  v_ref text;
  v_on date;
  v_note text;
  v_rent bigint;
  v_ids uuid[];
  v_res jsonb;
  v_status text;
  v_known bigint;
begin
  select * into r from etransfer_receipts where id = p_receipt for update;
  if r.status <> 'unmatched' then raise exception 'e-Transfer % is already %', r.receipt_number, r.status using errcode = '23514'; end if;
  if v_by is null then raise exception 'No Admin account to record it with' using errcode = '23514'; end if;
  select * into b from bookings where id = p_booking for update;
  -- someone recorded it, or the booking changed, while this waited for the booking: nothing now, looked at again in a minute
  if app.etransfer_recorded_as(r.id, b.id) <> '{}' or not exists (select 1 from app.etransfer_candidates(r.id) k where k.booking_id = b.id and k.live and not k.refused
       and k.covers = p_covers and k.dep_part = p_dep and k.tip = p_tip) then return null; end if;
  select * into o from etransfer_reports where booking_id = b.id and status = 'open' for update;
  v_ref := left(coalesce(r.bank_reference, r.receipt_number), 90);
  v_on := least((coalesce(r.sent_at, r.created_at) at time zone 'America/Toronto')::date, app.today());
  v_note := left(format('e-Transfer from %s (%s), recorded by the site from the bank''s email: %s', coalesce(r.sender_name, 'the sender'), r.receipt_number, p_how), 500);
  v_rent := r.amount_cents - p_dep - p_tip;
  -- 'on': the guard on hand payments lets it through, and a rep's open report is closed below, not by the insert
  perform set_config('app.etransfer_deciding', 'on', true);
  if v_rent > 0 then
    v_res := app.record_booking_payment(v_by, jsonb_build_object('booking', b.id, 'covers', 'both', 'method', 'e_transfer', 'amount_cents', v_rent, 'reference', v_ref, 'received_on', v_on, 'note', v_note));
    if coalesce((v_res ->> 'repeat')::boolean, false) then raise exception 'The reference % is already on %', v_ref, b.booking_number using errcode = '23505'; end if;
  end if;
  if p_dep > 0 then
    v_res := app.record_booking_payment(v_by, jsonb_build_object('booking', b.id, 'covers', 'deposit', 'method', 'e_transfer', 'amount_cents', p_dep,
      'reference', v_ref || case when v_rent > 0 then ' (deposit)' else '' end, 'received_on', v_on, 'note', v_note));
    if coalesce((v_res ->> 'repeat')::boolean, false) then raise exception 'The reference % is already on %', v_ref, b.booking_number using errcode = '23505'; end if;
  end if;
  if p_tip > 0 then perform app.tip_pledge_settle((app.tip_pledged(b.id)).id, v_by, 'e_transfer', p_tip, v_ref || ' (tip)', v_on); end if;
  perform set_config('app.etransfer_deciding', '', true);
  select array_agg(m.payment_id) into v_ids from manual_payments m where m.booking_id = b.id and m.voided_at is null and app.etransfer_ref(m.reference) = app.etransfer_ref(v_ref);
  if (select coalesce(sum(m.amount_cents), 0) from manual_payments m where m.payment_id = any (v_ids)) <> r.amount_cents then
    raise exception 'The parts recorded are not the e-Transfer''s amount' using errcode = '23514';
  end if;
  -- a report of less than this e-Transfer, with money still owed, is about another one: left open
  if r.amount_cents > o.amount_cents and exists (select 1 from app.etransfer_candidates(r.id) k where k.booking_id = b.id and k.rent + k.dep > 0) then o := null; end if;
  v_res := app.etransfer_settle(r.id, b.id, v_ids, 'Recorded by the site: ' || p_how, o.id);
  -- a report was waiting for Finance: closed once its whole amount is recorded, else it says what already is
  if o.id is not null then
    select coalesce(sum(e.amount_cents), 0) into v_known from etransfer_receipts e where e.report_id = o.id and e.status = 'recorded';
    if v_known >= o.amount_cents then
      update etransfer_reports set status = 'confirmed', decided_by = v_by, decided_at = now(), reference = v_ref, receipt_id = coalesce(receipt_id, r.id),
             payment_ids = (select array_agg(p) from etransfer_receipts e, unnest(e.recorded_payment_ids) p where e.report_id = o.id and e.status = 'recorded')
       where id = o.id returning * into o;
      update manual_payments set proof_document_id = o.proof_document_id where payment_id = any (v_ids) and proof_document_id is null;
      -- a notice already matched to that report (the Interac text) is the same e-Transfer
      update etransfer_receipts set status = 'ignored', ignore_reason = 'The same e-Transfer as ' || r.receipt_number where report_id = o.id and status = 'matched' and amount_cents = r.amount_cents;
      perform app.etransfer_close_todos(o, v_by, 'Recorded by the site from the bank''s email');
      if o.reported_by is not null and (app.user_is_staff(o.reported_by) or app.user_is_admin(o.reported_by)) then
        perform app.ntf_emit('staff_etransfer_confirmed', 'booking', b.id, o.id::text || ':confirmed',
          jsonb_build_object('booking_id', b.id, 'report_id', o.id, 'staff_id', o.reported_by, 'etransfer_amount', app.fmt_money(o.amount_cents), 'etransfer_covers', app.etransfer_covers_words(o.covers),
            'etransfer_number', o.report_number, 'decided_by_name', 'the site', 'booking_status', initcap(replace((select status::text from bookings where id = b.id), '_', ' '))));
      end if;
    else
      update etransfer_reports set note = left(concat_ws('. ', format('%s of it is recorded (%s)', app.fmt_money(r.amount_cents), r.receipt_number), note), 500) where id = o.id;
    end if;
  end if;
  if (app.etransfer_owed(b.id) ->> 'total_cents')::bigint <= 0 then
    update etransfer_requests set status = 'paid', closed_at = now() where booking_id = b.id and status = 'open';
  end if;
  select status::text into v_status from bookings where id = b.id;
  perform app.log_booking_event(b.id, 'adjusted', v_status, v_status, b.current_offer_version,
    format('The bank''s email shows an e-Transfer of %s from %s (%s): recorded by the site. %s', app.fmt_money(r.amount_cents), coalesce(r.sender_name, 'the sender'), r.receipt_number, p_how),
    null, 'system', jsonb_build_object('etransfer_receipt_id', r.id, 'payment_ids', to_jsonb(v_ids)));
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (v_by, 'etransfer_auto_record', 'etransfer_receipts', r.id::text, jsonb_build_object('booking_id', b.id, 'amount_cents', r.amount_cents, 'covers', p_covers,
          'deposit_cents', p_dep, 'tip_cents', p_tip, 'how', p_how, 'payment_ids', to_jsonb(v_ids)));
  -- paid in full, yet not confirmed (the car went, the offer changed): a person decides
  if v_status = 'pending_payment' and app.booking_part_open(b.id, 'rental') + app.booking_part_open(b.id, 'fees') = 0 then
    perform app.raise_task(p_type => 'etransfer_check', p_title => format('Paid but not confirmed: %s', b.booking_number),
      p_detail => format('%s arrived by e-Transfer and is recorded, but the booking could not be confirmed: %s.', app.fmt_money(r.amount_cents),
                         coalesce(app.confirm_offline_booking(v_by, b.id, false) ->> 'reason', 'unknown')),
      p_booking => b.id, p_priority => 'urgent', p_dedupe => 'etransfer_unconfirmed:' || b.id, p_queue => 'admin');
  end if;
  -- the plain deposit was sent instead of the doubled one: the renter is not chased; an Admin waives the difference or not
  select * into d from deposits where booking_id = b.id;
  if p_dep > 0 and d.status = 'captured' and d.amount_cents >= b.deposit_cents * 0.9 and d.amount_cents < app.deposit_for_method(b, 'e_transfer') then
    perform app.raise_task(p_type => 'etransfer_check', p_title => format('Deposit below the e-Transfer rule: %s', b.booking_number),
      p_detail => format('%s of the %s deposit by e-Transfer is in. If staff agreed to this amount, waive the other %s on the booking''s Money tab. The renter was not told anything is owed.',
        app.fmt_money(d.amount_cents), app.fmt_money(app.deposit_for_method(b, 'e_transfer')), app.fmt_money(app.deposit_for_method(b, 'e_transfer') - d.amount_cents)),
      p_booking => b.id, p_dedupe => 'etransfer_deposit_short:' || b.id, p_queue => 'admin');
  end if;
  return v_res;
end $$;

-- one e-Transfer, looked at once: settled, recorded, put in front of Finance (p_attach), or null (nothing certain)
create function app.etransfer_pair(p_receipt uuid, p_attach boolean default false) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r etransfer_receipts;
  m manual_payments;
  c record;
  v_ids uuid[];
  v_c jsonb;
  v_fit integer;
  v_sum bigint;
  v_known text;
begin
  select * into r from etransfer_receipts where id = p_receipt for update;
  if r.id is null or r.status <> 'unmatched' then return null; end if;
  -- 1. recorded already: its bank reference is on a payment
  v_ids := app.etransfer_recorded_as(r.id);
  if v_ids <> '{}' then
    select * into m from manual_payments where payment_id = v_ids[1];
    select coalesce(sum(x.amount_cents), 0) into v_sum from manual_payments x where x.payment_id = any (v_ids);
    -- only a part was written down: the rest is a person's (the job asks after 10 minutes)
    if v_sum < r.amount_cents then
      return jsonb_build_object('ok', true, 'id', r.id, 'receipt_number', r.receipt_number, 'status', 'unmatched', 'why',
        format('Only %s of it is recorded, on %s: record the other %s with its reference', app.fmt_money(v_sum),
               coalesce((select b.booking_number from bookings b where b.id = m.booking_id), 'an owner invoice'), app.fmt_money(r.amount_cents - v_sum)));
    end if;
    if m.booking_id is not null then return app.etransfer_settle(r.id, m.booking_id, v_ids, 'Already recorded: its bank reference is on the booking''s payment'); end if;
    update etransfer_receipts set status = 'ignored', recorded_payment_ids = v_ids, ignore_reason = 'Already recorded on an owner invoice' where id = r.id;
    update tasks set status = 'done', completed_at = now(), completion_note = 'Closed by the site: already recorded on an owner invoice', wake_at = null
     where id = any (r.todo_task_ids) and status in ('open', 'in_progress', 'waiting');
    return jsonb_build_object('ok', true, 'id', r.id, 'receipt_number', r.receipt_number, 'status', 'ignored');
  end if;
  -- the Interac text of an e-Transfer whose email is settled
  if r.source = 'quo_sms' and exists (select 1 from etransfer_receipts e where e.source = 'bank_email' and e.amount_cents = r.amount_cents and e.status = 'recorded'
       and abs(extract(epoch from coalesce(e.sent_at, e.created_at) - coalesce(r.sent_at, r.created_at))) < 3600
       and not exists (select 1 from etransfer_receipts q where q.source = 'quo_sms' and q.ignore_reason like '%same e-Transfer as ' || e.receipt_number)) then
    update etransfer_receipts x set status = 'ignored', ignore_reason = 'The text of the same e-Transfer as ' || (select e.receipt_number from etransfer_receipts e
        where e.source = 'bank_email' and e.amount_cents = r.amount_cents and e.status = 'recorded'
          and not exists (select 1 from etransfer_receipts q where q.source = 'quo_sms' and q.ignore_reason like '%same e-Transfer as ' || e.receipt_number)
        order by abs(extract(epoch from coalesce(e.sent_at, e.created_at) - coalesce(r.sent_at, r.created_at))) limit 1)
     where x.id = r.id;
    return jsonb_build_object('ok', true, 'id', r.id, 'receipt_number', r.receipt_number, 'status', 'ignored');
  end if;
  select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_c from app.etransfer_candidates(r.id) x;
  -- 2. written by hand on the booking it points to, without its reference
  select count(*), min(q.booking_id::text)::uuid as booking_id into c from (
    select k.booking_id from jsonb_to_recordset(v_c) as k (booking_id uuid, by_number boolean, name_full boolean, name_part boolean, rent bigint, covers text, dep_part bigint, tip bigint, fits boolean, quoted boolean, timing boolean, live boolean, refused boolean, why text)
     -- a shared first name or the timing alone is not enough: it could be another renter's money. The number in its message wins
     where (k.by_number or (v_c @> '[{"by_number": true}]') is false and (k.name_full or (k.quoted and (k.name_part or k.timing or r.amount_cents % 100 <> 0))))
       and app.etransfer_recorded_as(r.id, k.booking_id) <> '{}') q;
  if c.count = 1 then
    return app.etransfer_settle(r.id, c.booking_id, app.etransfer_recorded_as(r.id, c.booking_id), 'Already recorded by hand on the booking: the same amount and day');
  elsif c.count > 1 then return null; end if;
  -- 3. certain: exactly one booking
  select count(*) into v_fit from jsonb_array_elements(v_c) k where (k ->> 'fits')::boolean and (k ->> 'live')::boolean;
  with k as (
    select x.*, case when x.by_number then 1 when x.name_full then 2 else 3 end tier from jsonb_to_recordset(v_c) as x (booking_id uuid, by_number boolean, name_full boolean, name_part boolean, rent bigint, covers text, dep_part bigint, tip bigint, fits boolean, quoted boolean, timing boolean, live boolean, refused boolean, why text)
     where x.live and x.covers is not null and not x.refused
       and (x.by_number
            or (x.name_full and (x.fits or x.quoted or x.timing or x.rent > 0))
            or (x.quoted and (x.timing or x.name_part or (x.fits and v_fit = 1) or r.amount_cents % 100 <> 0))
            or (x.timing and x.fits and v_fit = 1))),
  t as (select * from k where tier = (select min(tier) from k)),
  f as (select * from t where t.fits or not exists (select 1 from t t2 where t2.fits))
  select f.*, count(*) over () n into c from f limit 1;
  if c.n = 1 then
    if not c.by_number and not c.name_full then v_known := app.etransfer_sender_known(r.sender_name, c.booking_id); end if;
    if v_known is null then
      if r.source = 'bank_email' and r.verified and r.deposited then
        begin
          return app.etransfer_auto_record(r.id, c.booking_id, c.covers, c.dep_part, c.tip, c.why);
        exception when others then
          perform set_config('app.etransfer_deciding', '', true);
          update etransfer_receipts set match_how = left('Could not be recorded by itself (' || sqlerrm || '): ' || c.why, 300) where id = r.id;
          p_attach := true;
        end;
      end if;
      if p_attach then return app.etransfer_receipt_attach(r.id, c.booking_id, null, c.why, c.covers); end if;
    end if;
  end if;
  return null;
end $$;

-- the best guesses for the person who gets the To do
create function app.etransfer_guess(p_receipt uuid) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select concat_ws('. ',
    (select 'Best guess: ' || string_agg(g.t, '; ') from (
       select format('%s (%s%s)', k.booking_number, case when k.live then '' else k.status || ', ' end, k.why) t from app.etransfer_candidates(p_receipt) k
        where k.by_number or k.name_full or k.quoted or k.name_part or (k.fits and k.timing) or (k.fits and k.live)
        order by k.by_number desc, k.name_full desc, k.quoted desc, (k.fits and (k.name_part or k.timing)) desc, k.live desc, k.fits desc, k.booking_number desc limit 3) g),
    (select 'The sender''s name is ' || app.etransfer_sender_known(r.sender_name) from etransfer_receipts r where r.id = p_receipt and app.etransfer_sender_known(r.sender_name) is not null))
$$;

-- ================================================================ 5. on arrival, and when nothing was found
do $$
declare
  d text := pg_get_functiondef('app.etransfer_receive(jsonb)'::regprocedure);
  procedure_ok boolean;
  a1 text := 'bank_reference, sent_at, verified)';
  a2 text := $a$coalesce((p ->> 'verified')::boolean, false))$a$;
  a3 text := '-- 1. the booking number in the e-Transfer message (what the request asks the renter to write)';
begin
  procedure_ok := (length(d) - length(replace(d, a1, ''))) / length(a1) = 1 and (length(d) - length(replace(d, a2, ''))) / length(a2) = 1 and (length(d) - length(replace(d, a3, ''))) / length(a3) = 1;
  if not procedure_ok then raise exception '7548: app.etransfer_receive is not as expected'; end if;
  d := replace(d, a1, 'bank_reference, sent_at, verified, deposited, sender_check)');
  d := replace(d, a2, $b$coalesce((p ->> 'verified')::boolean, false), coalesce((p ->> 'deposited')::boolean, false), left(nullif(btrim(coalesce(p ->> 'sender_check', '')), ''), 200))$b$);
  d := replace(d, a3, $b$-- 0. 7548 (REQ-1354): already recorded, or certain enough to record now
  declare v_pair jsonb := app.etransfer_pair(r.id); begin if v_pair is not null then return v_pair; end if; end;
  $b$ || a3);
  execute d;
end $$;

alter function app.etransfer_receipt_unmatched(uuid, text) rename to etransfer_receipt_unmatched_pre7548;
create function app.etransfer_receipt_unmatched(p_receipt uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r etransfer_receipts;
  v jsonb;
  v_guess text;
begin
  select * into r from etransfer_receipts where id = p_receipt for update;
  if r.id is null or r.status <> 'unmatched' or r.booking_id is not null or p_reason not like 'No booking number in its message%' then
    return app.etransfer_receipt_unmatched_pre7548(p_receipt, p_reason);
  end if;
  -- a text or a screenshot often comes minutes after the money: the job looks every minute, a person is asked after 10
  if r.source = 'bank_email' and r.verified and r.deposited and r.todo_task_ids = '{}' and r.created_at > now() - interval '10 minutes'
     and p_reason not like '%certainly belongs to' then
    update etransfer_receipts set match_how = 'Looking for its booking' where id = r.id;
    return jsonb_build_object('ok', true, 'id', r.id, 'receipt_number', r.receipt_number, 'status', 'unmatched', 'why', 'Looking for its booking');
  end if;
  v := app.etransfer_receipt_unmatched_pre7548(p_receipt, p_reason);
  -- the older rules found a booking, or a person was asked: they get the best guess as well
  if v ->> 'status' = 'unmatched' then
    v_guess := app.etransfer_guess(p_receipt);
    if v_guess <> '' then
      update tasks set detail = left(detail || ' ' || v_guess || '.', 2000) where id in (select unnest(todo_task_ids) from etransfer_receipts where id = p_receipt) and status = 'open' and detail not like '%' || v_guess || '%';
    end if;
  end if;
  return v;
end $$;
select pg_temp.copy_grants('app.etransfer_receipt_unmatched(uuid, text)'::regprocedure, 'app.etransfer_receipt_unmatched_pre7548(uuid, text)'::regprocedure);

-- ================================================================ 6. one e-Transfer, one record
-- Confirm received: a receipt whose money is on the booking already closes the report and records nothing
alter function app.etransfer_decide(uuid, jsonb, text) rename to etransfer_decide_pre7548;
create function app.etransfer_decide(p_by uuid, p jsonb, p_aal text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  o etransfer_reports;
  e etransfer_receipts;
  m manual_payments;
  v jsonb;
  v_ids uuid[] := '{}';
  v_ref text := app.etransfer_ref(p ->> 'reference');
  v_num text;
begin
  o := app.etransfer_find(p);
  if o.id is not null and o.status = 'open' and app.user_runs_finance(p_by) and (o.reported_by is distinct from p_by or app.user_is_admin(p_by))
     and lower(btrim(coalesce(p ->> 'decision', ''))) in ('confirm', 'received', 'confirm_received', 'confirmed') then
    perform 1 from bookings where id = o.booking_id for update;
    select booking_number into v_num from bookings where id = o.booking_id;
    if exists (select 1 from etransfer_receipts x where x.report_id = o.id and x.status = 'recorded') then
      raise exception 'Part of this e-Transfer is already recorded from the bank''s email (%): send the report back, the rest is recorded by itself when it arrives',
        (select string_agg(x.receipt_number, ', ') from etransfer_receipts x where x.report_id = o.id and x.status = 'recorded') using errcode = '23505';
    end if;
    select * into e from etransfer_receipts x where x.report_id = o.id and x.status = 'matched' and x.amount_cents = o.amount_cents order by (x.id = o.receipt_id) desc nulls last, x.source limit 1;
    if e.id is not null then v_ids := app.etransfer_recorded_as(e.id, o.booking_id); end if;
    if v_ids = '{}' and app.etransfer_ref_real(p ->> 'reference') then
      select coalesce(array_agg(x.payment_id), '{}') into v_ids from manual_payments x where x.voided_at is null and app.etransfer_ref(x.reference) = v_ref;
    elsif v_ids = '{}' and e.id is null then
      -- reported after the site had recorded it, and no bank reference typed that says it is another one
      select x.recorded_payment_ids into v_ids from etransfer_receipts x where x.booking_id = o.booking_id and x.status = 'recorded' and x.report_id is null and x.recorded_payment_ids <> '{}'
         and x.amount_cents = o.amount_cents and coalesce(x.sent_at, x.created_at) between o.created_at - interval '4 days' and o.created_at + interval '1 day' order by x.created_at desc limit 1;
      v_ids := coalesce(v_ids, '{}');
    end if;
    if v_ids <> '{}' then
      select * into m from manual_payments x where x.payment_id = any (v_ids) order by (x.booking_id = o.booking_id) desc nulls last limit 1;
      if m.booking_id is distinct from o.booking_id then
        raise exception 'This e-Transfer is already recorded on %: send the report back with that reason',
          coalesce((select b.booking_number from bookings b where b.id = m.booking_id), 'an owner invoice') using errcode = '23505';
      end if;
      -- all of it is there: nothing more to record. Only a part: the usual path records the rest (its own repeat check)
      if (select sum(x.amount_cents) from manual_payments x where x.payment_id = any (v_ids) and x.booking_id = o.booking_id) >= o.amount_cents then
        update etransfer_reports set status = 'confirmed', decided_by = p_by, decided_at = now(), payment_ids = v_ids,
               reference = left(coalesce(nullif(btrim(p ->> 'reference'), ''), case when length(m.reference) between 3 and 120 then m.reference end, o.report_number), 120)
         where id = o.id returning * into o;
        update manual_payments set proof_document_id = o.proof_document_id where payment_id = any (v_ids) and proof_document_id is null;
        update etransfer_receipts x set status = 'recorded', recorded_payment_ids = case when x.id = e.id then v_ids else '{}' end where x.report_id = o.id and x.status = 'matched' and x.amount_cents = o.amount_cents;
        perform app.etransfer_close_todos(o, p_by, 'Already recorded on the booking: not recorded again');
        insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
        values (p_by, 'etransfer_confirm', 'etransfer_reports', o.id::text, jsonb_build_object('status', 'open'),
                jsonb_build_object('status', 'confirmed', 'how', 'already recorded on the booking', 'payment_ids', to_jsonb(v_ids)));
        return jsonb_build_object('ok', true, 'id', o.id, 'report_number', o.report_number, 'status', o.status, 'booking_number', v_num, 'payment_ids', to_jsonb(v_ids), 'already_recorded', true);
      end if;
    end if;
  end if;
  v := app.etransfer_decide_pre7548(p_by, p, p_aal);
  update etransfer_receipts x set recorded_payment_ids = q.payment_ids from etransfer_reports q
   where q.id = nullif(v ->> 'id', '')::uuid and q.status = 'confirmed' and x.report_id = q.id and x.status = 'recorded' and x.recorded_payment_ids = '{}'
     and x.id = coalesce(e.id, q.receipt_id);
  return v;
end $$;
select pg_temp.copy_grants('app.etransfer_decide(uuid, jsonb, text)'::regprocedure, 'app.etransfer_decide_pre7548(uuid, jsonb, text)'::regprocedure);

-- recorded by hand: never more than the bank's email shows, and never a second time under a made-up reference
alter function app.record_booking_payment(uuid, jsonb) rename to record_booking_payment_pre7548;
create function app.record_booking_payment(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  e etransfer_receipts;
  v_ref text := app.etransfer_ref(p ->> 'reference');
  v_amount bigint := nullif(p ->> 'amount_cents', '')::bigint;
  v_covers text := coalesce(nullif(p ->> 'covers', ''), 'rental');
  v_have bigint;
begin
  if coalesce(nullif(p ->> 'method', ''), 'e_transfer') = 'e_transfer' and coalesce(current_setting('app.payment_parts', true), '') = ''
     and coalesce(current_setting('app.etransfer_deciding', true), '') <> 'on' and v_ref is not null then
    select * into b from bookings where id::text = p ->> 'booking' or booking_number = upper(btrim(coalesce(p ->> 'booking', ''))) for update;
    select * into e from etransfer_receipts x where app.etransfer_ref(x.bank_reference) = v_ref order by x.source limit 1;
    if e.id is not null then
      select coalesce(sum(m.amount_cents), 0) into v_have from manual_payments m where m.voided_at is null and app.etransfer_ref(m.reference) = v_ref;
      -- the very same record again answers "already there" below, as before
      if v_have > 0 and v_have + coalesce(v_amount, 1) > e.amount_cents
         and not exists (select 1 from manual_payments m where m.booking_id = b.id and m.method = 'e_transfer' and m.voided_at is null and lower(m.reference) = lower(btrim(p ->> 'reference'))
                           and (v_covers <> 'deposit' or m.covers = 'deposit')) then
        raise exception 'The e-Transfer % is %, and % of it is already recorded on %', e.receipt_number, app.fmt_money(e.amount_cents), app.fmt_money(v_have),
          (select string_agg(distinct coalesce(x.booking_number, 'an owner invoice'), ', ') from manual_payments m left join bookings x on x.id = m.booking_id
            where m.voided_at is null and app.etransfer_ref(m.reference) = v_ref) using errcode = '23505';
      end if;
    elsif b.id is not null and not app.etransfer_ref_real(p ->> 'reference') then
      select * into e from etransfer_receipts x where x.booking_id = b.id and x.status = 'recorded' and x.amount_cents = v_amount
         and abs((coalesce(x.sent_at, x.created_at) at time zone 'America/Toronto')::date - coalesce(nullif(p ->> 'received_on', '')::date, app.today())) <= 1 limit 1;
      if e.id is not null then
        raise exception 'The e-Transfer of % on % is already recorded from the bank''s email (%). If this is another one, enter the reference number the bank gave it',
          app.fmt_money(v_amount), b.booking_number, e.receipt_number using errcode = '23505';
      end if;
    end if;
  end if;
  return app.record_booking_payment_pre7548(p_by, p);
end $$;
select pg_temp.copy_grants('app.record_booking_payment(uuid, jsonb)'::regprocedure, 'app.record_booking_payment_pre7548(uuid, jsonb)'::regprocedure);

-- ================================================================ 7. every minute
create function app.job_etransfer_pair(p_now timestamptz default now(), p_since timestamptz default '2026-12-25 05:00:00+00') returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r etransfer_receipts;
  m record;
  v jsonb;
  v_ids uuid[];
  v_slow boolean := extract(minute from p_now)::int % 10 = 0;
  n_done integer := 0;
  n_asked integer := 0;
  n_again integer := 0;
  n_watch integer := 0;
begin
  if not pg_try_advisory_xact_lock(hashtext('job_etransfer_pair')) then return jsonb_build_object('busy', true); end if;
  -- the first two hours every minute, then every 10 minutes for 21 days
  for r in select * from etransfer_receipts e where e.status = 'unmatched' and coalesce(e.sent_at, e.created_at) > p_now - interval '21 days'
             and (v_slow or e.created_at > p_now - interval '2 hours') order by coalesce(e.sent_at, e.created_at) loop
    begin
      v := app.etransfer_pair(r.id);
      if v ->> 'status' <> 'unmatched' then n_done := n_done + 1;
      elsif v is not null then
        if r.todo_task_ids = '{}' and r.created_at <= p_now - interval '10 minutes' then perform app.etransfer_receipt_unmatched(r.id, v ->> 'why'); n_asked := n_asked + 1; end if;
      elsif r.todo_task_ids = '{}' and r.created_at <= p_now - interval '10 minutes' then
        v := app.etransfer_pair(r.id, true);
        if v is null then perform app.etransfer_receipt_unmatched_ask(r.id); end if;
        n_asked := n_asked + 1;
      end if;
    exception when others then
      raise warning 'e-Transfer %: %', r.receipt_number, sqlstate;
    end;
  end loop;
  if v_slow then
    -- its payment was voided or moved: follow it, or back on the list
    for r in select * from etransfer_receipts e where e.status = 'recorded' and e.recorded_payment_ids <> '{}' and coalesce(e.sent_at, e.created_at) > p_now - interval '60 days'
               and not exists (select 1 from manual_payments x where x.payment_id = any (e.recorded_payment_ids) and x.voided_at is null) loop
      v_ids := app.etransfer_recorded_as(r.id, r.booking_id);
      if v_ids <> '{}' then
        update etransfer_receipts set recorded_payment_ids = v_ids, booking_id = coalesce((select x.booking_id from manual_payments x where x.payment_id = v_ids[1]), booking_id) where id = r.id;
      else
        update etransfer_receipts set status = 'unmatched', booking_id = null, report_id = null, recorded_payment_ids = '{}', not_on = array_append(not_on, r.booking_id) where id = r.id;
        perform app.etransfer_receipt_unmatched(r.id, format('Its payment on %s was voided', (select b.booking_number from bookings b where b.id = r.booking_id)));
        n_again := n_again + 1;
      end if;
    end loop;
    -- recorded as an e-Transfer, and a day later no bank email is behind it: a double record, or money that never came
    for m in select x.payment_id, x.amount_cents, x.received_on, b.id booking_id, b.booking_number from manual_payments x join bookings b on b.id = x.booking_id
              where x.method = 'e_transfer' and x.voided_at is null and x.covers <> 'tip' and x.recorded_at >= p_since and x.recorded_at between p_now - interval '21 days' and p_now - interval '24 hours'
                and not exists (select 1 from etransfer_receipts e where x.payment_id = any (e.recorded_payment_ids) or app.etransfer_ref(e.bank_reference) = app.etransfer_ref(x.reference))
                and not exists (select 1 from tasks t where t.dedupe_key = 'etransfer_no_email:' || x.payment_id) loop
      perform app.raise_task(p_type => 'etransfer_check', p_title => format('No bank email for an e-Transfer: %s on %s', app.fmt_money(m.amount_cents), m.booking_number),
        p_detail => format('%s was recorded by hand as an e-Transfer received %s, but no bank email of it arrived. Check it is not the same money recorded twice; if it is, void it on the booking''s Money tab.',
                           app.fmt_money(m.amount_cents), to_char(m.received_on, 'Mon DD')),
        p_booking => m.booking_id, p_dedupe => 'etransfer_no_email:' || m.payment_id, p_queue => 'admin');
      n_watch := n_watch + 1;
    end loop;
  end if;
  return jsonb_build_object('settled', n_done, 'asked', n_asked, 'put_back', n_again, 'no_email', n_watch);
end $$;
-- after 10 minutes with no booking found: the older rules, then a person
create function app.etransfer_receipt_unmatched_ask(p_receipt uuid) returns jsonb
language sql security definer set search_path = public, app, pg_temp as $$
  select app.etransfer_receipt_unmatched(p_receipt, 'No booking number in its message and no booking it certainly belongs to')
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure sig from pg_proc p where p.pronamespace = 'app'::regnamespace
            and p.proname in ('etransfer_ref', 'etransfer_ref_real', 'amount_pattern', 'etransfer_recorded_as', 'etransfer_candidates', 'etransfer_sender_known', 'etransfer_settle',
                              'etransfer_auto_record', 'etransfer_pair', 'etransfer_guess', 'job_etransfer_pair', 'etransfer_receipt_unmatched_ask') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise warning 'pg_cron is not in this database: the e-Transfer pairing job is not scheduled';
    return;
  end if;
  perform cron.schedule('carmacars-etransfer-pair', '* * * * *', $q$select app.job_etransfer_pair()$q$);
end $$;
