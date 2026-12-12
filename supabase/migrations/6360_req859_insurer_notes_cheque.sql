-- 6360 (REQ-859, the partner's edit 13, Dec 2): notes, one status list and cheque tracking on each insurance replacement.
--   * Notes: each rental has notes kept with their date and who wrote them, newest first (insurer_rental_notes).
--   * One status list, not two: Call back needed, Email sent, Still negotiating, Cheque mailed, Paid. "Cheque mailed"
--     replaces "Payment issued" of 5560 (the partner asked; the insurers pay by cheque): rentals set to Payment issued
--     become Cheque mailed, with their date and note.
--   * Cheque: mark it mailed with the date; when it arrives, mark it paid with the arrival date. That records the cheque
--     as a payment on the sent invoice (app.insurer_money, so the receipt to the adjuster and the Finance alert fire as for
--     any payment), and the status becomes Paid once the invoice is paid in full. Paid never closes the rental: closing
--     stays manual (REQ-601).
--   * The list can show only the rentals to call back (claim_status filter) and counts them.
-- Everything goes through app.insurer_rental_update (ops_do), so the checks are the ones of every edit: an Admin, Finance or
-- customer service for notes, status and the mailed date; Finance or an Admin for the arrival, because it records money in.
-- No applied migration is edited: functions are wrapped (_pre6360).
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

-- ================================================================ 1. the status list
do $$
declare c text;
begin
  for c in select conname from pg_constraint where conrelid = 'bookings'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%insurer_claim_status = ANY%' loop
    execute format('alter table bookings drop constraint %I', c);
  end loop;
end $$;
update bookings set insurer_claim_status = 'cheque_mailed' where insurer_claim_status = 'payment_issued';
alter table bookings
  add constraint bookings_insurer_claim_status_check check (insurer_claim_status in ('call_back', 'email_sent', 'negotiating', 'cheque_mailed', 'paid')),
  add column if not exists insurer_cheque_mailed_on date,
  add column if not exists insurer_cheque_arrived_on date;
comment on column bookings.insurer_claim_status is 'Where an insurance claim stands as staff set it (5560, REQ-605; 6360, REQ-859): call_back, email_sent, negotiating, cheque_mailed or paid. Null: not set. Paid never closes the rental.';
comment on column bookings.insurer_cheque_mailed_on is 'The day the insurer mailed its cheque (6360, REQ-859). Null: not mailed or not known.';
comment on column bookings.insurer_cheque_arrived_on is 'The day the cheque arrived (6360, REQ-859): set when it is marked paid.';

-- ================================================================ 2. notes
create table if not exists insurer_rental_notes (
  id         uuid primary key default gen_random_uuid(),
  booking_id uuid not null references bookings (id) on delete cascade,
  body       text not null check (char_length(btrim(body)) between 1 and 2000),
  created_by uuid references users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists insurer_rental_notes_booking_idx on insurer_rental_notes (booking_id, created_at desc);
create index if not exists insurer_rental_notes_created_by_idx on insurer_rental_notes (created_by);
comment on table insurer_rental_notes is 'Notes on an insurance replacement (6360, REQ-859): each with its date and who wrote it. Written only by app.insurer_rental_update (add_note).';
alter table insurer_rental_notes enable row level security;
create policy admin_all on insurer_rental_notes for all to authenticated using (app.is_admin()) with check (app.is_admin());
create trigger audit_insurer_rental_notes after insert or update or delete on insurer_rental_notes for each row execute function app.audit_row();
revoke all on insurer_rental_notes from public, anon, authenticated;
grant all on insurer_rental_notes to service_role;

-- ================================================================ 3. write: status, notes, cheque (insurer_rental_update)
-- p: as 5560, plus claim_status (call_back, email_sent, negotiating, cheque_mailed, paid; empty clears it) and claim_status_note;
-- add_note (text); cheque_mailed_on (date; empty clears it; sets the status Cheque mailed unless it is Paid);
-- cheque_arrived_on (date, not in the future; Finance or an Admin), with cheque_amount_cents (default: the balance) and
-- cheque_reference: records the cheque as a payment on the sent invoice and sets the status Paid once it is paid in full.
alter function app.insurer_rental_update(uuid, jsonb) rename to insurer_rental_update_pre6360;
create function app.insurer_rental_update(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  ii insurer_invoices;
  v_status text := nullif(btrim(coalesce(p ->> 'claim_status', '')), '');
  v_note text := nullif(btrim(coalesce(p ->> 'claim_status_note', '')), '');
  v_text text;
  v_day date;
  v_amount bigint;
  v_changed jsonb := '[]'::jsonb;
  v_out jsonb;
  v_rest jsonb := p - 'claim_status' - 'claim_status_note' - 'add_note' - 'cheque_mailed_on' - 'cheque_arrived_on' - 'cheque_amount_cents' - 'cheque_reference';
begin
  perform app.insurer_assert(p_by);
  b := app.insurer_booking(p ->> 'booking');
  if p ? 'claim_status' then
    if v_status is not null and v_status not in ('call_back', 'email_sent', 'negotiating', 'cheque_mailed', 'paid') then
      raise exception 'claim_status: call_back, email_sent, negotiating, cheque_mailed or paid (empty clears it)' using errcode = '22023';
    end if;
    if char_length(coalesce(v_note, '')) > 500 then raise exception 'The note: at most 500 characters' using errcode = '22023'; end if;
    update bookings set insurer_claim_status = v_status, insurer_claim_status_at = case when v_status is not null then now() end,
           insurer_claim_status_note = case when v_status is not null then v_note end
     where id = b.id;
    perform app.insurer_log(p_by, b.id, case when v_status is null then 'Claim status cleared'
      else 'Claim status: ' || case v_status when 'call_back' then 'call back needed' when 'email_sent' then 'email sent' when 'negotiating' then 'still negotiating with the insurer'
                                             when 'cheque_mailed' then 'cheque mailed' else 'paid' end || coalesce(': ' || v_note, '') end);
    v_changed := v_changed || to_jsonb('claim status'::text);
  end if;
  if p ? 'add_note' then
    v_text := nullif(btrim(coalesce(p ->> 'add_note', '')), '');
    if v_text is null then raise exception 'add_note: type the note' using errcode = '22023'; end if;
    if char_length(v_text) > 2000 then raise exception 'The note: at most 2000 characters' using errcode = '22023'; end if;
    insert into insurer_rental_notes (booking_id, body, created_by) values (b.id, v_text, p_by);
    perform app.insurer_log(p_by, b.id, 'Note added: ' || left(v_text, 200));
    v_changed := v_changed || to_jsonb('note'::text);
  end if;
  if p ? 'cheque_mailed_on' then
    v_day := nullif(btrim(coalesce(p ->> 'cheque_mailed_on', '')), '')::date;
    update bookings set insurer_cheque_mailed_on = v_day,
           insurer_claim_status = case when v_day is not null and not (p ? 'claim_status') and coalesce(insurer_claim_status, '') <> 'paid' then 'cheque_mailed' else insurer_claim_status end,
           insurer_claim_status_at = case when v_day is not null and not (p ? 'claim_status') and coalesce(insurer_claim_status, '') <> 'paid' then now() else insurer_claim_status_at end,
           insurer_claim_status_note = case when v_day is not null and not (p ? 'claim_status') and coalesce(insurer_claim_status, '') <> 'paid' then null else insurer_claim_status_note end
     where id = b.id;
    perform app.insurer_log(p_by, b.id, case when v_day is null then 'Cheque mailed date cleared' else 'Cheque mailed on ' || to_char(v_day, 'Mon DD, YYYY') end);
    v_changed := v_changed || to_jsonb('cheque mailed'::text);
  end if;
  if p ? 'cheque_arrived_on' then
    perform app.insurer_assert(p_by, true);
    v_day := nullif(btrim(coalesce(p ->> 'cheque_arrived_on', '')), '')::date;
    if v_day is null then raise exception 'cheque_arrived_on: the day the cheque arrived' using errcode = '22023'; end if;
    if v_day > (now() at time zone 'America/Toronto')::date then raise exception 'cheque_arrived_on: the day it arrived cannot be in the future' using errcode = '22023'; end if;
    ii := app.insurer_live_invoice(b.id);
    if ii.id is null or ii.status not in ('sent', 'part_paid', 'paid') then
      raise exception 'Send the invoice first: the cheque is recorded as a payment on the sent invoice' using errcode = '23514';
    end if;
    if ii.status in ('sent', 'part_paid') then
      v_amount := coalesce(nullif(p ->> 'cheque_amount_cents', '')::numeric::bigint, ii.balance_cents);
      perform app.insurer_money(p_by, jsonb_build_object('booking', b.booking_number, 'action', 'payment', 'amount_cents', v_amount, 'method', 'cheque',
        'received_on', v_day, 'reference', nullif(btrim(coalesce(p ->> 'cheque_reference', '')), ''),
        'client_id', 'chq:' || ii.id || ':' || ii.version || ':' || ii.paid_cents));
      select * into ii from insurer_invoices where id = ii.id;
    end if;
    update bookings set insurer_cheque_arrived_on = v_day,
           insurer_claim_status = case when ii.status = 'paid' then 'paid' else insurer_claim_status end,
           insurer_claim_status_at = case when ii.status = 'paid' then now() else insurer_claim_status_at end,
           insurer_claim_status_note = case when ii.status = 'paid' then null else insurer_claim_status_note end
     where id = b.id;
    perform app.insurer_log(p_by, b.id, 'Cheque arrived on ' || to_char(v_day, 'Mon DD, YYYY') || case when ii.status = 'paid' then ': the invoice is paid' else ': ' || app.fmt_money(ii.balance_cents) || ' still owed' end);
    v_changed := v_changed || to_jsonb('cheque arrived'::text);
  end if;
  v_out := app.insurer_rental_update_pre6360(p_by, v_rest);
  if jsonb_array_length(v_changed) > 0 then v_out := jsonb_set(v_out, '{changed}', coalesce(v_out -> 'changed', '[]'::jsonb) || v_changed); end if;
  return v_out;
end $$;
select pg_temp.copy_grants('app.insurer_rental_update(uuid, jsonb)'::regprocedure, 'app.insurer_rental_update_pre6360(uuid, jsonb)'::regprocedure);

-- ================================================================ 4. read: the rental and the list
alter function app.insurer_rental_json(uuid, jsonb) rename to insurer_rental_json_pre6360;
create function app.insurer_rental_json(p_user uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  x jsonb := app.insurer_rental_json_pre6360(p_user, p);
  b bookings;
begin
  select * into b from bookings where id = (x #>> '{booking,id}')::uuid;
  return x || jsonb_build_object(
    'cheque', jsonb_build_object('mailed_on', b.insurer_cheque_mailed_on, 'arrived_on', b.insurer_cheque_arrived_on),
    'notes', (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'body', n.body, 'at', n.created_at, 'by', coalesce(u.full_name, u.email)) order by n.created_at desc, n.id), '[]'::jsonb)
                from insurer_rental_notes n left join users u on u.id = n.created_by where n.booking_id = b.id));
end $$;
select pg_temp.copy_grants('app.insurer_rental_json(uuid, jsonb)'::regprocedure, 'app.insurer_rental_json_pre6360(uuid, jsonb)'::regprocedure);

-- p.claim_status (one of the five): only the rentals with that status; call_back_count: how many are to call back (all rentals)
alter function app.insurer_rentals_json(uuid, jsonb) rename to insurer_rentals_json_pre6360;
create function app.insurer_rentals_json(p_user uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_filter text := nullif(btrim(coalesce(p ->> 'claim_status', '')), '');
  x jsonb;
begin
  if v_filter is not null and v_filter not in ('call_back', 'email_sent', 'negotiating', 'cheque_mailed', 'paid') then
    raise exception 'claim_status: call_back, email_sent, negotiating, cheque_mailed or paid' using errcode = '22023';
  end if;
  x := app.insurer_rentals_json_pre6360(p_user, case when v_filter is null then p else (p - 'claim_status') || jsonb_build_object('limit', 500) end);
  if v_filter is not null then
    x := jsonb_set(x, '{rows}', coalesce((select jsonb_agg(e) from jsonb_array_elements(x -> 'rows') e where e ->> 'claim_status' = v_filter), '[]'::jsonb));
    x := jsonb_set(x, '{count}', to_jsonb(jsonb_array_length(x -> 'rows')));
  end if;
  return x || jsonb_build_object('call_back_count', (select count(*) from bookings b where b.insurer_claim_status = 'call_back' and b.status in ('confirmed', 'on_rent', 'returned', 'closed', 'pending_payment') and b.bill_to in ('insurer', 'split') and b.insurer_id is not null));
end $$;
select pg_temp.copy_grants('app.insurer_rentals_json(uuid, jsonb)'::regprocedure, 'app.insurer_rentals_json_pre6360(uuid, jsonb)'::regprocedure);

-- GUIDES 6360 START (generated by supabase/seed/6360_gen_guides.mjs from docs/guides/content; do not edit by hand)
select app.guide_release_section('admin', 'insurance-replacements-rates-and-billing', 'chapter', 'partners-company-cars-and-rentals-added-by-hand', 'Each insurance company pays an agreed rate a day for a replacement car, by car class. The rate sheet keeps those rates with their history; a rental billed to an insurer takes its rate from it, the insurer''s invoice follows it, and each insurer''s page shows what it was billed, paid and still owes.

## The rate sheet

Open **Bookings** > **Insurance** (the **Rates** tab).

1. One row for each insurer, one column for each car class (the list in Settings > Vehicle classes). Each cell shows the rate today and, under it, a rate already saved for a later date. On a phone each insurer is a card with its classes.
2. Press **Set** (or **Change**) in a cell. Type the Daily rate and, when the insurer has them, a weekly cap, a cap for 30 days, a delivery and pickup allowance, the kilometres a day and a taxes note (printed on its invoices). Choose From, say why it changed, and press **Save the rate**.
3. A change never overwrites the rate before it: it is a new rate from its date, and the earlier one stays in the history. **End** stops a rate from a date.
4. Add an insurer, or change its billing contact and email, in Settings > Insurers.

> Good to know: A car takes the rate of its pricing class; when the insurer has no rate for that class, the rate of the car''s other classes, in the order of the list. A 2024 Jetta (standard, also a sedan) replaced for an insurer that pays $65 a day for sedans is billed $65 a day.

## The rate on a rental

- Add a rental, Insurance replacement (or Insurer billed later): once the price is checked and the insurer chosen, the daily rate authorized is filled from its rate sheet for the car, with the caps and the taxes note under it.
- A different rate: type it, and Differs from the rate sheet asks for the reason. The rental is not added without it. Empty the field to take the sheet''s rate again.
- The review screen of a request or an offer does the same when you choose Bill to and the insurer: the rate follows the insurer chosen, and a rate typed that differs needs the reason.
- An insurer with no rate for the car: type the rate the adjuster authorized, as before.
- The booking''s Insurance replacement card (Overview and Money tabs) shows the insurer and the claim, the daily rate and where it comes from, Differs with the reason when it is not the sheet''s, the caps, the days covered, what the insurer pays and its invoices.

## Charges to the insurer

VLF (vehicle licence fee), LDW, T&LDW, PAP/PEC and Waiver Saver are charged to the insurer, a rate a day each, only on a rental billed to an insurer. They have no set price: type the rate the insurer authorized on each booking.

1. Add a rental, Insurer billed later (or the Insurance replacement quick start): under the insurer''s details, **Charges to the insurer** has a box for each, the rate a day before HST. Under each box the amount for the days shows; the check of the price adds each line with its HST. Leave a box empty for none.
2. A request or an offer: on the review screen, once Bill to is an insurer, the same boxes are under the insurer''s details. Save, Send offer or the updated offer keeps them; Bill to back to Renter removes them in the same save.
3. A confirmed booking: the Insurance replacement card lists each charge with its rate a day, the days and the amount. **Change the charges** (or **Add a charge**), type the rates, and press **Save the charges**. Each change is in the booking''s history and the changes to the fees.
4. Each line is the rate times the rental days, plus HST: when the dates change, the amount follows. The insurer pays them whether it pays everything or the rental only.

> Good to know: They never show for a rental the renter pays, and the database refuses them there. They print on both agreements: on Blind Spot''s, VLF in box 43, LDW in 45, T&LDW in 46, PAP/PEC in 47 (each with its rate a day and amount) and Waiver Saver in its box beside Accepted; a box with no charge says N/A.

## Insurance replacements: one list

**Bookings** > **Insurance** > **Replacements** lists every rental an insurer pays for: the claim, the insurer and adjuster, the renter, the car, the dates and days, where it stands (Upcoming, On rent, Returned, Invoiced, Negotiating, Approved, Paid, Written off), the invoice and how many versions were sent, what was billed, approved and paid, and the aging. Search by claim, booking, renter, insurer, adjuster or plate; the tiles open what is still to invoice and what is over 30 or 60 days. Finance and customer service have the same page in the staff portal.

## Add one in a minute

1. Press **Add an insurance replacement**. Only the renter''s name, the insurer, the claim number and the dates are needed; the phone and the email are optional.
2. To fill it from an email, paste the adjuster''s email or the claim notice in **Paste text** and press **Read it**. Check what was found, then press **Use these**.
3. The car: a car of the fleet, or **Not in the fleet (type it)** with its year, make and model (the plate when known). A car typed in never shows in the fleet, on the calendars or to an owner.
4. What the insurer pays: the rate a day, or the total for the rental. Type either one and the other fills in from the dates.
5. The dates may be in the past: a rental whose return has already passed is added as on rent and stays open until you close it.
6. **Off the calendar and owner notices** is always on for a car typed in, and a choice for a fleet car. It can be switched later on the rental (**Take off the calendar**, **Put on the calendar**).
7. Press **Add the rental**. The form saves as a draft while you type: an unfinished one waits in Unfinished rentals, and a discarded one comes back with **Restore it**.

## Invoices, estimates and versions

- On the rental''s page every field of the invoice can be changed: each line with its days and rate, the fees (**Add the winter tire fee**), the HST, the notes, the dates, who it is billed to and the email it goes to. **Start from the booking''s figures** fills the lines from the booking again (after an extension or a new end of rental).
- **Send as an estimate** sends a version that bills nothing. **Send the invoice** sends the version the insurer owes from then on. Send again as often as needed: each send is a version, kept as sent, with its PDF and what changed from the one before. **Record as sent (no email)** keeps a version sent another way.
- **Extend** moves the return when the insurer authorizes more days, also to a date that has already passed; the renter''s card is never charged, and the invoice''s next version takes the new figures.
- **View PDF (latest)** shows the invoice with the latest changes, sent or not. **Agreement and invoice (one PDF)** downloads the Blind Spot rental agreement and the latest invoice as one file for the adjuster. Each version''s own PDF stays under **Versions sent**.
- When the booking''s days, rate or fees change after the invoice was made, the invoice says **This invoice differs from the booking**: press **Use the booking''s figures**, check the lines, then send.
- Changes saved after an invoice was sent wait as the next version: the insurer still owes the last version sent until the new one is sent.

## Getting paid

- **Set the status** on the claim card: **Email sent**, **Payment issued** or **Still negotiating**, with an optional note. The list shows it under the stage, with the day it was set.
- **Record a payment**: the amount, how (cheque, e-Transfer, direct deposit), the reference and the day. Part payments are fine.
- **Approved amount**: what the adjuster approved. **Negotiating** records what the adjuster disputes.
- **Write off the rest** writes off what is left unpaid, with the reason.
- **Undo the write-off** (shown on a written-off invoice) makes it owed again, sent or part paid, with the reason in the history.
- When the booking''s charges change (an Admin edits the total, a fee is added or removed), the invoice''s next version is made from the booking by itself, unless someone edited it by hand. Send it as the new version; the agreement follows the booking too.
- **Send by fax** beside each version in Versions sent: type the insurer''s fax number. Without a paid fax account, a free fax site (FaxZero) opens from there: copy the number, the sender (Blind Spot Car Rental) and the cover text into it, download the PDF to attach, send it, then press **Mark faxed** so it is written in the history. With a fax account set up, **Send the fax** sends it for you and the history follows its status.
- Finance and the Admins get a reminder 30 days after an invoice is sent, then every week while it is unpaid.

> Tip: The connector (Claude) does all of it with the same checks: `list_insurer_rentals`, `get_insurer_rental`, `insurer_rental_create`, `insurer_rental_update`, `insurer_rental_extend`, `insurer_invoice_edit`, `insurer_invoice_send` and `insurer_money`, each change previewed, then confirmed. The key''s person must be an Admin, Finance or customer service, and the key needs the Act as the Admin scope.

## Billing history

**Bookings** > **Insurance**, then the insurer''s name.

1. The tiles: bookings, days used and authorized, billed, paid, outstanding, the average daily rate and the days the insurer takes to pay (from sent to paid).
2. Rates by class (Set, Change and End work here too), then the History of the rates: each rate with its dates, its status, why it changed and who saved it.
3. Billing by class: for each class the bookings, days authorized and used, billed, paid, outstanding, the average rate and the days to pay.
4. Bookings: each booking with its class, claim, dates, days, rate (Sheet and the reason when it differs), what was billed, paid and outstanding, and its invoices (each opens its PDF).
5. Choose Picked up from and to and press **Show** for a period. **Download CSV** saves the bookings of the period for a spreadsheet.

## Emails as Blind Spot Car Rental

Insurance emails go from **Blind Spot Car Rental <blindspotcarrental@carmacars.ca>** and replies come back to that address: the insurer invoice, **Email the adjuster**, and Email the renter when you choose Blind Spot Car Rental as the sender on a booking an insurer pays. Every other email still goes from CarmaCars.

> Good to know: The address sends today. To receive the replies, the mailbox (or an alias of rent@carmacars.ca in Google Workspace) must exist.

### VLF (vehicle licensing fee)
A default VLF a day can be set in **Settings** (Insurer-billed rentals: VLF a day; $0 means none). When a rental is first billed to an insurer, that VLF is put on it as one of its charges to the insurer; change the rate or remove it there, like the others. Before the renter pays again, remove the charges to the insurer.

### Adjusters
Each insurer has its adjusters, and an invoice goes to the booking''s adjuster (else the insurer''s billing email, which is now optional).

1. On a booking, in **Insurance claim and adjuster**, press **Edit**. Choose the insurer, or **Not listed: add it** and type its name.
2. Choose a saved **Adjuster** of that insurer, or **Add the adjuster** and type the name, phone and email. A new adjuster is saved with the insurer for the next booking.
3. On **Add a rental**, **Saved adjuster** fills the adjuster''s fields; a new one typed is saved the same way (matched by email, else by name).
4. On **Insurers**, open an insurer: Adjusters lists them (**Add an adjuster**, **Change**).

### What was billed
**Insurers** shows **Billed by insurer and class**: bookings, days, the average daily rate, the rental, the charges (VLF, LDW and the others), HST, the insurer''s total, billed and paid. **By insurer: rates charged and paid** shows each company over all its bookings: the average daily rate, billed, paid and outstanding. Open an insurer for **Charged by class**, **Billing by car** and **Billing by adjuster** (each with what was paid), and each booking with its car, adjuster and charges.


## Winter tire fee on a rental

Open the booking''s **Money** tab. The **Winter tire fee** card, with the other fees, sets this rental''s rate a day (0 removes the tires) and, if needed, a cap for the rental, with the reason.

1. It works on a rental the renter pays and on an insurer-billed rental (the tires are then one of the charges on the insurer''s invoice).
2. The change is kept in the booking''s history with who made it and why, and the total is worked out again. The renter of a rental they pay gets an email.

## When an insurer''s mail server refuses our email (release 51)

Some insurers'' mailboxes accept only senders on their list. Their server then sends back a bounce email. The site reads it, marks that version **bounced** under **Versions sent** with the reason, and writes it in the claim history.

1. If the insurer has a general claims email (Settings, Insurers), the same invoice or estimate goes again there at once, one time.
2. Admin gets one urgent To do, "Insurer email bounced", with the reason, the adjuster, the insurer''s claims contact and an allowlist request ready to copy. Send it from the Blind Spot email, or call the adjuster.
3. Each version shows how each email went: queued, sent, delivered (no bounce in 24 hours), bounced or failed.

> Good to know: A refusal like this is the insurer''s setting, not ours: the email passed every check on our side. It stops once they add our sender address to their list.', 'Insurance replacements: rates and billing', 'The rate sheet by insurer and car class, the rate on a rental, the invoices and the billing history.',
  'Each insurance company pays an agreed rate a day for a replacement car, by car class. The rate sheet keeps those rates with their history; a rental billed to an insurer takes its rate from it, the insurer''s invoice follows it, and each insurer''s page shows what it was billed, paid and still owes.

## The rate sheet

Open **Bookings** > **Insurance** (the **Rates** tab).

1. One row for each insurer, one column for each car class (the list in Settings > Vehicle classes). Each cell shows the rate today and, under it, a rate already saved for a later date. On a phone each insurer is a card with its classes.
2. Press **Set** (or **Change**) in a cell. Type the Daily rate and, when the insurer has them, a weekly cap, a cap for 30 days, a delivery and pickup allowance, the kilometres a day and a taxes note (printed on its invoices). Choose From, say why it changed, and press **Save the rate**.
3. A change never overwrites the rate before it: it is a new rate from its date, and the earlier one stays in the history. **End** stops a rate from a date.
4. Add an insurer, or change its billing contact and email, in Settings > Insurers.

> Good to know: A car takes the rate of its pricing class; when the insurer has no rate for that class, the rate of the car''s other classes, in the order of the list. A 2024 Jetta (standard, also a sedan) replaced for an insurer that pays $65 a day for sedans is billed $65 a day.

## The rate on a rental

- Add a rental, Insurance replacement (or Insurer billed later): once the price is checked and the insurer chosen, the daily rate authorized is filled from its rate sheet for the car, with the caps and the taxes note under it.
- A different rate: type it, and Differs from the rate sheet asks for the reason. The rental is not added without it. Empty the field to take the sheet''s rate again.
- The review screen of a request or an offer does the same when you choose Bill to and the insurer: the rate follows the insurer chosen, and a rate typed that differs needs the reason.
- An insurer with no rate for the car: type the rate the adjuster authorized, as before.
- The booking''s Insurance replacement card (Overview and Money tabs) shows the insurer and the claim, the daily rate and where it comes from, Differs with the reason when it is not the sheet''s, the caps, the days covered, what the insurer pays and its invoices.

## Charges to the insurer

VLF (vehicle licence fee), LDW, T&LDW, PAP/PEC and Waiver Saver are charged to the insurer, a rate a day each, only on a rental billed to an insurer. They have no set price: type the rate the insurer authorized on each booking.

1. Add a rental, Insurer billed later (or the Insurance replacement quick start): under the insurer''s details, **Charges to the insurer** has a box for each, the rate a day before HST. Under each box the amount for the days shows; the check of the price adds each line with its HST. Leave a box empty for none.
2. A request or an offer: on the review screen, once Bill to is an insurer, the same boxes are under the insurer''s details. Save, Send offer or the updated offer keeps them; Bill to back to Renter removes them in the same save.
3. A confirmed booking: the Insurance replacement card lists each charge with its rate a day, the days and the amount. **Change the charges** (or **Add a charge**), type the rates, and press **Save the charges**. Each change is in the booking''s history and the changes to the fees.
4. Each line is the rate times the rental days, plus HST: when the dates change, the amount follows. The insurer pays them whether it pays everything or the rental only.

> Good to know: They never show for a rental the renter pays, and the database refuses them there. They print on both agreements: on Blind Spot''s, VLF in box 43, LDW in 45, T&LDW in 46, PAP/PEC in 47 (each with its rate a day and amount) and Waiver Saver in its box beside Accepted; a box with no charge says N/A.

## Insurance replacements: one list

**Bookings** > **Insurance** > **Replacements** lists every rental an insurer pays for: the claim, the insurer and adjuster, the renter, the car, the dates and days, where it stands (Upcoming, On rent, Returned, Invoiced, Negotiating, Approved, Paid, Written off), the invoice and how many versions were sent, what was billed, approved and paid, and the aging. Search by claim, booking, renter, insurer, adjuster or plate; the tiles open what is still to invoice and what is over 30 or 60 days. Finance and customer service have the same page in the staff portal.

## Add one in a minute

1. Press **Add an insurance replacement**. Only the renter''s name, the insurer, the claim number and the dates are needed; the phone and the email are optional.
2. To fill it from an email, paste the adjuster''s email or the claim notice in **Paste text** and press **Read it**. Check what was found, then press **Use these**.
3. The car: a car of the fleet, or **Not in the fleet (type it)** with its year, make and model (the plate when known). A car typed in never shows in the fleet, on the calendars or to an owner.
4. What the insurer pays: the rate a day, or the total for the rental. Type either one and the other fills in from the dates.
5. The dates may be in the past: a rental whose return has already passed is added as on rent and stays open until you close it.
6. **Off the calendar and owner notices** is always on for a car typed in, and a choice for a fleet car. It can be switched later on the rental (**Take off the calendar**, **Put on the calendar**).
7. Press **Add the rental**. The form saves as a draft while you type: an unfinished one waits in Unfinished rentals, and a discarded one comes back with **Restore it**.

## Invoices, estimates and versions

- On the rental''s page every field of the invoice can be changed: each line with its days and rate, the fees (**Add the winter tire fee**), the HST, the notes, the dates, who it is billed to and the email it goes to. **Start from the booking''s figures** fills the lines from the booking again (after an extension or a new end of rental).
- **Send as an estimate** sends a version that bills nothing. **Send the invoice** sends the version the insurer owes from then on. Send again as often as needed: each send is a version, kept as sent, with its PDF and what changed from the one before. **Record as sent (no email)** keeps a version sent another way.
- **Extend** moves the return when the insurer authorizes more days, also to a date that has already passed; the renter''s card is never charged, and the invoice''s next version takes the new figures.
- **View PDF (latest)** shows the invoice with the latest changes, sent or not. **Agreement and invoice (one PDF)** downloads the Blind Spot rental agreement and the latest invoice as one file for the adjuster. Each version''s own PDF stays under **Versions sent**.
- When the booking''s days, rate or fees change after the invoice was made, the invoice says **This invoice differs from the booking**: press **Use the booking''s figures**, check the lines, then send.
- Changes saved after an invoice was sent wait as the next version: the insurer still owes the last version sent until the new one is sent.

## Getting paid

- **Set the status** on the claim card: **Call back needed**, **Email sent**, **Still negotiating with insurer**, **Cheque mailed** or **Paid**, with an optional note. It is one list: a rental has one status. The list shows it under the stage, with the day it was set, and the **Call back needed** tile opens only the rentals to call back.
- **Add a note** (the Notes card): each note is kept with its date and who wrote it, newest first.
- **Mark the cheque mailed** (the Cheque card) with the day the insurer mailed it: the status becomes **Cheque mailed**. When it arrives, **Mark the cheque arrived and paid** (Finance or an Admin): type the day it arrived, the amount (the balance by default) and the cheque number. It is recorded as a payment on the sent invoice, so the adjuster gets the receipt; once the invoice is paid in full the status becomes **Paid**. Paid never closes the rental: closing stays your choice.
- **Record a payment**: the amount, how (cheque, e-Transfer, direct deposit), the reference and the day. Part payments are fine.
- **Approved amount**: what the adjuster approved. **Negotiating** records what the adjuster disputes.
- **Write off the rest** writes off what is left unpaid, with the reason.
- **Undo the write-off** (shown on a written-off invoice) makes it owed again, sent or part paid, with the reason in the history.
- When the booking''s charges change (an Admin edits the total, a fee is added or removed), the invoice''s next version is made from the booking by itself, unless someone edited it by hand. Send it as the new version; the agreement follows the booking too.
- **Send by fax** beside each version in Versions sent: type the insurer''s fax number. Without a paid fax account, a free fax site (FaxZero) opens from there: copy the number, the sender (Blind Spot Car Rental) and the cover text into it, download the PDF to attach, send it, then press **Mark faxed** so it is written in the history. With a fax account set up, **Send the fax** sends it for you and the history follows its status.
- Finance and the Admins get a reminder 30 days after an invoice is sent, then every week while it is unpaid.

> Tip: The connector (Claude) does all of it with the same checks: `list_insurer_rentals`, `get_insurer_rental`, `insurer_rental_create`, `insurer_rental_update`, `insurer_rental_extend`, `insurer_invoice_edit`, `insurer_invoice_send` and `insurer_money`, each change previewed, then confirmed. The key''s person must be an Admin, Finance or customer service, and the key needs the Act as the Admin scope.

## Billing history

**Bookings** > **Insurance**, then the insurer''s name.

1. The tiles: bookings, days used and authorized, billed, paid, outstanding, the average daily rate and the days the insurer takes to pay (from sent to paid).
2. Rates by class (Set, Change and End work here too), then the History of the rates: each rate with its dates, its status, why it changed and who saved it.
3. Billing by class: for each class the bookings, days authorized and used, billed, paid, outstanding, the average rate and the days to pay.
4. Bookings: each booking with its class, claim, dates, days, rate (Sheet and the reason when it differs), what was billed, paid and outstanding, and its invoices (each opens its PDF).
5. Choose Picked up from and to and press **Show** for a period. **Download CSV** saves the bookings of the period for a spreadsheet.

## Emails as Blind Spot Car Rental

Insurance emails go from **Blind Spot Car Rental <blindspotcarrental@carmacars.ca>** and replies come back to that address: the insurer invoice, **Email the adjuster**, and Email the renter when you choose Blind Spot Car Rental as the sender on a booking an insurer pays. Every other email still goes from CarmaCars.

> Good to know: The address sends today. To receive the replies, the mailbox (or an alias of rent@carmacars.ca in Google Workspace) must exist.

### VLF (vehicle licensing fee)
A default VLF a day can be set in **Settings** (Insurer-billed rentals: VLF a day; $0 means none). When a rental is first billed to an insurer, that VLF is put on it as one of its charges to the insurer; change the rate or remove it there, like the others. Before the renter pays again, remove the charges to the insurer.

### Adjusters
Each insurer has its adjusters, and an invoice goes to the booking''s adjuster (else the insurer''s billing email, which is now optional).

1. On a booking, in **Insurance claim and adjuster**, press **Edit**. Choose the insurer, or **Not listed: add it** and type its name.
2. Choose a saved **Adjuster** of that insurer, or **Add the adjuster** and type the name, phone and email. A new adjuster is saved with the insurer for the next booking.
3. On **Add a rental**, **Saved adjuster** fills the adjuster''s fields; a new one typed is saved the same way (matched by email, else by name).
4. On **Insurers**, open an insurer: Adjusters lists them (**Add an adjuster**, **Change**).

### What was billed
**Insurers** shows **Billed by insurer and class**: bookings, days, the average daily rate, the rental, the charges (VLF, LDW and the others), HST, the insurer''s total, billed and paid. **By insurer: rates charged and paid** shows each company over all its bookings: the average daily rate, billed, paid and outstanding. Open an insurer for **Charged by class**, **Billing by car** and **Billing by adjuster** (each with what was paid), and each booking with its car, adjuster and charges.


## Winter tire fee on a rental

Open the booking''s **Money** tab. The **Winter tire fee** card, with the other fees, sets this rental''s rate a day (0 removes the tires) and, if needed, a cap for the rental, with the reason.

1. It works on a rental the renter pays and on an insurer-billed rental (the tires are then one of the charges on the insurer''s invoice).
2. The change is kept in the booking''s history with who made it and why, and the total is worked out again. The renter of a rental they pay gets an email.

## When an insurer''s mail server refuses our email (release 51)

Some insurers'' mailboxes accept only senders on their list. Their server then sends back a bounce email. The site reads it, marks that version **bounced** under **Versions sent** with the reason, and writes it in the claim history.

1. If the insurer has a general claims email (Settings, Insurers), the same invoice or estimate goes again there at once, one time.
2. Admin gets one urgent To do, "Insurer email bounced", with the reason, the adjuster, the insurer''s claims contact and an allowlist request ready to copy. Send it from the Blind Spot email, or call the adjuster.
3. Each version shows how each email went: queued, sent, delivered (no bounce in 24 hours), bounced or failed.

> Good to know: A refusal like this is the insurer''s setting, not ours: the email passed every check on our side. It stops once they add our sender address to their list.',
  '<p class="gd-p">Each insurance company pays an agreed rate a day for a replacement car, by car class. The rate sheet keeps those rates with their history; a rental billed to an insurer takes its rate from it, the insurer&#39;s invoice follows it, and each insurer&#39;s page shows what it was billed, paid and still owes.</p><section class="gd-task" id="insurance-replacements-rates-and-billing-the-rate-sheet" data-gd-task><h2 class="gd-h2">The rate sheet</h2><p class="gd-p">Open <b class="gd-ui">Bookings</b> &gt; <b class="gd-ui">Insurance</b> (the <b class="gd-ui">Rates</b> tab).</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">One row for each insurer, one column for each car class (the list in Settings &gt; Vehicle classes). Each cell shows the rate today and, under it, a rate already saved for a later date. On a phone each insurer is a card with its classes.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Set</b> (or <b class="gd-ui">Change</b>) in a cell. Type the Daily rate and, when the insurer has them, a weekly cap, a cap for 30 days, a delivery and pickup allowance, the kilometres a day and a taxes note (printed on its invoices). Choose From, say why it changed, and press <b class="gd-ui">Save the rate</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A change never overwrites the rate before it: it is a new rate from its date, and the earlier one stays in the history. <b class="gd-ui">End</b> stops a rate from a date.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Add an insurer, or change its billing contact and email, in Settings &gt; Insurers.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A car takes the rate of its pricing class; when the insurer has no rate for that class, the rate of the car&#39;s other classes, in the order of the list. A 2024 Jetta (standard, also a sedan) replaced for an insurer that pays $65 a day for sedans is billed $65 a day.</div></aside></section><section class="gd-task" id="insurance-replacements-rates-and-billing-the-rate-on-a-rental" data-gd-task><h2 class="gd-h2">The rate on a rental</h2><ul class="gd-ul"><li>Add a rental, Insurance replacement (or Insurer billed later): once the price is checked and the insurer chosen, the daily rate authorized is filled from its rate sheet for the car, with the caps and the taxes note under it.</li><li>A different rate: type it, and Differs from the rate sheet asks for the reason. The rental is not added without it. Empty the field to take the sheet&#39;s rate again.</li><li>The review screen of a request or an offer does the same when you choose Bill to and the insurer: the rate follows the insurer chosen, and a rate typed that differs needs the reason.</li><li>An insurer with no rate for the car: type the rate the adjuster authorized, as before.</li><li>The booking&#39;s Insurance replacement card (Overview and Money tabs) shows the insurer and the claim, the daily rate and where it comes from, Differs with the reason when it is not the sheet&#39;s, the caps, the days covered, what the insurer pays and its invoices.</li></ul></section><section class="gd-task" id="insurance-replacements-rates-and-billing-charges-to-the-insurer" data-gd-task><h2 class="gd-h2">Charges to the insurer</h2><p class="gd-p">VLF (vehicle licence fee), LDW, T&amp;LDW, PAP/PEC and Waiver Saver are charged to the insurer, a rate a day each, only on a rental billed to an insurer. They have no set price: type the rate the insurer authorized on each booking.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Add a rental, Insurer billed later (or the Insurance replacement quick start): under the insurer&#39;s details, <b class="gd-ui">Charges to the insurer</b> has a box for each, the rate a day before HST. Under each box the amount for the days shows; the check of the price adds each line with its HST. Leave a box empty for none.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">A request or an offer: on the review screen, once Bill to is an insurer, the same boxes are under the insurer&#39;s details. Save, Send offer or the updated offer keeps them; Bill to back to Renter removes them in the same save.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A confirmed booking: the Insurance replacement card lists each charge with its rate a day, the days and the amount. <b class="gd-ui">Change the charges</b> (or <b class="gd-ui">Add a charge</b>), type the rates, and press <b class="gd-ui">Save the charges</b>. Each change is in the booking&#39;s history and the changes to the fees.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Each line is the rate times the rental days, plus HST: when the dates change, the amount follows. The insurer pays them whether it pays everything or the rental only.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>They never show for a rental the renter pays, and the database refuses them there. They print on both agreements: on Blind Spot&#39;s, VLF in box 43, LDW in 45, T&amp;LDW in 46, PAP/PEC in 47 (each with its rate a day and amount) and Waiver Saver in its box beside Accepted; a box with no charge says N/A.</div></aside></section><section class="gd-task" id="insurance-replacements-rates-and-billing-insurance-replacements-one-list" data-gd-task><h2 class="gd-h2">Insurance replacements: one list</h2><p class="gd-p"><b class="gd-ui">Bookings</b> &gt; <b class="gd-ui">Insurance</b> &gt; <b class="gd-ui">Replacements</b> lists every rental an insurer pays for: the claim, the insurer and adjuster, the renter, the car, the dates and days, where it stands (Upcoming, On rent, Returned, Invoiced, Negotiating, Approved, Paid, Written off), the invoice and how many versions were sent, what was billed, approved and paid, and the aging. Search by claim, booking, renter, insurer, adjuster or plate; the tiles open what is still to invoice and what is over 30 or 60 days. Finance and customer service have the same page in the staff portal.</p></section><section class="gd-task" id="insurance-replacements-rates-and-billing-add-one-in-a-minute" data-gd-task><h2 class="gd-h2">Add one in a minute</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Add an insurance replacement</b>. Only the renter&#39;s name, the insurer, the claim number and the dates are needed; the phone and the email are optional.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">To fill it from an email, paste the adjuster&#39;s email or the claim notice in <b class="gd-ui">Paste text</b> and press <b class="gd-ui">Read it</b>. Check what was found, then press <b class="gd-ui">Use these</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The car: a car of the fleet, or <b class="gd-ui">Not in the fleet (type it)</b> with its year, make and model (the plate when known). A car typed in never shows in the fleet, on the calendars or to an owner.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">What the insurer pays: the rate a day, or the total for the rental. Type either one and the other fills in from the dates.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">The dates may be in the past: a rental whose return has already passed is added as on rent and stays open until you close it.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Off the calendar and owner notices</b> is always on for a car typed in, and a choice for a fleet car. It can be switched later on the rental (<b class="gd-ui">Take off the calendar</b>, <b class="gd-ui">Put on the calendar</b>).</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">Press <b class="gd-ui">Add the rental</b>. The form saves as a draft while you type: an unfinished one waits in Unfinished rentals, and a discarded one comes back with <b class="gd-ui">Restore it</b>.</div></li></ol></div></section><section class="gd-task" id="insurance-replacements-rates-and-billing-invoices-estimates-and-versions" data-gd-task><h2 class="gd-h2">Invoices, estimates and versions</h2><ul class="gd-ul"><li>On the rental&#39;s page every field of the invoice can be changed: each line with its days and rate, the fees (<b class="gd-ui">Add the winter tire fee</b>), the HST, the notes, the dates, who it is billed to and the email it goes to. <b class="gd-ui">Start from the booking&#39;s figures</b> fills the lines from the booking again (after an extension or a new end of rental).</li><li><b class="gd-ui">Send as an estimate</b> sends a version that bills nothing. <b class="gd-ui">Send the invoice</b> sends the version the insurer owes from then on. Send again as often as needed: each send is a version, kept as sent, with its PDF and what changed from the one before. <b class="gd-ui">Record as sent (no email)</b> keeps a version sent another way.</li><li><b class="gd-ui">Extend</b> moves the return when the insurer authorizes more days, also to a date that has already passed; the renter&#39;s card is never charged, and the invoice&#39;s next version takes the new figures.</li><li><b class="gd-ui">View PDF (latest)</b> shows the invoice with the latest changes, sent or not. <b class="gd-ui">Agreement and invoice (one PDF)</b> downloads the Blind Spot rental agreement and the latest invoice as one file for the adjuster. Each version&#39;s own PDF stays under <b class="gd-ui">Versions sent</b>.</li><li>When the booking&#39;s days, rate or fees change after the invoice was made, the invoice says <b class="gd-ui">This invoice differs from the booking</b>: press <b class="gd-ui">Use the booking&#39;s figures</b>, check the lines, then send.</li><li>Changes saved after an invoice was sent wait as the next version: the insurer still owes the last version sent until the new one is sent.</li></ul></section><section class="gd-task" id="insurance-replacements-rates-and-billing-getting-paid" data-gd-task><h2 class="gd-h2">Getting paid</h2><ul class="gd-ul"><li><b class="gd-ui">Set the status</b> on the claim card: <b class="gd-ui">Call back needed</b>, <b class="gd-ui">Email sent</b>, <b class="gd-ui">Still negotiating with insurer</b>, <b class="gd-ui">Cheque mailed</b> or <b class="gd-ui">Paid</b>, with an optional note. It is one list: a rental has one status. The list shows it under the stage, with the day it was set, and the <b class="gd-ui">Call back needed</b> tile opens only the rentals to call back.</li><li><b class="gd-ui">Add a note</b> (the Notes card): each note is kept with its date and who wrote it, newest first.</li><li><b class="gd-ui">Mark the cheque mailed</b> (the Cheque card) with the day the insurer mailed it: the status becomes <b class="gd-ui">Cheque mailed</b>. When it arrives, <b class="gd-ui">Mark the cheque arrived and paid</b> (Finance or an Admin): type the day it arrived, the amount (the balance by default) and the cheque number. It is recorded as a payment on the sent invoice, so the adjuster gets the receipt; once the invoice is paid in full the status becomes <b class="gd-ui">Paid</b>. Paid never closes the rental: closing stays your choice.</li><li><b class="gd-ui">Record a payment</b>: the amount, how (cheque, e-Transfer, direct deposit), the reference and the day. Part payments are fine.</li><li><b class="gd-ui">Approved amount</b>: what the adjuster approved. <b class="gd-ui">Negotiating</b> records what the adjuster disputes.</li><li><b class="gd-ui">Write off the rest</b> writes off what is left unpaid, with the reason.</li><li><b class="gd-ui">Undo the write-off</b> (shown on a written-off invoice) makes it owed again, sent or part paid, with the reason in the history.</li><li>When the booking&#39;s charges change (an Admin edits the total, a fee is added or removed), the invoice&#39;s next version is made from the booking by itself, unless someone edited it by hand. Send it as the new version; the agreement follows the booking too.</li><li><b class="gd-ui">Send by fax</b> beside each version in Versions sent: type the insurer&#39;s fax number. Without a paid fax account, a free fax site (FaxZero) opens from there: copy the number, the sender (Blind Spot Car Rental) and the cover text into it, download the PDF to attach, send it, then press <b class="gd-ui">Mark faxed</b> so it is written in the history. With a fax account set up, <b class="gd-ui">Send the fax</b> sends it for you and the history follows its status.</li><li>Finance and the Admins get a reminder 30 days after an invoice is sent, then every week while it is unpaid.</li></ul><aside class="gd-box"><span class="gd-lbl">Tip</span><div>The connector (Claude) does all of it with the same checks: <span class="gd-url">list_insurer_rentals</span>, <span class="gd-url">get_insurer_rental</span>, <span class="gd-url">insurer_rental_create</span>, <span class="gd-url">insurer_rental_update</span>, <span class="gd-url">insurer_rental_extend</span>, <span class="gd-url">insurer_invoice_edit</span>, <span class="gd-url">insurer_invoice_send</span> and <span class="gd-url">insurer_money</span>, each change previewed, then confirmed. The key&#39;s person must be an Admin, Finance or customer service, and the key needs the Act as the Admin scope.</div></aside></section><section class="gd-task" id="insurance-replacements-rates-and-billing-billing-history" data-gd-task><h2 class="gd-h2">Billing history</h2><p class="gd-p"><b class="gd-ui">Bookings</b> &gt; <b class="gd-ui">Insurance</b>, then the insurer&#39;s name.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The tiles: bookings, days used and authorized, billed, paid, outstanding, the average daily rate and the days the insurer takes to pay (from sent to paid).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Rates by class (Set, Change and End work here too), then the History of the rates: each rate with its dates, its status, why it changed and who saved it.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Billing by class: for each class the bookings, days authorized and used, billed, paid, outstanding, the average rate and the days to pay.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Bookings: each booking with its class, claim, dates, days, rate (Sheet and the reason when it differs), what was billed, paid and outstanding, and its invoices (each opens its PDF).</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Choose Picked up from and to and press <b class="gd-ui">Show</b> for a period. <b class="gd-ui">Download CSV</b> saves the bookings of the period for a spreadsheet.</div></li></ol></div></section><section class="gd-task" id="insurance-replacements-rates-and-billing-emails-as-blind-spot-car-rental" data-gd-task><h2 class="gd-h2">Emails as Blind Spot Car Rental</h2><p class="gd-p">Insurance emails go from <b class="gd-ui">Blind Spot Car Rental &lt;blindspotcarrental@carmacars.ca&gt;</b> and replies come back to that address: the insurer invoice, <b class="gd-ui">Email the adjuster</b>, and Email the renter when you choose Blind Spot Car Rental as the sender on a booking an insurer pays. Every other email still goes from CarmaCars.</p><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>The address sends today. To receive the replies, the mailbox (or an alias of rent@carmacars.ca in Google Workspace) must exist.</div></aside><h3 class="gd-h3">VLF (vehicle licensing fee)</h3><p class="gd-p">A default VLF a day can be set in <b class="gd-ui">Settings</b> (Insurer-billed rentals: VLF a day; $0 means none). When a rental is first billed to an insurer, that VLF is put on it as one of its charges to the insurer; change the rate or remove it there, like the others. Before the renter pays again, remove the charges to the insurer.</p><h3 class="gd-h3">Adjusters</h3><p class="gd-p">Each insurer has its adjusters, and an invoice goes to the booking&#39;s adjuster (else the insurer&#39;s billing email, which is now optional).</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On a booking, in <b class="gd-ui">Insurance claim and adjuster</b>, press <b class="gd-ui">Edit</b>. Choose the insurer, or <b class="gd-ui">Not listed: add it</b> and type its name.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Choose a saved <b class="gd-ui">Adjuster</b> of that insurer, or <b class="gd-ui">Add the adjuster</b> and type the name, phone and email. A new adjuster is saved with the insurer for the next booking.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">On <b class="gd-ui">Add a rental</b>, <b class="gd-ui">Saved adjuster</b> fills the adjuster&#39;s fields; a new one typed is saved the same way (matched by email, else by name).</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">On <b class="gd-ui">Insurers</b>, open an insurer: Adjusters lists them (<b class="gd-ui">Add an adjuster</b>, <b class="gd-ui">Change</b>).</div></li></ol></div><h3 class="gd-h3">What was billed</h3><p class="gd-p"><b class="gd-ui">Insurers</b> shows <b class="gd-ui">Billed by insurer and class</b>: bookings, days, the average daily rate, the rental, the charges (VLF, LDW and the others), HST, the insurer&#39;s total, billed and paid. <b class="gd-ui">By insurer: rates charged and paid</b> shows each company over all its bookings: the average daily rate, billed, paid and outstanding. Open an insurer for <b class="gd-ui">Charged by class</b>, <b class="gd-ui">Billing by car</b> and <b class="gd-ui">Billing by adjuster</b> (each with what was paid), and each booking with its car, adjuster and charges.</p></section><section class="gd-task" id="insurance-replacements-rates-and-billing-winter-tire-fee-on-a-rental" data-gd-task><h2 class="gd-h2">Winter tire fee on a rental</h2><p class="gd-p">Open the booking&#39;s <b class="gd-ui">Money</b> tab. The <b class="gd-ui">Winter tire fee</b> card, with the other fees, sets this rental&#39;s rate a day (0 removes the tires) and, if needed, a cap for the rental, with the reason.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">It works on a rental the renter pays and on an insurer-billed rental (the tires are then one of the charges on the insurer&#39;s invoice).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The change is kept in the booking&#39;s history with who made it and why, and the total is worked out again. The renter of a rental they pay gets an email.</div></li></ol></div></section><section class="gd-task" id="insurance-replacements-rates-and-billing-when-an-insurer-s-mail-server-refuses-our-email-release-51" data-gd-task><h2 class="gd-h2">When an insurer&#39;s mail server refuses our email (release 51)</h2><p class="gd-p">Some insurers&#39; mailboxes accept only senders on their list. Their server then sends back a bounce email. The site reads it, marks that version <b class="gd-ui">bounced</b> under <b class="gd-ui">Versions sent</b> with the reason, and writes it in the claim history.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">If the insurer has a general claims email (Settings, Insurers), the same invoice or estimate goes again there at once, one time.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Admin gets one urgent To do, &quot;Insurer email bounced&quot;, with the reason, the adjuster, the insurer&#39;s claims contact and an allowlist request ready to copy. Send it from the Blind Spot email, or call the adjuster.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Each version shows how each email went: queued, sent, delivered (no bounce in 24 hours), bounced or failed.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A refusal like this is the insurer&#39;s setting, not ours: the email passed every check on our side. It stops once they add our sender address to their list.</div></aside></section>');
select app.guide_release_section('va', 'finance', 'chapter', 'chauffeur-requests', 'You keep the money right: payments, deposits and refunds, toll notices, processor payouts and Turo trips. There is no commission for Finance, but your help is credited on the booking (Helped by) and on your scorecard.

Your rail: Queue, Today, Money, Tolls and tickets, Turo trips, Find a renter, Calendar and Scorecard. **Money** opens with a row of tabs on top, as in Admin: **To handle** (payments, deposits, refunds), **By day** (with Today, 7 days, 30 days and 90 days), **All payments**, **Refunds**, **Deposits** and **Reconciliation**. **Owner money** lists every owner invoice and owner statement. The old Payments by day and Reconciliation addresses open their tabs.

## Your queue

Finance tasks include failed owner debits, toll notices with no match, statements to review and refunds to issue.

![The lanes show what Finance handles: payments to fix, refunds waiting, tolls and tickets, deposits to settle and owner statements. Money today counts them below.](/guides/img/va-finance-01-queue-desktop-2f37513d.jpg "desktop; size: 1230 940; address: carmacars.ca/va; pins: 1 20.3 24.3")

## Payments by day

**Money**, the **By day** tab, is your day in one screen: every payment and refund, by method, with the cash drawer and the refunds to decide.

1. Choose From and To (today by default) and tick the methods you want (card, e-Transfer, cash, cheque, platform payout, insurer and others; none ticked shows all), then press **Show**.
2. Totals by method: received, refunded and net. Each day: the same by method, the cash expected in the drawer (cash received less cash given back) and the cash counted.
3. At the end of the day count the drawer and press **Record the count**. The difference shows "balanced", or "over" or "short" with the amount.
4. Refunds waiting: every refund asked for anywhere (a cancellation, a booking, Finance), with the policy maths (paid, the tier, the percentage back, what is kept). Press **Approve** or **Decline** with the reason in the same row; above your limit it says an Admin approves. Approved: **Issue the refund**.
5. **Export CSV** gives the same rows for the bank or the bookkeeper: refunds as negative amounts, holds marked as not money in.

## Payments, deposits, refunds

**Money**, the **To handle** tab.

1. Failed payments: each with the purpose, amount and the bank''s reason.
2. Deposits to take before pickup, and deposits due back.
3. Refunds in progress. Press **Request the refund** and choose What it refunds (the rental charge, delivery or pickup, kilometres, add-ons or other charges); above your limit it waits for an Admin. Then **Issue the refund**.
4. Owner invoices that failed, and owner statements to prepare.

![](/guides/img/va-finance-02-money-desktop-486a8fbc.jpg "desktop; size: 1230 865; address: carmacars.ca/va/money; pins: 1 10.6 60.3, 2 72.4 21.6, 3 73.2 33.8, 4 11.0 45.9")

## A payment received another way

An owner or renter paid by e-Transfer, cheque, cash or bank transfer.

1. Owner invoice: on **Payments, deposits, refunds**, find it under Owner invoices owing and press **Record payment**.
2. Renter: beside the failed payment, press **Paid another way**. Or open the booking''s Money tab: in Rental charges press Collect (the amount) rental, or in Security deposit Collect (the amount) deposit, choose **Cash, e-Transfer or another way (record it)** and how it was paid, then record it. Each panel collects its own part only.
3. Choose Paid by, the Date received and the Reference (the cheque number for a cheque). Leave Amount empty for the full balance; type less for a partial payment.
4. Add the proof if you have it (a screenshot or a photo of the cheque), then press **Record payment**.

The invoice is marked paid or partly paid, the automatic debit stops for that amount and the owner gets a receipt. Above your single limit the payment needs an Admin. Recorded something wrong? Ask an Admin to void it; you cannot void a payment.

Each month''s payments recorded by hand are listed under Reconciliation, with the totals by method, to check against the bank.


A pay link for the rental, the fees or the balance asks for what is owed and never more (release 48): the booking''s total less every payment of it, refunds counted back. After a change to the total, the link is for the difference. A booking paid in full gets no balance link: anything on top is a later charge, with its reason. A new link replaces any open one for the booking''s money, and a link still open when a payment lands is cancelled by itself (the booking history says so), so the renter is never charged twice.
## Cards, holds and deposits given back

On the booking''s Money tab.

1. After the return, **Charge the renter**: the Reason from the list (Other with its note), the Amount, and the line that says where the money comes from (the deposit hold while it is valid, else the card on file, else a pay link) before you press **Charge $...**. Before the return, Rental charges, **A later charge**, with the same reason list on the renter''s receipt. A deposit that cannot be held: Security deposit, **Charge the card on file as the deposit**.
2. A deposit hold, in the Security deposit panel: **Keep part (damage/fees)** with the amount and the reason from the list (the rest is released), or **Release**. **Hold expired**: nothing can be kept from it; press **Charge the card on file instead** (the amount and the reason are filled in). While the car is out, inside the toll window or while something is open, both wait for the settlement; an Admin may do it with the reason.
3. A deposit taken in cash or by e-Transfer is given back the same way: the task Give the deposit back the way it came; then press **Returned** with the reference or receipt number.

## Settle a deposit

The deposit is never given back by itself. Finance or an Admin settles it after the return: on the booking''s Money tab, under Deposit, press **Settle the deposit**. Issue the Check-out statement first.

1. The form shows the deposit, what is still available, the charges owed from the statement and what is taken from the deposit for them. What the deposit does not cover is charged to the card on file; with no card (or a card declined), the renter gets a pay link by email and text, and Finance has a task until it is paid.
2. Tolls and tickets can take up to 7 days to come in. Inside that window the whole rest of the deposit is filled in as the hold-back, until the window ends. To give it back sooner, tick Release now anyway: a toll that comes in later is charged to the card on file.
3. Something still open keeps the whole deposit: an incident, a claim, new damage at the return not priced, damage found later not billed, a toll or ticket on the car during the rental not matched or not charged, a card dispute, or charges not on a statement yet. The form lists them. Only an Admin can release part of it, with the reason; it is recorded.
4. Damage: an Admin keeps the whole deposit (**Keep the whole deposit (damage)**) or bills a damage charge up to the $2,500 deductible. Ask an Admin, with the photos.
5. Press **Settle**. The money moves at Airwallex at once: the charges are collected and what is not owed is refunded or the hold released. A step Airwallex refuses is tried again by itself, and Finance gets a task if it keeps failing.

> Good to know: A card hold lapses after about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise. While the car is out, or returned and not settled, the hold is collected in full a day and a half before it lapses: that keeps the money, and the settlement refunds what is not owed. A hold that lapses anyway is charged to the saved card, and Finance is told at once.

## Read a toll notice

1. Open **Tolls and tickets** and press **Read a notice**.
2. Choose the file: a PDF, a photo or a CSV, under 15 MB. Leave the reading profile to find it from the text.
3. Press **Read it**. Then check each line beside the notice and fix what was read wrong.
4. Press **Checked against the notice** on each line (**Leave out** to skip one), then **Save as checked** and **Confirm and import**.

![](/guides/img/va-finance-04-tolls-read-desktop-aa04a6b2.jpg "desktop; size: 1230 580; address: carmacars.ca/va/tolls/read; pins: 2 19.5 44.1, 3 4.1 64.8, 4 4.1 89.7")

> Tip: In the work queue, **Match again** retries the match after a fix, and **Dispute** marks a notice you think is wrong. Renters matched with high confidence are charged at import, with the notice and our fee.

![The work queue: Unmatched, Needs review, Matched not charged and Disputed, with each notice''s plate, date, amount and match.](/guides/img/va-finance-03-tolls-desktop-37b6f99c.jpg "desktop; size: 1230 540; address: carmacars.ca/va/tolls; pins: 1 23.6 12.2")

## Reconciliation and Turo trips

1. **Money**, the **Reconciliation** tab: press **Record a processor payout**, then **Match** it to the payments it contains. Anything still unmatched at the closing check goes to an Admin.
2. **Turo trips**: press **Add a trip** for one trip, or paste CSV rows and press **Import**.

![](/guides/img/va-finance-06-turo-desktop-b59cc7f9.jpg "desktop; size: 1230 540; address: carmacars.ca/va/turo; pins: 2 95.1 14.8")

## Deposits to release

A deposit is never released by itself. Each morning the system puts one task in your queue for every deposit due back: "Release the deposit for" the booking, with the amount and the day it is due (7 business days after the check-out, or after the return when no check-out was recorded). On the day, and every day after, you and the Admins also get a notice in the portal. Nothing is emailed.

1. Open the task: it opens the booking''s **Money** tab.
2. Settle the deposit: apply what is owed, hold back what an open item needs, release the rest.
3. The task closes by itself once nothing is left to give back.

### Card payments outside the site
On a booking''s **Money** tab: **Record card payment** records a card taken in the Airwallex dashboard outside the site (the last 4 digits always; an Airwallex payment id, int_..., checks it, and a deposit hold needs it). On a credit card coverage rental the whole rental is paid on the same card: another card is refused with the reason, and only an Admin can allow another one.

## Deposit holds and partner invoices (release 28)

Deposits stay as holds with Airwallex and are never captured by itself. A job re-authorizes a hold by itself about 24 hours before it expires; when it cannot, you get the alert **Deposit hold not re-authorized**. A **The deposit hold expires soon** To do opens the booking: **Re-authorize the hold** places a new hold on the saved card and releases the old one; or **Keep part (damage/fees)** for only what is owed. A deposit not taken yet: in the Security deposit panel, **Hold on the card on file**. Under **Money** > **Partner invoices** you write invoices to body shops, tow trucks and storage yards for their kickback, send them, record the cheques and e-Transfers that come in, and export the CSV for the bookkeeper.

## Kickbacks and repairs

**Money** > **Kickbacks and repairs**: the kickbacks received on partner invoices (before HST) and the repair costs paid by CarmaCars for a period, by owner and by car, with the CSV. An invoice with no car counts nowhere until you choose it: open the invoice under **Partner invoices** and press **Choose the car**. Add a repair cost with **Add a repair cost**; Fleet adds them on the car''s page too.

### A debit deposit''s card fee
A deposit charged (not held) on a debit or prepaid card carries the non-refundable **Card processing fee for a debit deposit**, shown on its line in the history and on the receipt. The deposit refund returns the deposit only.

## Partners, the timesheet and ended trips

1. **Finance** > **Owner money**, the **Rental partners** and **Referral partners** tabs: the rental partners (their pages, cars, rates, invoices) and the referral partners (kickbacks, payments), with every action an Admin has there.
2. **Hours** > **Timesheet**: the hours customer service, Fleet and Finance clocked. Add forgotten hours or void a wrong entry, with the reason.
3. **Close ended trips**: mark trips that ended and were never closed, and choose the deposit decision. An Admin presses Release; nothing is released by itself.


## Deposit review: double-check, tolls and tickets, then bill or release

Once Fleet signed every item of a returned booking you get a To do to double-check the deposit review. The deposit stays held until you signed every item too; only an Admin can release it earlier, with the reason.

1. Open **Deposits** > **Deposit reviews** and open the booking.
2. Press **Double-check** on each item: read Fleet''s finding and the photos, then **OK** or **Issue** with the amount to bill. Someone else double-checks an item you signed for Fleet.
3. Highway tolls: open the toll operator''s site from the review, search the plate for the rental dates, then double-check the item.
4. **Tickets**: open each place in the list (its official lookup link), search the plate, and press **None found** or **A ticket**. A ticket is logged in **Tolls and tickets** with the place and the plate and matched to the booking there. The Tickets item waits until every place is checked.
5. Then open **Money** on the booking: bill what is owed with the charge after the return, or release the deposit.

### Record a payment received
Finance, then Record a payment, records cash, an e-Transfer, a cheque or a card typed in by hand in one short form: the booking number, what it is for (rental and fees, rental, fees, deposit or tip), how it came, the amount, your initials and a note. It goes on the booking at once (Money tab) with your initials in its note.

### Invoices in one place
Finance, then Invoices, lists the three kinds. A renter''s booking invoice opens by booking number. Owner invoices show the latest with their balance (an Admin can add a **New owner invoice** from there). Insurer invoices show the latest with their PDF (an Admin drafts them from a booking billed to an insurer). Each links to its own page; nothing moved.

### The sweep, Monday, Wednesday and Friday
On each sweep day a To do **Deposit check sweep** lists every plate returned since the last sweep and every booking still inside the toll and ticket window. **Deposit reviews** > **This sweep** shows them by plate with every link, so you check them in one go. The days are in Program settings.

The top of **This sweep** shows **Next check** (the next sweep day), our RIN with **Copy RIN**, **Open the 407 ETR account** (check the plate and download the statement there), **Upload a statement or screenshot**, and one button for each city or region''s ticket page. A statement or a screenshot you upload is read and each line is matched to the booking that had the car. A line that matches no booking goes to the Admin at once as an urgent To do.

### Countdowns
**Deposits** > **Countdowns** (and the top of **To handle**, and each booking) shows the time left before each deposit hold expires (with when the automatic re-authorization runs, 24 hours before), before each deposit is due back to the renter, and before the next payment of a weekly, biweekly or monthly plan. Red is within 24 hours or late, amber within 48. Sort by any column. You get an alert at 48 and 24 hours, and the counts are in your morning digest.

### Do sales too
Under **My numbers** > **Do sales too**, press **I want to do sales too**: the Sales path is added to your academy (your Finance work is never held by it), and the Sales pages open once you pass it.


## The fuel line on the deposit review (release 35)

The fuel item shows **Suggested** with its working: the tank x the fuel missing x the pump price x 1.25, plus the $20 refuelling fee. It is a line on the return charges, never charged by itself: sign the item, then bill it with the rest from the booking''s Money. A pump receipt still wins: enter it when the car was filled up.

## Statements and payroll (release 35)

- Statements cover the 8th to the 7th, paid on the 10th; amounts not yet collected from the renter are listed apart and paid on the statement after they come in.
- Payroll every two weeks: prepare the run with any bonus or deduction and its reason, then send it for approval. An Admin approves and records the payments.
- Field spending (release 50): each expense says whose money paid. You get an alert for each one. To approve their own money, first choose who it is for: **Billed to a renter''s rental** (type the booking number: you get a To do to add the charge and take it from the deposit when it is settled), **Not on rental: employee driving** (type the employee''s name) or **Our own expense**, and check the car''s plate. It never goes on an owner''s statement. Then **Approve**, or **Decline** with the reason (the person sees it). Own money is then owed to the person: **Reimbursements owed** on Payroll and Field spending lists it per person; press **Mark paid back** once it is paid with their pay.
- Email: Settings, Usage shows the real daily capacity of our sending services together; nothing to count by hand.

## Calls first, texts after (release 37)

Your main priority is always to be on the phone with people.

1. Answer a ringing call before anything else, and return a missed call at once.
2. **Call before you text.** On a lead, a renter or a booking, **Call** is the first button and **Text** the second.
3. A text is a follow-up: after a call attempt (no answer, a voicemail left), or when the person asked for a text.
4. On your To do and on **Unanswered**, missed calls and call-backs are listed above unanswered texts.

## A late return is a choice (release 42)

A car that comes back after the grace period is never charged by itself. The booking shows **Late return** with how late the car was and five choices, each with what it costs:

1. **Charge as an extension**: every started day late at the booking''s daily rate, as an extension would have cost.
2. **Charge extra days**: you choose the days, from 1 up to the started days, at the daily rate.
3. **Charge the late return fee**: the fee of the rental terms (whole days at the daily rate, the started hours after them at the hourly fee, capped a day).
4. **Charge a custom amount**: type the amount before tax and what it is for. The renter sees the reason.
5. **Waive it**: no charge, with the reason.

Press **Save the late return charge**. The charge goes on the return statement and is taken as every return charge is: from the deposit, then the card on file, then a pay link. The renter gets a message on the booking that says what was chosen, and the booking history keeps who chose and why.

Until someone chooses, nothing is charged for the late return and Fleet has the To do "Late return: choose the charge". Field staff can choose on the return screen as they complete the return.

> Good to know: A custom amount above your single limit, and a waiver by anyone other than an Admin, Finance or Fleet, waits for an Admin: they get the To do "Late return: approve the charge" and press **Approve as asked**, or choose another way. Only an Admin changes a late return that is already decided, and not once it is on a statement or paid.

## Payments by e-Transfer or cash, deposits and tips

1. **Record a payment**: a payment of the whole total pays every line of the booking (the rental, short notice, the young driver fee, the Protection Plan), whichever part you record it for. When nothing is open, a booking waiting for payment is confirmed by itself.
2. **The deposit by e-Transfer or cash is doubled**: twice the car''s deposit by default (Program settings). The Security deposit card shows both amounts ("Credit card hold $300.00; e-Transfer or cash $600.00 (2x)"), and the renter sees them on the offer and the pay page before paying.
3. **Collect the deposit** > Cash or e-Transfer: leave the amount empty to take what is owed. Less is recorded as a part (the card says **under, still owed $X** and **Collect the $X still owed** takes the rest); more is held and given back with the deposit (**over, to return $X**).
4. **Change the deposit** on Edit booking (an Admin, with the reason), even while the booking waits for payment: the Money tab, the deposit link and Collect $X deposit follow at once.
5. **Voided a deposit by mistake?** After the void the deposit is **Not collected** again everywhere (the header too): record it again.
6. **Tips**: the renter can add one when paying, on the receipt and from the after-trip email. A tip in cash or by e-Transfer: **Tips** > **Record a tip**. Half goes to the booking''s salesperson and half to the staff member at the handover; with no staff salesperson (a direct booking) CarmaCars keeps that half; one person who did both gets it all. An Admin can give one tip another split (**All to ...**, **Back to the usual split**). A tip is never part of the rental or the owner''s share.
7. A greyed-out button says under it what to do first.

## Evidence for every fee (release 48)

1. A fee waiting for its evidence stays off the statement; the rest goes as usual. Issuing a statement with only such a fee says what is missing.
2. A To do in the Finance queue asks for a toll or ticket notice, a receipt or an invoice. Attach it on the Money tab (**Attach evidence**).
3. When the evidence of a held fee arrives after the Check-out statement, you get **Evidence attached: bill the fee that was waiting**: bill it from the Money tab.
4. Only an Admin charges a fee without its evidence, with the reason.

## Finance dashboard and the bank (release 49)

**Money** > **Finance** is the money of the business on one page, read only: each figure opens the page where it is worked.

1. **Cash position**: the bank balance from the latest RBC import and **Free cash**: all of that less the deposits held as cash, the owner payouts due, the refunds owed and the HST owed. An account whose balance is more than a week old is marked: import this week''s download.
2. **Money in** and **Money out** for the month (Earlier month, Later month): rentals and charges taken, owner fees, insurers, tips (for the staff, never revenue); owner payouts due and paid on the 10th, commissions, expenses with HST and refunds.
3. **Held for others**: deposits held as cash (owed back unless applied), deposit holds on cards (not money in the bank), what is kept back for claims and tolls, and refunds owed.
4. **HST** for the quarter: collected (renters, owners, insurers) less paid (expenses, payouts to registered owners) is what is owed. An Insurance Fee never carries HST: a line that does is listed in red to correct.
5. **Renter balances overdue** (past the statement''s 7 days) and **Insurer invoices unpaid** by age (0 to 30, 31 to 60, 61 to 90, over 90 days).
6. **Twelve months**: money in, money out and net by month, beside the monthly statement''s net where one is built.

**Bank lines** is the reconciliation:

1. In RBC online banking open the account, **Download transactions**, CSV or OFX (OFX also has the balance), and drop the file on **Import from RBC online banking**. The file stays on your computer; only its lines are saved, with the last four digits of the account. Importing the same days again adds nothing. With a CSV, type the balance shown in online banking.
2. A line that fits exactly one record matches by itself: money in from a card payout, an e-Transfer, bank transfer or cheque recorded on a booking or owner invoice, or an insurer invoice; money out to an owner payout, a commission or referral partner payout, an expense or a refund sent by transfer.
3. **No match**: **Match** shows the records that fit (amount, and a date within a few days), nearest first: pick one. Nothing fits: record the payment, payout or expense first, then match. **Set aside** a bank fee or a transfer between CarmaCars accounts, saying what it is. **Undo** takes a reason.
4. A line with no match after two days is a To do for Finance and in the Finance morning email; matching it closes the To do. Every step is in the audit log.

## Check e-Transfer (release 49)

Sales reports an e-Transfer a renter sent, with the screenshot; nothing is recorded until you check the bank. You get an alert and a To do, **Check e-Transfer**.

1. Open the To do: the booking opens on its **Money** tab. The card shows the amount, what it covers, the sender, who reported it and **Open the screenshot**, and says what **Confirm received** will record (for both, the deposit part is the deposit still owed by e-Transfer and the rest is the rental and fees).
2. In the bank: type the **Bank reference (optional)**, then **Confirm received**. It is recorded as Record a payment does (method e-Transfer; your single limit applies) and a booking waiting for payment with nothing open is confirmed. The screenshot becomes the payment''s proof.
3. Not there: **Not received**, say why, **Send back to the rep**. Nothing is recorded; the rep is told.
4. You never check an e-Transfer you reported yourself.

The bank''s e-Transfer emails and the Interac texts to our phone line make the same **Check e-Transfer** by themselves: the site finds the booking from the booking number in the e-Transfer message, or from the renter''s open e-Transfer request of that amount. Its card says it came from the bank email (with "sender checked" when Google confirmed the email came from Interac). Check the bank and confirm it in one tap as above. Nothing is recorded until you do.

## Match e-Transfer

An e-Transfer arrived and the site could not find its booking (no booking number in the message, or two bookings could fit). You get an email and a To do titled Match e-Transfer, with the amount, the sender, the message and why.

1. Find the booking (the sender''s name, the amount, the date), then press **Match to a booking** and type its number. It becomes a **Check e-Transfer** on that booking: confirm it there.
2. Not for a booking (a refund from a supplier, the owner moving money): **Not a booking payment**, say what it is. Nothing is recorded.
3. A **Check e-Transfer** you send back with **Not received** comes back here to match again, so no e-Transfer is left without a To do.


## 407 ETR statements

1. Read the statement PDF or its CSV download (the PDF and the CSV of one statement are the same trips: read one of them).
2. Each trip is read from its column: the date and the entry time, the plate (from its own column, or the Licence Plate line above its trips), the entry and the exit, and the toll with its camera and trip toll charges. The line''s amount is what the renter owes for the trip; Of which fees is the camera and trip toll charges. A distance is never read as money.
3. The monthly account fee and a late payment charge are not trips: they are listed under the read as left out.
4. A credit or a reversal is left out and said. A line whose charges do not add up to its total is marked for you to check.
5. Each trip goes to whoever had the car at that minute. Within the boundary margin of Program settings (30 minutes) of a rental''s start or end, a person confirms who had it; nothing is charged by itself there.

## Log an expense from the receipt

**Finance** > **Maintenance and expenses** > **Expenses**, on a phone or a computer.

1. Press **Take a photo** (or **Upload photos**). Add more photos of the same receipt if it is long.
2. The amount before tax, the HST, the date, the shop, the category and the car are read from the photo. Check each one; anything not read clearly is said above the fields.
3. Who pays: the car''s owner (it goes on their next statement as a cost, with the receipt in their documents, and they get an email) or CarmaCars (a company expense on the car). Tick **I paid with my own money** to be paid back.
4. Press **Save**. The expense is listed under Logged from receipts, with its photos.

## Winter tire fee on a rental

Open the booking''s **Money** tab. The **Winter tire fee** card, with the other fees, sets this rental''s rate a day (0 removes the tires) and, if needed, a cap for the rental, with the reason.

1. It works on a rental the renter pays and on an insurer-billed rental (the tires are then one of the charges on the insurer''s invoice).
2. The change is kept in the booking''s history with who made it and why, and the total is worked out again. The renter of a rental they pay gets an email.

## Insurance replacements

**Money** > **Insurance replacements** (customer service: the button on Bookings) lists every rental an insurer pays for, with its claim, car, dates, invoice versions, what was billed, approved and paid, and the aging.

1. **Add an insurance replacement**: the renter''s name, the insurer and claim, and the dates are enough. **Paste text** reads an adjuster''s email for you to check (**Use these**). A car not in the fleet is typed in (year, make and model; the plate when known) and stays off the calendar and owner notices. Type the rate a day or the total: the other fills in. Dates in the past are fine: the rental stays open (on rent) until closed by hand.
2. On the rental, change any field of the invoice, then **Send as an estimate** or **Send the invoice**, as often as needed: each send is a version with its PDF and what changed. **Extend** moves the return when the insurer authorizes more days, also to a date already passed. **View PDF (latest)** shows the latest changes; **Agreement and invoice (one PDF)** downloads the Blind Spot agreement and the invoice as one file. **This invoice differs from the booking** means the booking changed: press **Use the booking''s figures**.
3. **Set the status** on the claim (Email sent, Payment issued, Still negotiating, with a note): the list shows it. **Record a payment** (cheque, e-Transfer, direct deposit; part payments too), **Approved amount**, **Negotiating** and **Write off the rest** with the reason. Customer service adds and edits rentals; Finance sends invoices and records the money.



## When an insurer''s mail server refuses our email (release 51)

Some insurers'' mailboxes accept only senders on their list. Their server then sends back a bounce email. The site reads it, marks that version **bounced** under **Versions sent** with the reason, and writes it in the claim history.

1. If the insurer has a general claims email (Settings, Insurers), the same invoice or estimate goes again there at once, one time.
2. Admin gets one urgent To do, "Insurer email bounced", with the reason, the adjuster, the insurer''s claims contact and an allowlist request ready to copy. Send it from the Blind Spot email, or call the adjuster.
3. Each version shows how each email went: queued, sent, delivered (no bounce in 24 hours), bounced or failed.

> Good to know: A refusal like this is the insurer''s setting, not ours: the email passed every check on our side. It stops once they add our sender address to their list.', 'Finance', 'Payments, deposits and refunds, tolls and tickets, reconciliation, the Finance dashboard and Turo trips.',
  'You keep the money right: payments, deposits and refunds, toll notices, processor payouts and Turo trips. There is no commission for Finance, but your help is credited on the booking (Helped by) and on your scorecard.

Your rail: Queue, Today, Money, Tolls and tickets, Turo trips, Find a renter, Calendar and Scorecard. **Money** opens with a row of tabs on top, as in Admin: **To handle** (payments, deposits, refunds), **By day** (with Today, 7 days, 30 days and 90 days), **All payments**, **Refunds**, **Deposits** and **Reconciliation**. **Owner money** lists every owner invoice and owner statement. The old Payments by day and Reconciliation addresses open their tabs.

## Your queue

Finance tasks include failed owner debits, toll notices with no match, statements to review and refunds to issue.

![The lanes show what Finance handles: payments to fix, refunds waiting, tolls and tickets, deposits to settle and owner statements. Money today counts them below.](/guides/img/va-finance-01-queue-desktop-2f37513d.jpg "desktop; size: 1230 940; address: carmacars.ca/va; pins: 1 20.3 24.3")

## Payments by day

**Money**, the **By day** tab, is your day in one screen: every payment and refund, by method, with the cash drawer and the refunds to decide.

1. Choose From and To (today by default) and tick the methods you want (card, e-Transfer, cash, cheque, platform payout, insurer and others; none ticked shows all), then press **Show**.
2. Totals by method: received, refunded and net. Each day: the same by method, the cash expected in the drawer (cash received less cash given back) and the cash counted.
3. At the end of the day count the drawer and press **Record the count**. The difference shows "balanced", or "over" or "short" with the amount.
4. Refunds waiting: every refund asked for anywhere (a cancellation, a booking, Finance), with the policy maths (paid, the tier, the percentage back, what is kept). Press **Approve** or **Decline** with the reason in the same row; above your limit it says an Admin approves. Approved: **Issue the refund**.
5. **Export CSV** gives the same rows for the bank or the bookkeeper: refunds as negative amounts, holds marked as not money in.

## Payments, deposits, refunds

**Money**, the **To handle** tab.

1. Failed payments: each with the purpose, amount and the bank''s reason.
2. Deposits to take before pickup, and deposits due back.
3. Refunds in progress. Press **Request the refund** and choose What it refunds (the rental charge, delivery or pickup, kilometres, add-ons or other charges); above your limit it waits for an Admin. Then **Issue the refund**.
4. Owner invoices that failed, and owner statements to prepare.

![](/guides/img/va-finance-02-money-desktop-486a8fbc.jpg "desktop; size: 1230 865; address: carmacars.ca/va/money; pins: 1 10.6 60.3, 2 72.4 21.6, 3 73.2 33.8, 4 11.0 45.9")

## A payment received another way

An owner or renter paid by e-Transfer, cheque, cash or bank transfer.

1. Owner invoice: on **Payments, deposits, refunds**, find it under Owner invoices owing and press **Record payment**.
2. Renter: beside the failed payment, press **Paid another way**. Or open the booking''s Money tab: in Rental charges press Collect (the amount) rental, or in Security deposit Collect (the amount) deposit, choose **Cash, e-Transfer or another way (record it)** and how it was paid, then record it. Each panel collects its own part only.
3. Choose Paid by, the Date received and the Reference (the cheque number for a cheque). Leave Amount empty for the full balance; type less for a partial payment.
4. Add the proof if you have it (a screenshot or a photo of the cheque), then press **Record payment**.

The invoice is marked paid or partly paid, the automatic debit stops for that amount and the owner gets a receipt. Above your single limit the payment needs an Admin. Recorded something wrong? Ask an Admin to void it; you cannot void a payment.

Each month''s payments recorded by hand are listed under Reconciliation, with the totals by method, to check against the bank.


A pay link for the rental, the fees or the balance asks for what is owed and never more (release 48): the booking''s total less every payment of it, refunds counted back. After a change to the total, the link is for the difference. A booking paid in full gets no balance link: anything on top is a later charge, with its reason. A new link replaces any open one for the booking''s money, and a link still open when a payment lands is cancelled by itself (the booking history says so), so the renter is never charged twice.
## Cards, holds and deposits given back

On the booking''s Money tab.

1. After the return, **Charge the renter**: the Reason from the list (Other with its note), the Amount, and the line that says where the money comes from (the deposit hold while it is valid, else the card on file, else a pay link) before you press **Charge $...**. Before the return, Rental charges, **A later charge**, with the same reason list on the renter''s receipt. A deposit that cannot be held: Security deposit, **Charge the card on file as the deposit**.
2. A deposit hold, in the Security deposit panel: **Keep part (damage/fees)** with the amount and the reason from the list (the rest is released), or **Release**. **Hold expired**: nothing can be kept from it; press **Charge the card on file instead** (the amount and the reason are filled in). While the car is out, inside the toll window or while something is open, both wait for the settlement; an Admin may do it with the reason.
3. A deposit taken in cash or by e-Transfer is given back the same way: the task Give the deposit back the way it came; then press **Returned** with the reference or receipt number.

## Settle a deposit

The deposit is never given back by itself. Finance or an Admin settles it after the return: on the booking''s Money tab, under Deposit, press **Settle the deposit**. Issue the Check-out statement first.

1. The form shows the deposit, what is still available, the charges owed from the statement and what is taken from the deposit for them. What the deposit does not cover is charged to the card on file; with no card (or a card declined), the renter gets a pay link by email and text, and Finance has a task until it is paid.
2. Tolls and tickets can take up to 7 days to come in. Inside that window the whole rest of the deposit is filled in as the hold-back, until the window ends. To give it back sooner, tick Release now anyway: a toll that comes in later is charged to the card on file.
3. Something still open keeps the whole deposit: an incident, a claim, new damage at the return not priced, damage found later not billed, a toll or ticket on the car during the rental not matched or not charged, a card dispute, or charges not on a statement yet. The form lists them. Only an Admin can release part of it, with the reason; it is recorded.
4. Damage: an Admin keeps the whole deposit (**Keep the whole deposit (damage)**) or bills a damage charge up to the $2,500 deductible. Ask an Admin, with the photos.
5. Press **Settle**. The money moves at Airwallex at once: the charges are collected and what is not owed is refunded or the hold released. A step Airwallex refuses is tried again by itself, and Finance gets a task if it keeps failing.

> Good to know: A card hold lapses after about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise. While the car is out, or returned and not settled, the hold is collected in full a day and a half before it lapses: that keeps the money, and the settlement refunds what is not owed. A hold that lapses anyway is charged to the saved card, and Finance is told at once.

## Read a toll notice

1. Open **Tolls and tickets** and press **Read a notice**.
2. Choose the file: a PDF, a photo or a CSV, under 15 MB. Leave the reading profile to find it from the text.
3. Press **Read it**. Then check each line beside the notice and fix what was read wrong.
4. Press **Checked against the notice** on each line (**Leave out** to skip one), then **Save as checked** and **Confirm and import**.

![](/guides/img/va-finance-04-tolls-read-desktop-aa04a6b2.jpg "desktop; size: 1230 580; address: carmacars.ca/va/tolls/read; pins: 2 19.5 44.1, 3 4.1 64.8, 4 4.1 89.7")

> Tip: In the work queue, **Match again** retries the match after a fix, and **Dispute** marks a notice you think is wrong. Renters matched with high confidence are charged at import, with the notice and our fee.

![The work queue: Unmatched, Needs review, Matched not charged and Disputed, with each notice''s plate, date, amount and match.](/guides/img/va-finance-03-tolls-desktop-37b6f99c.jpg "desktop; size: 1230 540; address: carmacars.ca/va/tolls; pins: 1 23.6 12.2")

## Reconciliation and Turo trips

1. **Money**, the **Reconciliation** tab: press **Record a processor payout**, then **Match** it to the payments it contains. Anything still unmatched at the closing check goes to an Admin.
2. **Turo trips**: press **Add a trip** for one trip, or paste CSV rows and press **Import**.

![](/guides/img/va-finance-06-turo-desktop-b59cc7f9.jpg "desktop; size: 1230 540; address: carmacars.ca/va/turo; pins: 2 95.1 14.8")

## Deposits to release

A deposit is never released by itself. Each morning the system puts one task in your queue for every deposit due back: "Release the deposit for" the booking, with the amount and the day it is due (7 business days after the check-out, or after the return when no check-out was recorded). On the day, and every day after, you and the Admins also get a notice in the portal. Nothing is emailed.

1. Open the task: it opens the booking''s **Money** tab.
2. Settle the deposit: apply what is owed, hold back what an open item needs, release the rest.
3. The task closes by itself once nothing is left to give back.

### Card payments outside the site
On a booking''s **Money** tab: **Record card payment** records a card taken in the Airwallex dashboard outside the site (the last 4 digits always; an Airwallex payment id, int_..., checks it, and a deposit hold needs it). On a credit card coverage rental the whole rental is paid on the same card: another card is refused with the reason, and only an Admin can allow another one.

## Deposit holds and partner invoices (release 28)

Deposits stay as holds with Airwallex and are never captured by itself. A job re-authorizes a hold by itself about 24 hours before it expires; when it cannot, you get the alert **Deposit hold not re-authorized**. A **The deposit hold expires soon** To do opens the booking: **Re-authorize the hold** places a new hold on the saved card and releases the old one; or **Keep part (damage/fees)** for only what is owed. A deposit not taken yet: in the Security deposit panel, **Hold on the card on file**. Under **Money** > **Partner invoices** you write invoices to body shops, tow trucks and storage yards for their kickback, send them, record the cheques and e-Transfers that come in, and export the CSV for the bookkeeper.

## Kickbacks and repairs

**Money** > **Kickbacks and repairs**: the kickbacks received on partner invoices (before HST) and the repair costs paid by CarmaCars for a period, by owner and by car, with the CSV. An invoice with no car counts nowhere until you choose it: open the invoice under **Partner invoices** and press **Choose the car**. Add a repair cost with **Add a repair cost**; Fleet adds them on the car''s page too.

### A debit deposit''s card fee
A deposit charged (not held) on a debit or prepaid card carries the non-refundable **Card processing fee for a debit deposit**, shown on its line in the history and on the receipt. The deposit refund returns the deposit only.

## Partners, the timesheet and ended trips

1. **Finance** > **Owner money**, the **Rental partners** and **Referral partners** tabs: the rental partners (their pages, cars, rates, invoices) and the referral partners (kickbacks, payments), with every action an Admin has there.
2. **Hours** > **Timesheet**: the hours customer service, Fleet and Finance clocked. Add forgotten hours or void a wrong entry, with the reason.
3. **Close ended trips**: mark trips that ended and were never closed, and choose the deposit decision. An Admin presses Release; nothing is released by itself.


## Deposit review: double-check, tolls and tickets, then bill or release

Once Fleet signed every item of a returned booking you get a To do to double-check the deposit review. The deposit stays held until you signed every item too; only an Admin can release it earlier, with the reason.

1. Open **Deposits** > **Deposit reviews** and open the booking.
2. Press **Double-check** on each item: read Fleet''s finding and the photos, then **OK** or **Issue** with the amount to bill. Someone else double-checks an item you signed for Fleet.
3. Highway tolls: open the toll operator''s site from the review, search the plate for the rental dates, then double-check the item.
4. **Tickets**: open each place in the list (its official lookup link), search the plate, and press **None found** or **A ticket**. A ticket is logged in **Tolls and tickets** with the place and the plate and matched to the booking there. The Tickets item waits until every place is checked.
5. Then open **Money** on the booking: bill what is owed with the charge after the return, or release the deposit.

### Record a payment received
Finance, then Record a payment, records cash, an e-Transfer, a cheque or a card typed in by hand in one short form: the booking number, what it is for (rental and fees, rental, fees, deposit or tip), how it came, the amount, your initials and a note. It goes on the booking at once (Money tab) with your initials in its note.

### Invoices in one place
Finance, then Invoices, lists the three kinds. A renter''s booking invoice opens by booking number. Owner invoices show the latest with their balance (an Admin can add a **New owner invoice** from there). Insurer invoices show the latest with their PDF (an Admin drafts them from a booking billed to an insurer). Each links to its own page; nothing moved.

### The sweep, Monday, Wednesday and Friday
On each sweep day a To do **Deposit check sweep** lists every plate returned since the last sweep and every booking still inside the toll and ticket window. **Deposit reviews** > **This sweep** shows them by plate with every link, so you check them in one go. The days are in Program settings.

The top of **This sweep** shows **Next check** (the next sweep day), our RIN with **Copy RIN**, **Open the 407 ETR account** (check the plate and download the statement there), **Upload a statement or screenshot**, and one button for each city or region''s ticket page. A statement or a screenshot you upload is read and each line is matched to the booking that had the car. A line that matches no booking goes to the Admin at once as an urgent To do.

### Countdowns
**Deposits** > **Countdowns** (and the top of **To handle**, and each booking) shows the time left before each deposit hold expires (with when the automatic re-authorization runs, 24 hours before), before each deposit is due back to the renter, and before the next payment of a weekly, biweekly or monthly plan. Red is within 24 hours or late, amber within 48. Sort by any column. You get an alert at 48 and 24 hours, and the counts are in your morning digest.

### Do sales too
Under **My numbers** > **Do sales too**, press **I want to do sales too**: the Sales path is added to your academy (your Finance work is never held by it), and the Sales pages open once you pass it.


## The fuel line on the deposit review (release 35)

The fuel item shows **Suggested** with its working: the tank x the fuel missing x the pump price x 1.25, plus the $20 refuelling fee. It is a line on the return charges, never charged by itself: sign the item, then bill it with the rest from the booking''s Money. A pump receipt still wins: enter it when the car was filled up.

## Statements and payroll (release 35)

- Statements cover the 8th to the 7th, paid on the 10th; amounts not yet collected from the renter are listed apart and paid on the statement after they come in.
- Payroll every two weeks: prepare the run with any bonus or deduction and its reason, then send it for approval. An Admin approves and records the payments.
- Field spending (release 50): each expense says whose money paid. You get an alert for each one. To approve their own money, first choose who it is for: **Billed to a renter''s rental** (type the booking number: you get a To do to add the charge and take it from the deposit when it is settled), **Not on rental: employee driving** (type the employee''s name) or **Our own expense**, and check the car''s plate. It never goes on an owner''s statement. Then **Approve**, or **Decline** with the reason (the person sees it). Own money is then owed to the person: **Reimbursements owed** on Payroll and Field spending lists it per person; press **Mark paid back** once it is paid with their pay.
- Email: Settings, Usage shows the real daily capacity of our sending services together; nothing to count by hand.

## Calls first, texts after (release 37)

Your main priority is always to be on the phone with people.

1. Answer a ringing call before anything else, and return a missed call at once.
2. **Call before you text.** On a lead, a renter or a booking, **Call** is the first button and **Text** the second.
3. A text is a follow-up: after a call attempt (no answer, a voicemail left), or when the person asked for a text.
4. On your To do and on **Unanswered**, missed calls and call-backs are listed above unanswered texts.

## A late return is a choice (release 42)

A car that comes back after the grace period is never charged by itself. The booking shows **Late return** with how late the car was and five choices, each with what it costs:

1. **Charge as an extension**: every started day late at the booking''s daily rate, as an extension would have cost.
2. **Charge extra days**: you choose the days, from 1 up to the started days, at the daily rate.
3. **Charge the late return fee**: the fee of the rental terms (whole days at the daily rate, the started hours after them at the hourly fee, capped a day).
4. **Charge a custom amount**: type the amount before tax and what it is for. The renter sees the reason.
5. **Waive it**: no charge, with the reason.

Press **Save the late return charge**. The charge goes on the return statement and is taken as every return charge is: from the deposit, then the card on file, then a pay link. The renter gets a message on the booking that says what was chosen, and the booking history keeps who chose and why.

Until someone chooses, nothing is charged for the late return and Fleet has the To do "Late return: choose the charge". Field staff can choose on the return screen as they complete the return.

> Good to know: A custom amount above your single limit, and a waiver by anyone other than an Admin, Finance or Fleet, waits for an Admin: they get the To do "Late return: approve the charge" and press **Approve as asked**, or choose another way. Only an Admin changes a late return that is already decided, and not once it is on a statement or paid.

## Payments by e-Transfer or cash, deposits and tips

1. **Record a payment**: a payment of the whole total pays every line of the booking (the rental, short notice, the young driver fee, the Protection Plan), whichever part you record it for. When nothing is open, a booking waiting for payment is confirmed by itself.
2. **The deposit by e-Transfer or cash is doubled**: twice the car''s deposit by default (Program settings). The Security deposit card shows both amounts ("Credit card hold $300.00; e-Transfer or cash $600.00 (2x)"), and the renter sees them on the offer and the pay page before paying.
3. **Collect the deposit** > Cash or e-Transfer: leave the amount empty to take what is owed. Less is recorded as a part (the card says **under, still owed $X** and **Collect the $X still owed** takes the rest); more is held and given back with the deposit (**over, to return $X**).
4. **Change the deposit** on Edit booking (an Admin, with the reason), even while the booking waits for payment: the Money tab, the deposit link and Collect $X deposit follow at once.
5. **Voided a deposit by mistake?** After the void the deposit is **Not collected** again everywhere (the header too): record it again.
6. **Tips**: the renter can add one when paying, on the receipt and from the after-trip email. A tip in cash or by e-Transfer: **Tips** > **Record a tip**. Half goes to the booking''s salesperson and half to the staff member at the handover; with no staff salesperson (a direct booking) CarmaCars keeps that half; one person who did both gets it all. An Admin can give one tip another split (**All to ...**, **Back to the usual split**). A tip is never part of the rental or the owner''s share.
7. A greyed-out button says under it what to do first.

## Evidence for every fee (release 48)

1. A fee waiting for its evidence stays off the statement; the rest goes as usual. Issuing a statement with only such a fee says what is missing.
2. A To do in the Finance queue asks for a toll or ticket notice, a receipt or an invoice. Attach it on the Money tab (**Attach evidence**).
3. When the evidence of a held fee arrives after the Check-out statement, you get **Evidence attached: bill the fee that was waiting**: bill it from the Money tab.
4. Only an Admin charges a fee without its evidence, with the reason.

## Finance dashboard and the bank (release 49)

**Money** > **Finance** is the money of the business on one page, read only: each figure opens the page where it is worked.

1. **Cash position**: the bank balance from the latest RBC import and **Free cash**: all of that less the deposits held as cash, the owner payouts due, the refunds owed and the HST owed. An account whose balance is more than a week old is marked: import this week''s download.
2. **Money in** and **Money out** for the month (Earlier month, Later month): rentals and charges taken, owner fees, insurers, tips (for the staff, never revenue); owner payouts due and paid on the 10th, commissions, expenses with HST and refunds.
3. **Held for others**: deposits held as cash (owed back unless applied), deposit holds on cards (not money in the bank), what is kept back for claims and tolls, and refunds owed.
4. **HST** for the quarter: collected (renters, owners, insurers) less paid (expenses, payouts to registered owners) is what is owed. An Insurance Fee never carries HST: a line that does is listed in red to correct.
5. **Renter balances overdue** (past the statement''s 7 days) and **Insurer invoices unpaid** by age (0 to 30, 31 to 60, 61 to 90, over 90 days).
6. **Twelve months**: money in, money out and net by month, beside the monthly statement''s net where one is built.

**Bank lines** is the reconciliation:

1. In RBC online banking open the account, **Download transactions**, CSV or OFX (OFX also has the balance), and drop the file on **Import from RBC online banking**. The file stays on your computer; only its lines are saved, with the last four digits of the account. Importing the same days again adds nothing. With a CSV, type the balance shown in online banking.
2. A line that fits exactly one record matches by itself: money in from a card payout, an e-Transfer, bank transfer or cheque recorded on a booking or owner invoice, or an insurer invoice; money out to an owner payout, a commission or referral partner payout, an expense or a refund sent by transfer.
3. **No match**: **Match** shows the records that fit (amount, and a date within a few days), nearest first: pick one. Nothing fits: record the payment, payout or expense first, then match. **Set aside** a bank fee or a transfer between CarmaCars accounts, saying what it is. **Undo** takes a reason.
4. A line with no match after two days is a To do for Finance and in the Finance morning email; matching it closes the To do. Every step is in the audit log.

## Check e-Transfer (release 49)

Sales reports an e-Transfer a renter sent, with the screenshot; nothing is recorded until you check the bank. You get an alert and a To do, **Check e-Transfer**.

1. Open the To do: the booking opens on its **Money** tab. The card shows the amount, what it covers, the sender, who reported it and **Open the screenshot**, and says what **Confirm received** will record (for both, the deposit part is the deposit still owed by e-Transfer and the rest is the rental and fees).
2. In the bank: type the **Bank reference (optional)**, then **Confirm received**. It is recorded as Record a payment does (method e-Transfer; your single limit applies) and a booking waiting for payment with nothing open is confirmed. The screenshot becomes the payment''s proof.
3. Not there: **Not received**, say why, **Send back to the rep**. Nothing is recorded; the rep is told.
4. You never check an e-Transfer you reported yourself.

The bank''s e-Transfer emails and the Interac texts to our phone line make the same **Check e-Transfer** by themselves: the site finds the booking from the booking number in the e-Transfer message, or from the renter''s open e-Transfer request of that amount. Its card says it came from the bank email (with "sender checked" when Google confirmed the email came from Interac). Check the bank and confirm it in one tap as above. Nothing is recorded until you do.

## Match e-Transfer

An e-Transfer arrived and the site could not find its booking (no booking number in the message, or two bookings could fit). You get an email and a To do titled Match e-Transfer, with the amount, the sender, the message and why.

1. Find the booking (the sender''s name, the amount, the date), then press **Match to a booking** and type its number. It becomes a **Check e-Transfer** on that booking: confirm it there.
2. Not for a booking (a refund from a supplier, the owner moving money): **Not a booking payment**, say what it is. Nothing is recorded.
3. A **Check e-Transfer** you send back with **Not received** comes back here to match again, so no e-Transfer is left without a To do.


## 407 ETR statements

1. Read the statement PDF or its CSV download (the PDF and the CSV of one statement are the same trips: read one of them).
2. Each trip is read from its column: the date and the entry time, the plate (from its own column, or the Licence Plate line above its trips), the entry and the exit, and the toll with its camera and trip toll charges. The line''s amount is what the renter owes for the trip; Of which fees is the camera and trip toll charges. A distance is never read as money.
3. The monthly account fee and a late payment charge are not trips: they are listed under the read as left out.
4. A credit or a reversal is left out and said. A line whose charges do not add up to its total is marked for you to check.
5. Each trip goes to whoever had the car at that minute. Within the boundary margin of Program settings (30 minutes) of a rental''s start or end, a person confirms who had it; nothing is charged by itself there.

## Log an expense from the receipt

**Finance** > **Maintenance and expenses** > **Expenses**, on a phone or a computer.

1. Press **Take a photo** (or **Upload photos**). Add more photos of the same receipt if it is long.
2. The amount before tax, the HST, the date, the shop, the category and the car are read from the photo. Check each one; anything not read clearly is said above the fields.
3. Who pays: the car''s owner (it goes on their next statement as a cost, with the receipt in their documents, and they get an email) or CarmaCars (a company expense on the car). Tick **I paid with my own money** to be paid back.
4. Press **Save**. The expense is listed under Logged from receipts, with its photos.

## Winter tire fee on a rental

Open the booking''s **Money** tab. The **Winter tire fee** card, with the other fees, sets this rental''s rate a day (0 removes the tires) and, if needed, a cap for the rental, with the reason.

1. It works on a rental the renter pays and on an insurer-billed rental (the tires are then one of the charges on the insurer''s invoice).
2. The change is kept in the booking''s history with who made it and why, and the total is worked out again. The renter of a rental they pay gets an email.

## Insurance replacements

**Money** > **Insurance replacements** (customer service: the button on Bookings) lists every rental an insurer pays for, with its claim, car, dates, invoice versions, what was billed, approved and paid, and the aging.

1. **Add an insurance replacement**: the renter''s name, the insurer and claim, and the dates are enough. **Paste text** reads an adjuster''s email for you to check (**Use these**). A car not in the fleet is typed in (year, make and model; the plate when known) and stays off the calendar and owner notices. Type the rate a day or the total: the other fills in. Dates in the past are fine: the rental stays open (on rent) until closed by hand.
2. On the rental, change any field of the invoice, then **Send as an estimate** or **Send the invoice**, as often as needed: each send is a version with its PDF and what changed. **Extend** moves the return when the insurer authorizes more days, also to a date already passed. **View PDF (latest)** shows the latest changes; **Agreement and invoice (one PDF)** downloads the Blind Spot agreement and the invoice as one file. **This invoice differs from the booking** means the booking changed: press **Use the booking''s figures**.
3. **Set the status** on the claim (Call back needed, Email sent, Still negotiating with insurer, Cheque mailed or Paid, with a note): the list shows it. **Add a note** (kept with its date and your name), mark the cheque mailed with its date and, when it arrives, **Mark the cheque arrived and paid** (Finance or an Admin: it records the payment). **Record a payment** (cheque, e-Transfer, direct deposit; part payments too), **Approved amount**, **Negotiating** and **Write off the rest** with the reason. Customer service adds and edits rentals; Finance sends invoices and records the money.



## When an insurer''s mail server refuses our email (release 51)

Some insurers'' mailboxes accept only senders on their list. Their server then sends back a bounce email. The site reads it, marks that version **bounced** under **Versions sent** with the reason, and writes it in the claim history.

1. If the insurer has a general claims email (Settings, Insurers), the same invoice or estimate goes again there at once, one time.
2. Admin gets one urgent To do, "Insurer email bounced", with the reason, the adjuster, the insurer''s claims contact and an allowlist request ready to copy. Send it from the Blind Spot email, or call the adjuster.
3. Each version shows how each email went: queued, sent, delivered (no bounce in 24 hours), bounced or failed.

> Good to know: A refusal like this is the insurer''s setting, not ours: the email passed every check on our side. It stops once they add our sender address to their list.',
  '<p class="gd-p">You keep the money right: payments, deposits and refunds, toll notices, processor payouts and Turo trips. There is no commission for Finance, but your help is credited on the booking (Helped by) and on your scorecard.</p><p class="gd-p">Your rail: Queue, Today, Money, Tolls and tickets, Turo trips, Find a renter, Calendar and Scorecard. <b class="gd-ui">Money</b> opens with a row of tabs on top, as in Admin: <b class="gd-ui">To handle</b> (payments, deposits, refunds), <b class="gd-ui">By day</b> (with Today, 7 days, 30 days and 90 days), <b class="gd-ui">All payments</b>, <b class="gd-ui">Refunds</b>, <b class="gd-ui">Deposits</b> and <b class="gd-ui">Reconciliation</b>. <b class="gd-ui">Owner money</b> lists every owner invoice and owner statement. The old Payments by day and Reconciliation addresses open their tabs.</p><section class="gd-task" id="finance-your-queue" data-gd-task><h2 class="gd-h2">Your queue</h2><p class="gd-p">Finance tasks include failed owner debits, toll notices with no match, statements to review and refunds to issue.</p><div class="gd-figblock"><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/940"><img src="/guides/img/va-finance-01-queue-desktop-2f37513d.jpg" alt="The lanes show what Finance handles: payments to fix, refunds waiting, tolls and tickets, deposits to settle and owner statements. Money today counts them below." loading="lazy" decoding="async" width="1230" height="940"><span class="gd-pin" style="left:20.3%;top:24.3%" aria-hidden="true">1</span></div></div><figcaption>The lanes show what Finance handles: payments to fix, refunds waiting, tolls and tickets, deposits to settle and owner statements. Money today counts them below.</figcaption></figure></div></section><section class="gd-task" id="finance-payments-by-day" data-gd-task><h2 class="gd-h2">Payments by day</h2><p class="gd-p"><b class="gd-ui">Money</b>, the <b class="gd-ui">By day</b> tab, is your day in one screen: every payment and refund, by method, with the cash drawer and the refunds to decide.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Choose From and To (today by default) and tick the methods you want (card, e-Transfer, cash, cheque, platform payout, insurer and others; none ticked shows all), then press <b class="gd-ui">Show</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Totals by method: received, refunded and net. Each day: the same by method, the cash expected in the drawer (cash received less cash given back) and the cash counted.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">At the end of the day count the drawer and press <b class="gd-ui">Record the count</b>. The difference shows &quot;balanced&quot;, or &quot;over&quot; or &quot;short&quot; with the amount.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Refunds waiting: every refund asked for anywhere (a cancellation, a booking, Finance), with the policy maths (paid, the tier, the percentage back, what is kept). Press <b class="gd-ui">Approve</b> or <b class="gd-ui">Decline</b> with the reason in the same row; above your limit it says an Admin approves. Approved: <b class="gd-ui">Issue the refund</b>.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Export CSV</b> gives the same rows for the bank or the bookkeeper: refunds as negative amounts, holds marked as not money in.</div></li></ol></div></section><section class="gd-task" id="finance-payments-deposits-refunds" data-gd-task><h2 class="gd-h2">Payments, deposits, refunds</h2><p class="gd-p"><b class="gd-ui">Money</b>, the <b class="gd-ui">To handle</b> tab.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Failed payments: each with the purpose, amount and the bank&#39;s reason.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Deposits to take before pickup, and deposits due back.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Refunds in progress. Press <b class="gd-ui">Request the refund</b> and choose What it refunds (the rental charge, delivery or pickup, kilometres, add-ons or other charges); above your limit it waits for an Admin. Then <b class="gd-ui">Issue the refund</b>.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Owner invoices that failed, and owner statements to prepare.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va/money</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/865"><img src="/guides/img/va-finance-02-money-desktop-486a8fbc.jpg" alt="" loading="lazy" decoding="async" width="1230" height="865"><span class="gd-pin" style="left:10.6%;top:60.3%" aria-hidden="true">1</span><span class="gd-pin" style="left:72.4%;top:21.6%" aria-hidden="true">2</span><span class="gd-pin" style="left:73.2%;top:33.8%" aria-hidden="true">3</span><span class="gd-pin" style="left:11%;top:45.9%" aria-hidden="true">4</span></div></div></figure></div></section><section class="gd-task" id="finance-a-payment-received-another-way" data-gd-task><h2 class="gd-h2">A payment received another way</h2><p class="gd-p">An owner or renter paid by e-Transfer, cheque, cash or bank transfer.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Owner invoice: on <b class="gd-ui">Payments, deposits, refunds</b>, find it under Owner invoices owing and press <b class="gd-ui">Record payment</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Renter: beside the failed payment, press <b class="gd-ui">Paid another way</b>. Or open the booking&#39;s Money tab: in Rental charges press Collect (the amount) rental, or in Security deposit Collect (the amount) deposit, choose <b class="gd-ui">Cash, e-Transfer or another way (record it)</b> and how it was paid, then record it. Each panel collects its own part only.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Choose Paid by, the Date received and the Reference (the cheque number for a cheque). Leave Amount empty for the full balance; type less for a partial payment.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Add the proof if you have it (a screenshot or a photo of the cheque), then press <b class="gd-ui">Record payment</b>.</div></li></ol></div><p class="gd-p">The invoice is marked paid or partly paid, the automatic debit stops for that amount and the owner gets a receipt. Above your single limit the payment needs an Admin. Recorded something wrong? Ask an Admin to void it; you cannot void a payment.</p><p class="gd-p">Each month&#39;s payments recorded by hand are listed under Reconciliation, with the totals by method, to check against the bank.</p><p class="gd-p">A pay link for the rental, the fees or the balance asks for what is owed and never more (release 48): the booking&#39;s total less every payment of it, refunds counted back. After a change to the total, the link is for the difference. A booking paid in full gets no balance link: anything on top is a later charge, with its reason. A new link replaces any open one for the booking&#39;s money, and a link still open when a payment lands is cancelled by itself (the booking history says so), so the renter is never charged twice.</p></section><section class="gd-task" id="finance-cards-holds-and-deposits-given-back" data-gd-task><h2 class="gd-h2">Cards, holds and deposits given back</h2><p class="gd-p">On the booking&#39;s Money tab.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">After the return, <b class="gd-ui">Charge the renter</b>: the Reason from the list (Other with its note), the Amount, and the line that says where the money comes from (the deposit hold while it is valid, else the card on file, else a pay link) before you press <b class="gd-ui">Charge $...</b>. Before the return, Rental charges, <b class="gd-ui">A later charge</b>, with the same reason list on the renter&#39;s receipt. A deposit that cannot be held: Security deposit, <b class="gd-ui">Charge the card on file as the deposit</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">A deposit hold, in the Security deposit panel: <b class="gd-ui">Keep part (damage/fees)</b> with the amount and the reason from the list (the rest is released), or <b class="gd-ui">Release</b>. <b class="gd-ui">Hold expired</b>: nothing can be kept from it; press <b class="gd-ui">Charge the card on file instead</b> (the amount and the reason are filled in). While the car is out, inside the toll window or while something is open, both wait for the settlement; an Admin may do it with the reason.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A deposit taken in cash or by e-Transfer is given back the same way: the task Give the deposit back the way it came; then press <b class="gd-ui">Returned</b> with the reference or receipt number.</div></li></ol></div></section><section class="gd-task" id="finance-settle-a-deposit" data-gd-task><h2 class="gd-h2">Settle a deposit</h2><p class="gd-p">The deposit is never given back by itself. Finance or an Admin settles it after the return: on the booking&#39;s Money tab, under Deposit, press <b class="gd-ui">Settle the deposit</b>. Issue the Check-out statement first.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The form shows the deposit, what is still available, the charges owed from the statement and what is taken from the deposit for them. What the deposit does not cover is charged to the card on file; with no card (or a card declined), the renter gets a pay link by email and text, and Finance has a task until it is paid.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Tolls and tickets can take up to 7 days to come in. Inside that window the whole rest of the deposit is filled in as the hold-back, until the window ends. To give it back sooner, tick Release now anyway: a toll that comes in later is charged to the card on file.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Something still open keeps the whole deposit: an incident, a claim, new damage at the return not priced, damage found later not billed, a toll or ticket on the car during the rental not matched or not charged, a card dispute, or charges not on a statement yet. The form lists them. Only an Admin can release part of it, with the reason; it is recorded.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Damage: an Admin keeps the whole deposit (<b class="gd-ui">Keep the whole deposit (damage)</b>) or bills a damage charge up to the $2,500 deductible. Ask an Admin, with the photos.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Press <b class="gd-ui">Settle</b>. The money moves at Airwallex at once: the charges are collected and what is not owed is refunded or the hold released. A step Airwallex refuses is tried again by itself, and Finance gets a task if it keeps failing.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A card hold lapses after about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise. While the car is out, or returned and not settled, the hold is collected in full a day and a half before it lapses: that keeps the money, and the settlement refunds what is not owed. A hold that lapses anyway is charged to the saved card, and Finance is told at once.</div></aside></section><section class="gd-task" id="finance-read-a-toll-notice" data-gd-task><h2 class="gd-h2">Read a toll notice</h2><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Tolls and tickets</b> and press <b class="gd-ui">Read a notice</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Choose the file: a PDF, a photo or a CSV, under 15 MB. Leave the reading profile to find it from the text.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Read it</b>. Then check each line beside the notice and fix what was read wrong.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Press <b class="gd-ui">Checked against the notice</b> on each line (<b class="gd-ui">Leave out</b> to skip one), then <b class="gd-ui">Save as checked</b> and <b class="gd-ui">Confirm and import</b>.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va/tolls/read</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/580"><img src="/guides/img/va-finance-04-tolls-read-desktop-aa04a6b2.jpg" alt="" loading="lazy" decoding="async" width="1230" height="580"><span class="gd-pin" style="left:19.5%;top:44.1%" aria-hidden="true">2</span><span class="gd-pin" style="left:4.1%;top:64.8%" aria-hidden="true">3</span><span class="gd-pin" style="left:4.1%;top:89.7%" aria-hidden="true">4</span></div></div></figure></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>In the work queue, <b class="gd-ui">Match again</b> retries the match after a fix, and <b class="gd-ui">Dispute</b> marks a notice you think is wrong. Renters matched with high confidence are charged at import, with the notice and our fee.</div></aside><div class="gd-figblock"><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va/tolls</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/540"><img src="/guides/img/va-finance-03-tolls-desktop-37b6f99c.jpg" alt="The work queue: Unmatched, Needs review, Matched not charged and Disputed, with each notice&#39;s plate, date, amount and match." loading="lazy" decoding="async" width="1230" height="540"><span class="gd-pin" style="left:23.6%;top:12.2%" aria-hidden="true">1</span></div></div><figcaption>The work queue: Unmatched, Needs review, Matched not charged and Disputed, with each notice&#39;s plate, date, amount and match.</figcaption></figure></div></section><section class="gd-task" id="finance-reconciliation-and-turo-trips" data-gd-task><h2 class="gd-h2">Reconciliation and Turo trips</h2><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Money</b>, the <b class="gd-ui">Reconciliation</b> tab: press <b class="gd-ui">Record a processor payout</b>, then <b class="gd-ui">Match</b> it to the payments it contains. Anything still unmatched at the closing check goes to an Admin.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Turo trips</b>: press <b class="gd-ui">Add a trip</b> for one trip, or paste CSV rows and press <b class="gd-ui">Import</b>.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va/turo</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/540"><img src="/guides/img/va-finance-06-turo-desktop-b59cc7f9.jpg" alt="" loading="lazy" decoding="async" width="1230" height="540"><span class="gd-pin" style="left:95.1%;top:14.8%" aria-hidden="true">2</span></div></div></figure></div></section><section class="gd-task" id="finance-deposits-to-release" data-gd-task><h2 class="gd-h2">Deposits to release</h2><p class="gd-p">A deposit is never released by itself. Each morning the system puts one task in your queue for every deposit due back: &quot;Release the deposit for&quot; the booking, with the amount and the day it is due (7 business days after the check-out, or after the return when no check-out was recorded). On the day, and every day after, you and the Admins also get a notice in the portal. Nothing is emailed.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open the task: it opens the booking&#39;s <b class="gd-ui">Money</b> tab.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Settle the deposit: apply what is owed, hold back what an open item needs, release the rest.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The task closes by itself once nothing is left to give back.</div></li></ol></div><h3 class="gd-h3">Card payments outside the site</h3><p class="gd-p">On a booking&#39;s <b class="gd-ui">Money</b> tab: <b class="gd-ui">Record card payment</b> records a card taken in the Airwallex dashboard outside the site (the last 4 digits always; an Airwallex payment id, int_..., checks it, and a deposit hold needs it). On a credit card coverage rental the whole rental is paid on the same card: another card is refused with the reason, and only an Admin can allow another one.</p></section><section class="gd-task" id="finance-deposit-holds-and-partner-invoices-release-28" data-gd-task><h2 class="gd-h2">Deposit holds and partner invoices (release 28)</h2><p class="gd-p">Deposits stay as holds with Airwallex and are never captured by itself. A job re-authorizes a hold by itself about 24 hours before it expires; when it cannot, you get the alert <b class="gd-ui">Deposit hold not re-authorized</b>. A <b class="gd-ui">The deposit hold expires soon</b> To do opens the booking: <b class="gd-ui">Re-authorize the hold</b> places a new hold on the saved card and releases the old one; or <b class="gd-ui">Keep part (damage/fees)</b> for only what is owed. A deposit not taken yet: in the Security deposit panel, <b class="gd-ui">Hold on the card on file</b>. Under <b class="gd-ui">Money</b> &gt; <b class="gd-ui">Partner invoices</b> you write invoices to body shops, tow trucks and storage yards for their kickback, send them, record the cheques and e-Transfers that come in, and export the CSV for the bookkeeper.</p></section><section class="gd-task" id="finance-kickbacks-and-repairs" data-gd-task><h2 class="gd-h2">Kickbacks and repairs</h2><p class="gd-p"><b class="gd-ui">Money</b> &gt; <b class="gd-ui">Kickbacks and repairs</b>: the kickbacks received on partner invoices (before HST) and the repair costs paid by CarmaCars for a period, by owner and by car, with the CSV. An invoice with no car counts nowhere until you choose it: open the invoice under <b class="gd-ui">Partner invoices</b> and press <b class="gd-ui">Choose the car</b>. Add a repair cost with <b class="gd-ui">Add a repair cost</b>; Fleet adds them on the car&#39;s page too.</p><h3 class="gd-h3">A debit deposit&#39;s card fee</h3><p class="gd-p">A deposit charged (not held) on a debit or prepaid card carries the non-refundable <b class="gd-ui">Card processing fee for a debit deposit</b>, shown on its line in the history and on the receipt. The deposit refund returns the deposit only.</p></section><section class="gd-task" id="finance-partners-the-timesheet-and-ended-trips" data-gd-task><h2 class="gd-h2">Partners, the timesheet and ended trips</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Finance</b> &gt; <b class="gd-ui">Owner money</b>, the <b class="gd-ui">Rental partners</b> and <b class="gd-ui">Referral partners</b> tabs: the rental partners (their pages, cars, rates, invoices) and the referral partners (kickbacks, payments), with every action an Admin has there.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Hours</b> &gt; <b class="gd-ui">Timesheet</b>: the hours customer service, Fleet and Finance clocked. Add forgotten hours or void a wrong entry, with the reason.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Close ended trips</b>: mark trips that ended and were never closed, and choose the deposit decision. An Admin presses Release; nothing is released by itself.</div></li></ol></div></section><section class="gd-task" id="finance-deposit-review-double-check-tolls-and-tickets-then-bill-or-r" data-gd-task><h2 class="gd-h2">Deposit review: double-check, tolls and tickets, then bill or release</h2><p class="gd-p">Once Fleet signed every item of a returned booking you get a To do to double-check the deposit review. The deposit stays held until you signed every item too; only an Admin can release it earlier, with the reason.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Deposits</b> &gt; <b class="gd-ui">Deposit reviews</b> and open the booking.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Double-check</b> on each item: read Fleet&#39;s finding and the photos, then <b class="gd-ui">OK</b> or <b class="gd-ui">Issue</b> with the amount to bill. Someone else double-checks an item you signed for Fleet.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Highway tolls: open the toll operator&#39;s site from the review, search the plate for the rental dates, then double-check the item.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Tickets</b>: open each place in the list (its official lookup link), search the plate, and press <b class="gd-ui">None found</b> or <b class="gd-ui">A ticket</b>. A ticket is logged in <b class="gd-ui">Tolls and tickets</b> with the place and the plate and matched to the booking there. The Tickets item waits until every place is checked.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Then open <b class="gd-ui">Money</b> on the booking: bill what is owed with the charge after the return, or release the deposit.</div></li></ol></div><h3 class="gd-h3">Record a payment received</h3><p class="gd-p">Finance, then Record a payment, records cash, an e-Transfer, a cheque or a card typed in by hand in one short form: the booking number, what it is for (rental and fees, rental, fees, deposit or tip), how it came, the amount, your initials and a note. It goes on the booking at once (Money tab) with your initials in its note.</p><h3 class="gd-h3">Invoices in one place</h3><p class="gd-p">Finance, then Invoices, lists the three kinds. A renter&#39;s booking invoice opens by booking number. Owner invoices show the latest with their balance (an Admin can add a <b class="gd-ui">New owner invoice</b> from there). Insurer invoices show the latest with their PDF (an Admin drafts them from a booking billed to an insurer). Each links to its own page; nothing moved.</p><h3 class="gd-h3">The sweep, Monday, Wednesday and Friday</h3><p class="gd-p">On each sweep day a To do <b class="gd-ui">Deposit check sweep</b> lists every plate returned since the last sweep and every booking still inside the toll and ticket window. <b class="gd-ui">Deposit reviews</b> &gt; <b class="gd-ui">This sweep</b> shows them by plate with every link, so you check them in one go. The days are in Program settings.</p><p class="gd-p">The top of <b class="gd-ui">This sweep</b> shows <b class="gd-ui">Next check</b> (the next sweep day), our RIN with <b class="gd-ui">Copy RIN</b>, <b class="gd-ui">Open the 407 ETR account</b> (check the plate and download the statement there), <b class="gd-ui">Upload a statement or screenshot</b>, and one button for each city or region&#39;s ticket page. A statement or a screenshot you upload is read and each line is matched to the booking that had the car. A line that matches no booking goes to the Admin at once as an urgent To do.</p><h3 class="gd-h3">Countdowns</h3><p class="gd-p"><b class="gd-ui">Deposits</b> &gt; <b class="gd-ui">Countdowns</b> (and the top of <b class="gd-ui">To handle</b>, and each booking) shows the time left before each deposit hold expires (with when the automatic re-authorization runs, 24 hours before), before each deposit is due back to the renter, and before the next payment of a weekly, biweekly or monthly plan. Red is within 24 hours or late, amber within 48. Sort by any column. You get an alert at 48 and 24 hours, and the counts are in your morning digest.</p><h3 class="gd-h3">Do sales too</h3><p class="gd-p">Under <b class="gd-ui">My numbers</b> &gt; <b class="gd-ui">Do sales too</b>, press <b class="gd-ui">I want to do sales too</b>: the Sales path is added to your academy (your Finance work is never held by it), and the Sales pages open once you pass it.</p></section><section class="gd-task" id="finance-the-fuel-line-on-the-deposit-review-release-35" data-gd-task><h2 class="gd-h2">The fuel line on the deposit review (release 35)</h2><p class="gd-p">The fuel item shows <b class="gd-ui">Suggested</b> with its working: the tank x the fuel missing x the pump price x 1.25, plus the $20 refuelling fee. It is a line on the return charges, never charged by itself: sign the item, then bill it with the rest from the booking&#39;s Money. A pump receipt still wins: enter it when the car was filled up.</p></section><section class="gd-task" id="finance-statements-and-payroll-release-35" data-gd-task><h2 class="gd-h2">Statements and payroll (release 35)</h2><ul class="gd-ul"><li>Statements cover the 8th to the 7th, paid on the 10th; amounts not yet collected from the renter are listed apart and paid on the statement after they come in.</li><li>Payroll every two weeks: prepare the run with any bonus or deduction and its reason, then send it for approval. An Admin approves and records the payments.</li><li>Field spending (release 50): each expense says whose money paid. You get an alert for each one. To approve their own money, first choose who it is for: <b class="gd-ui">Billed to a renter&#39;s rental</b> (type the booking number: you get a To do to add the charge and take it from the deposit when it is settled), <b class="gd-ui">Not on rental: employee driving</b> (type the employee&#39;s name) or <b class="gd-ui">Our own expense</b>, and check the car&#39;s plate. It never goes on an owner&#39;s statement. Then <b class="gd-ui">Approve</b>, or <b class="gd-ui">Decline</b> with the reason (the person sees it). Own money is then owed to the person: <b class="gd-ui">Reimbursements owed</b> on Payroll and Field spending lists it per person; press <b class="gd-ui">Mark paid back</b> once it is paid with their pay.</li><li>Email: Settings, Usage shows the real daily capacity of our sending services together; nothing to count by hand.</li></ul></section><section class="gd-task" id="finance-calls-first-texts-after-release-37" data-gd-task><h2 class="gd-h2">Calls first, texts after (release 37)</h2><p class="gd-p">Your main priority is always to be on the phone with people.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Answer a ringing call before anything else, and return a missed call at once.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Call before you text.</b> On a lead, a renter or a booking, <b class="gd-ui">Call</b> is the first button and <b class="gd-ui">Text</b> the second.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A text is a follow-up: after a call attempt (no answer, a voicemail left), or when the person asked for a text.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">On your To do and on <b class="gd-ui">Unanswered</b>, missed calls and call-backs are listed above unanswered texts.</div></li></ol></div></section><section class="gd-task" id="finance-a-late-return-is-a-choice-release-42" data-gd-task><h2 class="gd-h2">A late return is a choice (release 42)</h2><p class="gd-p">A car that comes back after the grace period is never charged by itself. The booking shows <b class="gd-ui">Late return</b> with how late the car was and five choices, each with what it costs:</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Charge as an extension</b>: every started day late at the booking&#39;s daily rate, as an extension would have cost.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Charge extra days</b>: you choose the days, from 1 up to the started days, at the daily rate.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Charge the late return fee</b>: the fee of the rental terms (whole days at the daily rate, the started hours after them at the hourly fee, capped a day).</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Charge a custom amount</b>: type the amount before tax and what it is for. The renter sees the reason.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Waive it</b>: no charge, with the reason.</div></li></ol></div><p class="gd-p">Press <b class="gd-ui">Save the late return charge</b>. The charge goes on the return statement and is taken as every return charge is: from the deposit, then the card on file, then a pay link. The renter gets a message on the booking that says what was chosen, and the booking history keeps who chose and why.</p><p class="gd-p">Until someone chooses, nothing is charged for the late return and Fleet has the To do &quot;Late return: choose the charge&quot;. Field staff can choose on the return screen as they complete the return.</p><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A custom amount above your single limit, and a waiver by anyone other than an Admin, Finance or Fleet, waits for an Admin: they get the To do &quot;Late return: approve the charge&quot; and press <b class="gd-ui">Approve as asked</b>, or choose another way. Only an Admin changes a late return that is already decided, and not once it is on a statement or paid.</div></aside></section><section class="gd-task" id="finance-payments-by-e-transfer-or-cash-deposits-and-tips" data-gd-task><h2 class="gd-h2">Payments by e-Transfer or cash, deposits and tips</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Record a payment</b>: a payment of the whole total pays every line of the booking (the rental, short notice, the young driver fee, the Protection Plan), whichever part you record it for. When nothing is open, a booking waiting for payment is confirmed by itself.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">The deposit by e-Transfer or cash is doubled</b>: twice the car&#39;s deposit by default (Program settings). The Security deposit card shows both amounts (&quot;Credit card hold $300.00; e-Transfer or cash $600.00 (2x)&quot;), and the renter sees them on the offer and the pay page before paying.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Collect the deposit</b> &gt; Cash or e-Transfer: leave the amount empty to take what is owed. Less is recorded as a part (the card says <b class="gd-ui">under, still owed $X</b> and <b class="gd-ui">Collect the $X still owed</b> takes the rest); more is held and given back with the deposit (<b class="gd-ui">over, to return $X</b>).</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Change the deposit</b> on Edit booking (an Admin, with the reason), even while the booking waits for payment: the Money tab, the deposit link and Collect $X deposit follow at once.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Voided a deposit by mistake?</b> After the void the deposit is <b class="gd-ui">Not collected</b> again everywhere (the header too): record it again.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Tips</b>: the renter can add one when paying, on the receipt and from the after-trip email. A tip in cash or by e-Transfer: <b class="gd-ui">Tips</b> &gt; <b class="gd-ui">Record a tip</b>. Half goes to the booking&#39;s salesperson and half to the staff member at the handover; with no staff salesperson (a direct booking) CarmaCars keeps that half; one person who did both gets it all. An Admin can give one tip another split (<b class="gd-ui">All to ...</b>, <b class="gd-ui">Back to the usual split</b>). A tip is never part of the rental or the owner&#39;s share.</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">A greyed-out button says under it what to do first.</div></li></ol></div></section><section class="gd-task" id="finance-evidence-for-every-fee-release-48" data-gd-task><h2 class="gd-h2">Evidence for every fee (release 48)</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A fee waiting for its evidence stays off the statement; the rest goes as usual. Issuing a statement with only such a fee says what is missing.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">A To do in the Finance queue asks for a toll or ticket notice, a receipt or an invoice. Attach it on the Money tab (<b class="gd-ui">Attach evidence</b>).</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">When the evidence of a held fee arrives after the Check-out statement, you get <b class="gd-ui">Evidence attached: bill the fee that was waiting</b>: bill it from the Money tab.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Only an Admin charges a fee without its evidence, with the reason.</div></li></ol></div></section><section class="gd-task" id="finance-finance-dashboard-and-the-bank-release-49" data-gd-task><h2 class="gd-h2">Finance dashboard and the bank (release 49)</h2><p class="gd-p"><b class="gd-ui">Money</b> &gt; <b class="gd-ui">Finance</b> is the money of the business on one page, read only: each figure opens the page where it is worked.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Cash position</b>: the bank balance from the latest RBC import and <b class="gd-ui">Free cash</b>: all of that less the deposits held as cash, the owner payouts due, the refunds owed and the HST owed. An account whose balance is more than a week old is marked: import this week&#39;s download.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Money in</b> and <b class="gd-ui">Money out</b> for the month (Earlier month, Later month): rentals and charges taken, owner fees, insurers, tips (for the staff, never revenue); owner payouts due and paid on the 10th, commissions, expenses with HST and refunds.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Held for others</b>: deposits held as cash (owed back unless applied), deposit holds on cards (not money in the bank), what is kept back for claims and tolls, and refunds owed.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">HST</b> for the quarter: collected (renters, owners, insurers) less paid (expenses, payouts to registered owners) is what is owed. An Insurance Fee never carries HST: a line that does is listed in red to correct.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Renter balances overdue</b> (past the statement&#39;s 7 days) and <b class="gd-ui">Insurer invoices unpaid</b> by age (0 to 30, 31 to 60, 61 to 90, over 90 days).</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Twelve months</b>: money in, money out and net by month, beside the monthly statement&#39;s net where one is built.</div></li></ol></div><p class="gd-p"><b class="gd-ui">Bank lines</b> is the reconciliation:</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">In RBC online banking open the account, <b class="gd-ui">Download transactions</b>, CSV or OFX (OFX also has the balance), and drop the file on <b class="gd-ui">Import from RBC online banking</b>. The file stays on your computer; only its lines are saved, with the last four digits of the account. Importing the same days again adds nothing. With a CSV, type the balance shown in online banking.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">A line that fits exactly one record matches by itself: money in from a card payout, an e-Transfer, bank transfer or cheque recorded on a booking or owner invoice, or an insurer invoice; money out to an owner payout, a commission or referral partner payout, an expense or a refund sent by transfer.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">No match</b>: <b class="gd-ui">Match</b> shows the records that fit (amount, and a date within a few days), nearest first: pick one. Nothing fits: record the payment, payout or expense first, then match. <b class="gd-ui">Set aside</b> a bank fee or a transfer between CarmaCars accounts, saying what it is. <b class="gd-ui">Undo</b> takes a reason.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">A line with no match after two days is a To do for Finance and in the Finance morning email; matching it closes the To do. Every step is in the audit log.</div></li></ol></div></section><section class="gd-task" id="finance-check-e-transfer-release-49" data-gd-task><h2 class="gd-h2">Check e-Transfer (release 49)</h2><p class="gd-p">Sales reports an e-Transfer a renter sent, with the screenshot; nothing is recorded until you check the bank. You get an alert and a To do, <b class="gd-ui">Check e-Transfer</b>.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open the To do: the booking opens on its <b class="gd-ui">Money</b> tab. The card shows the amount, what it covers, the sender, who reported it and <b class="gd-ui">Open the screenshot</b>, and says what <b class="gd-ui">Confirm received</b> will record (for both, the deposit part is the deposit still owed by e-Transfer and the rest is the rental and fees).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">In the bank: type the <b class="gd-ui">Bank reference (optional)</b>, then <b class="gd-ui">Confirm received</b>. It is recorded as Record a payment does (method e-Transfer; your single limit applies) and a booking waiting for payment with nothing open is confirmed. The screenshot becomes the payment&#39;s proof.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Not there: <b class="gd-ui">Not received</b>, say why, <b class="gd-ui">Send back to the rep</b>. Nothing is recorded; the rep is told.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">You never check an e-Transfer you reported yourself.</div></li></ol></div><p class="gd-p">The bank&#39;s e-Transfer emails and the Interac texts to our phone line make the same <b class="gd-ui">Check e-Transfer</b> by themselves: the site finds the booking from the booking number in the e-Transfer message, or from the renter&#39;s open e-Transfer request of that amount. Its card says it came from the bank email (with &quot;sender checked&quot; when Google confirmed the email came from Interac). Check the bank and confirm it in one tap as above. Nothing is recorded until you do.</p></section><section class="gd-task" id="finance-match-e-transfer" data-gd-task><h2 class="gd-h2">Match e-Transfer</h2><p class="gd-p">An e-Transfer arrived and the site could not find its booking (no booking number in the message, or two bookings could fit). You get an email and a To do titled Match e-Transfer, with the amount, the sender, the message and why.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Find the booking (the sender&#39;s name, the amount, the date), then press <b class="gd-ui">Match to a booking</b> and type its number. It becomes a <b class="gd-ui">Check e-Transfer</b> on that booking: confirm it there.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Not for a booking (a refund from a supplier, the owner moving money): <b class="gd-ui">Not a booking payment</b>, say what it is. Nothing is recorded.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A <b class="gd-ui">Check e-Transfer</b> you send back with <b class="gd-ui">Not received</b> comes back here to match again, so no e-Transfer is left without a To do.</div></li></ol></div></section><section class="gd-task" id="finance-407-etr-statements" data-gd-task><h2 class="gd-h2">407 ETR statements</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Read the statement PDF or its CSV download (the PDF and the CSV of one statement are the same trips: read one of them).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Each trip is read from its column: the date and the entry time, the plate (from its own column, or the Licence Plate line above its trips), the entry and the exit, and the toll with its camera and trip toll charges. The line&#39;s amount is what the renter owes for the trip; Of which fees is the camera and trip toll charges. A distance is never read as money.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The monthly account fee and a late payment charge are not trips: they are listed under the read as left out.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">A credit or a reversal is left out and said. A line whose charges do not add up to its total is marked for you to check.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Each trip goes to whoever had the car at that minute. Within the boundary margin of Program settings (30 minutes) of a rental&#39;s start or end, a person confirms who had it; nothing is charged by itself there.</div></li></ol></div></section><section class="gd-task" id="finance-log-an-expense-from-the-receipt" data-gd-task><h2 class="gd-h2">Log an expense from the receipt</h2><p class="gd-p"><b class="gd-ui">Finance</b> &gt; <b class="gd-ui">Maintenance and expenses</b> &gt; <b class="gd-ui">Expenses</b>, on a phone or a computer.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Take a photo</b> (or <b class="gd-ui">Upload photos</b>). Add more photos of the same receipt if it is long.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The amount before tax, the HST, the date, the shop, the category and the car are read from the photo. Check each one; anything not read clearly is said above the fields.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Who pays: the car&#39;s owner (it goes on their next statement as a cost, with the receipt in their documents, and they get an email) or CarmaCars (a company expense on the car). Tick <b class="gd-ui">I paid with my own money</b> to be paid back.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Press <b class="gd-ui">Save</b>. The expense is listed under Logged from receipts, with its photos.</div></li></ol></div></section><section class="gd-task" id="finance-winter-tire-fee-on-a-rental" data-gd-task><h2 class="gd-h2">Winter tire fee on a rental</h2><p class="gd-p">Open the booking&#39;s <b class="gd-ui">Money</b> tab. The <b class="gd-ui">Winter tire fee</b> card, with the other fees, sets this rental&#39;s rate a day (0 removes the tires) and, if needed, a cap for the rental, with the reason.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">It works on a rental the renter pays and on an insurer-billed rental (the tires are then one of the charges on the insurer&#39;s invoice).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The change is kept in the booking&#39;s history with who made it and why, and the total is worked out again. The renter of a rental they pay gets an email.</div></li></ol></div></section><section class="gd-task" id="finance-insurance-replacements" data-gd-task><h2 class="gd-h2">Insurance replacements</h2><p class="gd-p"><b class="gd-ui">Money</b> &gt; <b class="gd-ui">Insurance replacements</b> (customer service: the button on Bookings) lists every rental an insurer pays for, with its claim, car, dates, invoice versions, what was billed, approved and paid, and the aging.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Add an insurance replacement</b>: the renter&#39;s name, the insurer and claim, and the dates are enough. <b class="gd-ui">Paste text</b> reads an adjuster&#39;s email for you to check (<b class="gd-ui">Use these</b>). A car not in the fleet is typed in (year, make and model; the plate when known) and stays off the calendar and owner notices. Type the rate a day or the total: the other fills in. Dates in the past are fine: the rental stays open (on rent) until closed by hand.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">On the rental, change any field of the invoice, then <b class="gd-ui">Send as an estimate</b> or <b class="gd-ui">Send the invoice</b>, as often as needed: each send is a version with its PDF and what changed. <b class="gd-ui">Extend</b> moves the return when the insurer authorizes more days, also to a date already passed. <b class="gd-ui">View PDF (latest)</b> shows the latest changes; <b class="gd-ui">Agreement and invoice (one PDF)</b> downloads the Blind Spot agreement and the invoice as one file. <b class="gd-ui">This invoice differs from the booking</b> means the booking changed: press <b class="gd-ui">Use the booking&#39;s figures</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Set the status</b> on the claim (Call back needed, Email sent, Still negotiating with insurer, Cheque mailed or Paid, with a note): the list shows it. <b class="gd-ui">Add a note</b> (kept with its date and your name), mark the cheque mailed with its date and, when it arrives, <b class="gd-ui">Mark the cheque arrived and paid</b> (Finance or an Admin: it records the payment). <b class="gd-ui">Record a payment</b> (cheque, e-Transfer, direct deposit; part payments too), <b class="gd-ui">Approved amount</b>, <b class="gd-ui">Negotiating</b> and <b class="gd-ui">Write off the rest</b> with the reason. Customer service adds and edits rentals; Finance sends invoices and records the money.</div></li></ol></div></section><section class="gd-task" id="finance-when-an-insurer-s-mail-server-refuses-our-email-release-51" data-gd-task><h2 class="gd-h2">When an insurer&#39;s mail server refuses our email (release 51)</h2><p class="gd-p">Some insurers&#39; mailboxes accept only senders on their list. Their server then sends back a bounce email. The site reads it, marks that version <b class="gd-ui">bounced</b> under <b class="gd-ui">Versions sent</b> with the reason, and writes it in the claim history.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">If the insurer has a general claims email (Settings, Insurers), the same invoice or estimate goes again there at once, one time.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Admin gets one urgent To do, &quot;Insurer email bounced&quot;, with the reason, the adjuster, the insurer&#39;s claims contact and an allowlist request ready to copy. Send it from the Blind Spot email, or call the adjuster.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Each version shows how each email went: queued, sent, delivered (no bounce in 24 hours), bounced or failed.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A refusal like this is the insurer&#39;s setting, not ours: the email passed every check on our side. It stops once they add our sender address to their list.</div></aside></section>');
-- GUIDES 6360 END
