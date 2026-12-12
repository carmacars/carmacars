-- 6615 (REQ-1064, Dec 12): an e-Transfer notice set aside ("not a booking payment") can be put right. Dec 12: two notices were
-- set aside with the wrong reason ("Boook money") and nothing could correct them.
--   etransfer_receipt_decide: decision ignore on a notice already set aside corrects its reason; match works on it too;
--   decision reopen puts it back on the list with a new Match To do (reason required, kept in the log).
--   money_in_unmatched (Finance > Unmatched, Set aside view): lists the e-Transfer notices set aside, with Put back.
--   The connector preview says what reopen does.
-- Starts from the live definitions (5350 for the decide function; the others patched on their live text).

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
  -- 6615: a notice set aside can be corrected (ignore again with the right reason), matched, or put back (reopen)
  if r.status not in ('unmatched', 'ignored') then
    raise exception 'e-Transfer % is already %', r.receipt_number, case r.status when 'ignored' then 'marked not a booking payment' else r.status || ' to a booking' end using errcode = '23514';
  end if;
  if v_dec = 'reopen' then
    if r.status <> 'ignored' then raise exception 'e-Transfer % is not set aside: nothing to put back', r.receipt_number using errcode = '23514'; end if;
    if v_reason is null or length(v_reason) < 5 then raise exception 'Say why it goes back on the list (5 characters or more)' using errcode = '22023'; end if;
    if length(v_reason) > 500 then raise exception 'The reason is too long (500 characters at most)' using errcode = '22023'; end if;
    v := app.etransfer_receipt_unmatched(r.id, 'Put back on the list by ' || v_name || ': ' || v_reason);
    update etransfer_receipts set ignore_reason = null, decided_by = p_by where id = r.id;
  elsif v_dec = 'ignore' then
    if v_reason is null or length(v_reason) < 5 then raise exception 'Say why it is not a booking payment (5 characters or more)' using errcode = '22023'; end if;
    if length(v_reason) > 500 then raise exception 'The reason is too long (500 characters at most)' using errcode = '22023'; end if;
    update etransfer_receipts set status = 'ignored', ignore_reason = v_reason, decided_by = p_by where id = r.id returning * into r;
    v := jsonb_build_object('ok', true, 'id', r.id, 'receipt_number', r.receipt_number, 'status', r.status);
  elsif v_dec = 'match' then
    select * into b from bookings where id::text = coalesce(p ->> 'booking', '') or booking_number = upper(btrim(coalesce(p ->> 'booking', '')));
    if b.id is null then raise exception 'Booking not found: give its number, for example CC-10482' using errcode = 'P0002'; end if;
    v := app.etransfer_receipt_attach(r.id, b.id, p_by, 'matched by ' || v_name, p ->> 'covers');
  else
    raise exception 'decision: match, ignore or reopen' using errcode = '22023';
  end if;
  if v_dec <> 'reopen' then
  update tasks set status = 'done', completed_at = now(), completed_by = p_by,
         completion_note = left(case v_dec when 'ignore' then 'Not a booking payment: ' || v_reason else 'Matched to ' || b.booking_number end, 500), wake_at = null
   where id = any (r.todo_task_ids) and status in ('open', 'in_progress', 'waiting');
  end if;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'etransfer_receipt_' || v_dec, 'etransfer_receipts', r.id::text, jsonb_build_object('booking_id', b.id, 'reason', v_reason, 'result', v));
  return v;
end $$;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text[], p_new text[]) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  for n in 1 .. array_length(p_old, 1) loop
    if position(p_old[n] in d) = 0 then raise exception '6615: the text to change was not found in %: %', p_sig, left(p_old[n], 120); end if;
    d := replace(d, p_old[n], p_new[n]);
  end loop;
  execute d;
end $$;

-- the Set aside view of Finance > Unmatched also lists the e-Transfer notices set aside (newest first, 200 at most)
select pg_temp.patch_fn('app.money_in_unmatched(uuid, jsonb)'::regprocedure,
  array['    ''counts'', jsonb_build_object('],
  array['    ''etransfers_set_aside'', case when v_status = ''set_aside'' and app.user_runs_finance(p_by) then coalesce((select jsonb_agg(jsonb_build_object(''receipt_number'', x.receipt_number,
         ''sender_name'', x.sender_name, ''amount_cents'', x.amount_cents, ''sent_at'', x.sent_at, ''bank_reference'', x.bank_reference, ''reason'', x.ignore_reason) order by x.sent_at desc)
       from (select * from etransfer_receipts e where e.status = ''ignored'' order by e.sent_at desc nulls last limit 200) x), ''[]''::jsonb) else ''[]''::jsonb end,
    ''counts'', jsonb_build_object(']);

-- the connector preview of etransfer_receipt_match names a reopen (the function that writes previews, found by its text)
do $$
declare f regprocedure;
begin
  select p.oid::regprocedure into f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and p.prosrc like '%Mark e-Transfer %s not a booking payment%' limit 1;
  if f is null then raise exception '6615: the etransfer_receipt_match preview text was not found'; end if;
  perform pg_temp.patch_fn(f,
    array['when ''etransfer_receipt_match'' then case when lower(coalesce(v_args ->> ''decision'', ''match'')) = ''ignore'''],
    array['when ''etransfer_receipt_match'' then case when lower(coalesce(v_args ->> ''decision'', ''match'')) = ''reopen''
              then format(''Put e-Transfer %s back on the list with a Match To do: "%s". Nothing is recorded.'', v_args ->> ''receipt'', v_args ->> ''reason'')
            when lower(coalesce(v_args ->> ''decision'', ''match'')) = ''ignore''']);
end $$;

-- GUIDES 6615 START (generated by supabase/seed/gen-guides.mjs from docs/guides/content; do not edit by hand)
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

> Tip: In the work queue, **Match again** retries the match after a fix. Renters matched with high confidence still wait for their dispute: a notice is charged only after its dispute is lost.

![The work queue: Unmatched, Needs review, Matched not charged and Disputed, with each notice''s plate, date, amount and match.](/guides/img/va-finance-03-tolls-desktop-37b6f99c.jpg "desktop; size: 1230 540; address: carmacars.ca/va/tolls; pins: 1 23.6 12.2")

## Dispute first, then pay

Every toll, parking and traffic ticket is disputed with the issuer before anyone pays it, whatever the amount. Never pay a notice straight away.

1. A new notice makes a Finance To do: **Dispute a toll or ticket before anyone pays**. Open the notice (**Tolls and tickets**, then **Steps and links** on its row, or the To do''s button). The card **Dispute first, then pay** lists the five steps, which one is next, and every link: the issuer''s page to dispute or pay, the notice itself, the booking, its Money tab (the deposit and the invoice) and its deposit review.
2. Step 1: open the issuer''s page and file the dispute with the facts from the booking. Then press **I filed the dispute** and type the grounds and the number the issuer gave.
3. Step 2: tie the notice to its booking (**Match again**).
4. Step 3: when the issuer decides, press **Dispute won** (the notice closes, nobody pays) or **Dispute lost** (the issuer kept it). Type what it decided.
5. Step 4, lost only: an Admin To do **Pay a ticket** opens. The Admin pays it on the issuer''s page and records the payment. You never pay a notice yourself.
6. Step 5: press **Charge the renter**. The amount is taken from the booking''s deposit first, and what the deposit does not cover is billed on the renter''s invoice, with the notice and the administration fee.

> Good to know: Paying the issuer, CarmaCars paying, billing an owner and charging a renter are all refused while the dispute is open or won. The Finance agent follows the same card.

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
4. **Authorized and billed** on the rental shows what the insurer authorized (rate, days, total, day, reference), what we entered on the invoice and the difference, with a warning when we are above it. **Record an authorization** adds the insurer''s new figures; **Extend** adds one for each extension. **Authorized vs billed** on the list downloads every rental as CSV or PDF.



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

> Tip: In the work queue, **Match again** retries the match after a fix. Renters matched with high confidence still wait for their dispute: a notice is charged only after its dispute is lost.

![The work queue: Unmatched, Needs review, Matched not charged and Disputed, with each notice''s plate, date, amount and match.](/guides/img/va-finance-03-tolls-desktop-37b6f99c.jpg "desktop; size: 1230 540; address: carmacars.ca/va/tolls; pins: 1 23.6 12.2")

## Dispute first, then pay

Every toll, parking and traffic ticket is disputed with the issuer before anyone pays it, whatever the amount. Never pay a notice straight away.

1. A new notice makes a Finance To do: **Dispute a toll or ticket before anyone pays**. Open the notice (**Tolls and tickets**, then **Steps and links** on its row, or the To do''s button). The card **Dispute first, then pay** lists the five steps, which one is next, and every link: the issuer''s page to dispute or pay, the notice itself, the booking, its Money tab (the deposit and the invoice) and its deposit review.
2. Step 1: open the issuer''s page and file the dispute with the facts from the booking. Then press **I filed the dispute** and type the grounds and the number the issuer gave.
3. Step 2: tie the notice to its booking (**Match again**).
4. Step 3: when the issuer decides, press **Dispute won** (the notice closes, nobody pays) or **Dispute lost** (the issuer kept it). Type what it decided.
5. Step 4, lost only: an Admin To do **Pay a ticket** opens. The Admin pays it on the issuer''s page and records the payment. You never pay a notice yourself.
6. Step 5: press **Charge the renter**. The amount is taken from the booking''s deposit first, and what the deposit does not cover is billed on the renter''s invoice, with the notice and the administration fee.

> Good to know: Paying the issuer, CarmaCars paying, billing an owner and charging a renter are all refused while the dispute is open or won. The Finance agent follows the same card.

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
2. Not for a booking (a refund from a supplier, the owner moving money): **Not a booking payment**, say what it is. Nothing is recorded. Set aside by mistake or with the wrong reason: **Finance** > **Unmatched**, **Set aside**, under e-Transfer notices set aside type the right reason, then **Change the reason** or **Put back** (it comes back here to match).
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
4. **Authorized and billed** on the rental shows what the insurer authorized (rate, days, total, day, reference), what we entered on the invoice and the difference, with a warning when we are above it. **Record an authorization** adds the insurer''s new figures; **Extend** adds one for each extension. **Authorized vs billed** on the list downloads every rental as CSV or PDF.



## When an insurer''s mail server refuses our email (release 51)

Some insurers'' mailboxes accept only senders on their list. Their server then sends back a bounce email. The site reads it, marks that version **bounced** under **Versions sent** with the reason, and writes it in the claim history.

1. If the insurer has a general claims email (Settings, Insurers), the same invoice or estimate goes again there at once, one time.
2. Admin gets one urgent To do, "Insurer email bounced", with the reason, the adjuster, the insurer''s claims contact and an allowlist request ready to copy. Send it from the Blind Spot email, or call the adjuster.
3. Each version shows how each email went: queued, sent, delivered (no bounce in 24 hours), bounced or failed.

> Good to know: A refusal like this is the insurer''s setting, not ours: the email passed every check on our side. It stops once they add our sender address to their list.',
  '<p class="gd-p">You keep the money right: payments, deposits and refunds, toll notices, processor payouts and Turo trips. There is no commission for Finance, but your help is credited on the booking (Helped by) and on your scorecard.</p><p class="gd-p">Your rail: Queue, Today, Money, Tolls and tickets, Turo trips, Find a renter, Calendar and Scorecard. <b class="gd-ui">Money</b> opens with a row of tabs on top, as in Admin: <b class="gd-ui">To handle</b> (payments, deposits, refunds), <b class="gd-ui">By day</b> (with Today, 7 days, 30 days and 90 days), <b class="gd-ui">All payments</b>, <b class="gd-ui">Refunds</b>, <b class="gd-ui">Deposits</b> and <b class="gd-ui">Reconciliation</b>. <b class="gd-ui">Owner money</b> lists every owner invoice and owner statement. The old Payments by day and Reconciliation addresses open their tabs.</p><section class="gd-task" id="finance-your-queue" data-gd-task><h2 class="gd-h2">Your queue</h2><p class="gd-p">Finance tasks include failed owner debits, toll notices with no match, statements to review and refunds to issue.</p><div class="gd-figblock"><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/940"><img src="/guides/img/va-finance-01-queue-desktop-2f37513d.jpg" alt="The lanes show what Finance handles: payments to fix, refunds waiting, tolls and tickets, deposits to settle and owner statements. Money today counts them below." loading="lazy" decoding="async" width="1230" height="940"><span class="gd-pin" style="left:20.3%;top:24.3%" aria-hidden="true">1</span></div></div><figcaption>The lanes show what Finance handles: payments to fix, refunds waiting, tolls and tickets, deposits to settle and owner statements. Money today counts them below.</figcaption></figure></div></section><section class="gd-task" id="finance-payments-by-day" data-gd-task><h2 class="gd-h2">Payments by day</h2><p class="gd-p"><b class="gd-ui">Money</b>, the <b class="gd-ui">By day</b> tab, is your day in one screen: every payment and refund, by method, with the cash drawer and the refunds to decide.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Choose From and To (today by default) and tick the methods you want (card, e-Transfer, cash, cheque, platform payout, insurer and others; none ticked shows all), then press <b class="gd-ui">Show</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Totals by method: received, refunded and net. Each day: the same by method, the cash expected in the drawer (cash received less cash given back) and the cash counted.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">At the end of the day count the drawer and press <b class="gd-ui">Record the count</b>. The difference shows &quot;balanced&quot;, or &quot;over&quot; or &quot;short&quot; with the amount.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Refunds waiting: every refund asked for anywhere (a cancellation, a booking, Finance), with the policy maths (paid, the tier, the percentage back, what is kept). Press <b class="gd-ui">Approve</b> or <b class="gd-ui">Decline</b> with the reason in the same row; above your limit it says an Admin approves. Approved: <b class="gd-ui">Issue the refund</b>.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Export CSV</b> gives the same rows for the bank or the bookkeeper: refunds as negative amounts, holds marked as not money in.</div></li></ol></div></section><section class="gd-task" id="finance-payments-deposits-refunds" data-gd-task><h2 class="gd-h2">Payments, deposits, refunds</h2><p class="gd-p"><b class="gd-ui">Money</b>, the <b class="gd-ui">To handle</b> tab.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Failed payments: each with the purpose, amount and the bank&#39;s reason.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Deposits to take before pickup, and deposits due back.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Refunds in progress. Press <b class="gd-ui">Request the refund</b> and choose What it refunds (the rental charge, delivery or pickup, kilometres, add-ons or other charges); above your limit it waits for an Admin. Then <b class="gd-ui">Issue the refund</b>.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Owner invoices that failed, and owner statements to prepare.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va/money</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/865"><img src="/guides/img/va-finance-02-money-desktop-486a8fbc.jpg" alt="" loading="lazy" decoding="async" width="1230" height="865"><span class="gd-pin" style="left:10.6%;top:60.3%" aria-hidden="true">1</span><span class="gd-pin" style="left:72.4%;top:21.6%" aria-hidden="true">2</span><span class="gd-pin" style="left:73.2%;top:33.8%" aria-hidden="true">3</span><span class="gd-pin" style="left:11%;top:45.9%" aria-hidden="true">4</span></div></div></figure></div></section><section class="gd-task" id="finance-a-payment-received-another-way" data-gd-task><h2 class="gd-h2">A payment received another way</h2><p class="gd-p">An owner or renter paid by e-Transfer, cheque, cash or bank transfer.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Owner invoice: on <b class="gd-ui">Payments, deposits, refunds</b>, find it under Owner invoices owing and press <b class="gd-ui">Record payment</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Renter: beside the failed payment, press <b class="gd-ui">Paid another way</b>. Or open the booking&#39;s Money tab: in Rental charges press Collect (the amount) rental, or in Security deposit Collect (the amount) deposit, choose <b class="gd-ui">Cash, e-Transfer or another way (record it)</b> and how it was paid, then record it. Each panel collects its own part only.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Choose Paid by, the Date received and the Reference (the cheque number for a cheque). Leave Amount empty for the full balance; type less for a partial payment.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Add the proof if you have it (a screenshot or a photo of the cheque), then press <b class="gd-ui">Record payment</b>.</div></li></ol></div><p class="gd-p">The invoice is marked paid or partly paid, the automatic debit stops for that amount and the owner gets a receipt. Above your single limit the payment needs an Admin. Recorded something wrong? Ask an Admin to void it; you cannot void a payment.</p><p class="gd-p">Each month&#39;s payments recorded by hand are listed under Reconciliation, with the totals by method, to check against the bank.</p><p class="gd-p">A pay link for the rental, the fees or the balance asks for what is owed and never more (release 48): the booking&#39;s total less every payment of it, refunds counted back. After a change to the total, the link is for the difference. A booking paid in full gets no balance link: anything on top is a later charge, with its reason. A new link replaces any open one for the booking&#39;s money, and a link still open when a payment lands is cancelled by itself (the booking history says so), so the renter is never charged twice.</p></section><section class="gd-task" id="finance-cards-holds-and-deposits-given-back" data-gd-task><h2 class="gd-h2">Cards, holds and deposits given back</h2><p class="gd-p">On the booking&#39;s Money tab.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">After the return, <b class="gd-ui">Charge the renter</b>: the Reason from the list (Other with its note), the Amount, and the line that says where the money comes from (the deposit hold while it is valid, else the card on file, else a pay link) before you press <b class="gd-ui">Charge $...</b>. Before the return, Rental charges, <b class="gd-ui">A later charge</b>, with the same reason list on the renter&#39;s receipt. A deposit that cannot be held: Security deposit, <b class="gd-ui">Charge the card on file as the deposit</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">A deposit hold, in the Security deposit panel: <b class="gd-ui">Keep part (damage/fees)</b> with the amount and the reason from the list (the rest is released), or <b class="gd-ui">Release</b>. <b class="gd-ui">Hold expired</b>: nothing can be kept from it; press <b class="gd-ui">Charge the card on file instead</b> (the amount and the reason are filled in). While the car is out, inside the toll window or while something is open, both wait for the settlement; an Admin may do it with the reason.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A deposit taken in cash or by e-Transfer is given back the same way: the task Give the deposit back the way it came; then press <b class="gd-ui">Returned</b> with the reference or receipt number.</div></li></ol></div></section><section class="gd-task" id="finance-settle-a-deposit" data-gd-task><h2 class="gd-h2">Settle a deposit</h2><p class="gd-p">The deposit is never given back by itself. Finance or an Admin settles it after the return: on the booking&#39;s Money tab, under Deposit, press <b class="gd-ui">Settle the deposit</b>. Issue the Check-out statement first.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The form shows the deposit, what is still available, the charges owed from the statement and what is taken from the deposit for them. What the deposit does not cover is charged to the card on file; with no card (or a card declined), the renter gets a pay link by email and text, and Finance has a task until it is paid.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Tolls and tickets can take up to 7 days to come in. Inside that window the whole rest of the deposit is filled in as the hold-back, until the window ends. To give it back sooner, tick Release now anyway: a toll that comes in later is charged to the card on file.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Something still open keeps the whole deposit: an incident, a claim, new damage at the return not priced, damage found later not billed, a toll or ticket on the car during the rental not matched or not charged, a card dispute, or charges not on a statement yet. The form lists them. Only an Admin can release part of it, with the reason; it is recorded.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Damage: an Admin keeps the whole deposit (<b class="gd-ui">Keep the whole deposit (damage)</b>) or bills a damage charge up to the $2,500 deductible. Ask an Admin, with the photos.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Press <b class="gd-ui">Settle</b>. The money moves at Airwallex at once: the charges are collected and what is not owed is refunded or the hold released. A step Airwallex refuses is tried again by itself, and Finance gets a task if it keeps failing.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A card hold lapses after about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise. While the car is out, or returned and not settled, the hold is collected in full a day and a half before it lapses: that keeps the money, and the settlement refunds what is not owed. A hold that lapses anyway is charged to the saved card, and Finance is told at once.</div></aside></section><section class="gd-task" id="finance-read-a-toll-notice" data-gd-task><h2 class="gd-h2">Read a toll notice</h2><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Tolls and tickets</b> and press <b class="gd-ui">Read a notice</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Choose the file: a PDF, a photo or a CSV, under 15 MB. Leave the reading profile to find it from the text.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Read it</b>. Then check each line beside the notice and fix what was read wrong.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Press <b class="gd-ui">Checked against the notice</b> on each line (<b class="gd-ui">Leave out</b> to skip one), then <b class="gd-ui">Save as checked</b> and <b class="gd-ui">Confirm and import</b>.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va/tolls/read</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/580"><img src="/guides/img/va-finance-04-tolls-read-desktop-aa04a6b2.jpg" alt="" loading="lazy" decoding="async" width="1230" height="580"><span class="gd-pin" style="left:19.5%;top:44.1%" aria-hidden="true">2</span><span class="gd-pin" style="left:4.1%;top:64.8%" aria-hidden="true">3</span><span class="gd-pin" style="left:4.1%;top:89.7%" aria-hidden="true">4</span></div></div></figure></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>In the work queue, <b class="gd-ui">Match again</b> retries the match after a fix. Renters matched with high confidence still wait for their dispute: a notice is charged only after its dispute is lost.</div></aside><div class="gd-figblock"><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va/tolls</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/540"><img src="/guides/img/va-finance-03-tolls-desktop-37b6f99c.jpg" alt="The work queue: Unmatched, Needs review, Matched not charged and Disputed, with each notice&#39;s plate, date, amount and match." loading="lazy" decoding="async" width="1230" height="540"><span class="gd-pin" style="left:23.6%;top:12.2%" aria-hidden="true">1</span></div></div><figcaption>The work queue: Unmatched, Needs review, Matched not charged and Disputed, with each notice&#39;s plate, date, amount and match.</figcaption></figure></div></section><section class="gd-task" id="finance-dispute-first-then-pay" data-gd-task><h2 class="gd-h2">Dispute first, then pay</h2><p class="gd-p">Every toll, parking and traffic ticket is disputed with the issuer before anyone pays it, whatever the amount. Never pay a notice straight away.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A new notice makes a Finance To do: <b class="gd-ui">Dispute a toll or ticket before anyone pays</b>. Open the notice (<b class="gd-ui">Tolls and tickets</b>, then <b class="gd-ui">Steps and links</b> on its row, or the To do&#39;s button). The card <b class="gd-ui">Dispute first, then pay</b> lists the five steps, which one is next, and every link: the issuer&#39;s page to dispute or pay, the notice itself, the booking, its Money tab (the deposit and the invoice) and its deposit review.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Step 1: open the issuer&#39;s page and file the dispute with the facts from the booking. Then press <b class="gd-ui">I filed the dispute</b> and type the grounds and the number the issuer gave.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Step 2: tie the notice to its booking (<b class="gd-ui">Match again</b>).</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Step 3: when the issuer decides, press <b class="gd-ui">Dispute won</b> (the notice closes, nobody pays) or <b class="gd-ui">Dispute lost</b> (the issuer kept it). Type what it decided.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Step 4, lost only: an Admin To do <b class="gd-ui">Pay a ticket</b> opens. The Admin pays it on the issuer&#39;s page and records the payment. You never pay a notice yourself.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">Step 5: press <b class="gd-ui">Charge the renter</b>. The amount is taken from the booking&#39;s deposit first, and what the deposit does not cover is billed on the renter&#39;s invoice, with the notice and the administration fee.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Paying the issuer, CarmaCars paying, billing an owner and charging a renter are all refused while the dispute is open or won. The Finance agent follows the same card.</div></aside></section><section class="gd-task" id="finance-reconciliation-and-turo-trips" data-gd-task><h2 class="gd-h2">Reconciliation and Turo trips</h2><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Money</b>, the <b class="gd-ui">Reconciliation</b> tab: press <b class="gd-ui">Record a processor payout</b>, then <b class="gd-ui">Match</b> it to the payments it contains. Anything still unmatched at the closing check goes to an Admin.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Turo trips</b>: press <b class="gd-ui">Add a trip</b> for one trip, or paste CSV rows and press <b class="gd-ui">Import</b>.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va/turo</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/540"><img src="/guides/img/va-finance-06-turo-desktop-b59cc7f9.jpg" alt="" loading="lazy" decoding="async" width="1230" height="540"><span class="gd-pin" style="left:95.1%;top:14.8%" aria-hidden="true">2</span></div></div></figure></div></section><section class="gd-task" id="finance-deposits-to-release" data-gd-task><h2 class="gd-h2">Deposits to release</h2><p class="gd-p">A deposit is never released by itself. Each morning the system puts one task in your queue for every deposit due back: &quot;Release the deposit for&quot; the booking, with the amount and the day it is due (7 business days after the check-out, or after the return when no check-out was recorded). On the day, and every day after, you and the Admins also get a notice in the portal. Nothing is emailed.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open the task: it opens the booking&#39;s <b class="gd-ui">Money</b> tab.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Settle the deposit: apply what is owed, hold back what an open item needs, release the rest.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The task closes by itself once nothing is left to give back.</div></li></ol></div><h3 class="gd-h3">Card payments outside the site</h3><p class="gd-p">On a booking&#39;s <b class="gd-ui">Money</b> tab: <b class="gd-ui">Record card payment</b> records a card taken in the Airwallex dashboard outside the site (the last 4 digits always; an Airwallex payment id, int_..., checks it, and a deposit hold needs it). On a credit card coverage rental the whole rental is paid on the same card: another card is refused with the reason, and only an Admin can allow another one.</p></section><section class="gd-task" id="finance-deposit-holds-and-partner-invoices-release-28" data-gd-task><h2 class="gd-h2">Deposit holds and partner invoices (release 28)</h2><p class="gd-p">Deposits stay as holds with Airwallex and are never captured by itself. A job re-authorizes a hold by itself about 24 hours before it expires; when it cannot, you get the alert <b class="gd-ui">Deposit hold not re-authorized</b>. A <b class="gd-ui">The deposit hold expires soon</b> To do opens the booking: <b class="gd-ui">Re-authorize the hold</b> places a new hold on the saved card and releases the old one; or <b class="gd-ui">Keep part (damage/fees)</b> for only what is owed. A deposit not taken yet: in the Security deposit panel, <b class="gd-ui">Hold on the card on file</b>. Under <b class="gd-ui">Money</b> &gt; <b class="gd-ui">Partner invoices</b> you write invoices to body shops, tow trucks and storage yards for their kickback, send them, record the cheques and e-Transfers that come in, and export the CSV for the bookkeeper.</p></section><section class="gd-task" id="finance-kickbacks-and-repairs" data-gd-task><h2 class="gd-h2">Kickbacks and repairs</h2><p class="gd-p"><b class="gd-ui">Money</b> &gt; <b class="gd-ui">Kickbacks and repairs</b>: the kickbacks received on partner invoices (before HST) and the repair costs paid by CarmaCars for a period, by owner and by car, with the CSV. An invoice with no car counts nowhere until you choose it: open the invoice under <b class="gd-ui">Partner invoices</b> and press <b class="gd-ui">Choose the car</b>. Add a repair cost with <b class="gd-ui">Add a repair cost</b>; Fleet adds them on the car&#39;s page too.</p><h3 class="gd-h3">A debit deposit&#39;s card fee</h3><p class="gd-p">A deposit charged (not held) on a debit or prepaid card carries the non-refundable <b class="gd-ui">Card processing fee for a debit deposit</b>, shown on its line in the history and on the receipt. The deposit refund returns the deposit only.</p></section><section class="gd-task" id="finance-partners-the-timesheet-and-ended-trips" data-gd-task><h2 class="gd-h2">Partners, the timesheet and ended trips</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Finance</b> &gt; <b class="gd-ui">Owner money</b>, the <b class="gd-ui">Rental partners</b> and <b class="gd-ui">Referral partners</b> tabs: the rental partners (their pages, cars, rates, invoices) and the referral partners (kickbacks, payments), with every action an Admin has there.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Hours</b> &gt; <b class="gd-ui">Timesheet</b>: the hours customer service, Fleet and Finance clocked. Add forgotten hours or void a wrong entry, with the reason.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Close ended trips</b>: mark trips that ended and were never closed, and choose the deposit decision. An Admin presses Release; nothing is released by itself.</div></li></ol></div></section><section class="gd-task" id="finance-deposit-review-double-check-tolls-and-tickets-then-bill-or-r" data-gd-task><h2 class="gd-h2">Deposit review: double-check, tolls and tickets, then bill or release</h2><p class="gd-p">Once Fleet signed every item of a returned booking you get a To do to double-check the deposit review. The deposit stays held until you signed every item too; only an Admin can release it earlier, with the reason.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Deposits</b> &gt; <b class="gd-ui">Deposit reviews</b> and open the booking.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Double-check</b> on each item: read Fleet&#39;s finding and the photos, then <b class="gd-ui">OK</b> or <b class="gd-ui">Issue</b> with the amount to bill. Someone else double-checks an item you signed for Fleet.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Highway tolls: open the toll operator&#39;s site from the review, search the plate for the rental dates, then double-check the item.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Tickets</b>: open each place in the list (its official lookup link), search the plate, and press <b class="gd-ui">None found</b> or <b class="gd-ui">A ticket</b>. A ticket is logged in <b class="gd-ui">Tolls and tickets</b> with the place and the plate and matched to the booking there. The Tickets item waits until every place is checked.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Then open <b class="gd-ui">Money</b> on the booking: bill what is owed with the charge after the return, or release the deposit.</div></li></ol></div><h3 class="gd-h3">Record a payment received</h3><p class="gd-p">Finance, then Record a payment, records cash, an e-Transfer, a cheque or a card typed in by hand in one short form: the booking number, what it is for (rental and fees, rental, fees, deposit or tip), how it came, the amount, your initials and a note. It goes on the booking at once (Money tab) with your initials in its note.</p><h3 class="gd-h3">Invoices in one place</h3><p class="gd-p">Finance, then Invoices, lists the three kinds. A renter&#39;s booking invoice opens by booking number. Owner invoices show the latest with their balance (an Admin can add a <b class="gd-ui">New owner invoice</b> from there). Insurer invoices show the latest with their PDF (an Admin drafts them from a booking billed to an insurer). Each links to its own page; nothing moved.</p><h3 class="gd-h3">The sweep, Monday, Wednesday and Friday</h3><p class="gd-p">On each sweep day a To do <b class="gd-ui">Deposit check sweep</b> lists every plate returned since the last sweep and every booking still inside the toll and ticket window. <b class="gd-ui">Deposit reviews</b> &gt; <b class="gd-ui">This sweep</b> shows them by plate with every link, so you check them in one go. The days are in Program settings.</p><p class="gd-p">The top of <b class="gd-ui">This sweep</b> shows <b class="gd-ui">Next check</b> (the next sweep day), our RIN with <b class="gd-ui">Copy RIN</b>, <b class="gd-ui">Open the 407 ETR account</b> (check the plate and download the statement there), <b class="gd-ui">Upload a statement or screenshot</b>, and one button for each city or region&#39;s ticket page. A statement or a screenshot you upload is read and each line is matched to the booking that had the car. A line that matches no booking goes to the Admin at once as an urgent To do.</p><h3 class="gd-h3">Countdowns</h3><p class="gd-p"><b class="gd-ui">Deposits</b> &gt; <b class="gd-ui">Countdowns</b> (and the top of <b class="gd-ui">To handle</b>, and each booking) shows the time left before each deposit hold expires (with when the automatic re-authorization runs, 24 hours before), before each deposit is due back to the renter, and before the next payment of a weekly, biweekly or monthly plan. Red is within 24 hours or late, amber within 48. Sort by any column. You get an alert at 48 and 24 hours, and the counts are in your morning digest.</p><h3 class="gd-h3">Do sales too</h3><p class="gd-p">Under <b class="gd-ui">My numbers</b> &gt; <b class="gd-ui">Do sales too</b>, press <b class="gd-ui">I want to do sales too</b>: the Sales path is added to your academy (your Finance work is never held by it), and the Sales pages open once you pass it.</p></section><section class="gd-task" id="finance-the-fuel-line-on-the-deposit-review-release-35" data-gd-task><h2 class="gd-h2">The fuel line on the deposit review (release 35)</h2><p class="gd-p">The fuel item shows <b class="gd-ui">Suggested</b> with its working: the tank x the fuel missing x the pump price x 1.25, plus the $20 refuelling fee. It is a line on the return charges, never charged by itself: sign the item, then bill it with the rest from the booking&#39;s Money. A pump receipt still wins: enter it when the car was filled up.</p></section><section class="gd-task" id="finance-statements-and-payroll-release-35" data-gd-task><h2 class="gd-h2">Statements and payroll (release 35)</h2><ul class="gd-ul"><li>Statements cover the 8th to the 7th, paid on the 10th; amounts not yet collected from the renter are listed apart and paid on the statement after they come in.</li><li>Payroll every two weeks: prepare the run with any bonus or deduction and its reason, then send it for approval. An Admin approves and records the payments.</li><li>Field spending (release 50): each expense says whose money paid. You get an alert for each one. To approve their own money, first choose who it is for: <b class="gd-ui">Billed to a renter&#39;s rental</b> (type the booking number: you get a To do to add the charge and take it from the deposit when it is settled), <b class="gd-ui">Not on rental: employee driving</b> (type the employee&#39;s name) or <b class="gd-ui">Our own expense</b>, and check the car&#39;s plate. It never goes on an owner&#39;s statement. Then <b class="gd-ui">Approve</b>, or <b class="gd-ui">Decline</b> with the reason (the person sees it). Own money is then owed to the person: <b class="gd-ui">Reimbursements owed</b> on Payroll and Field spending lists it per person; press <b class="gd-ui">Mark paid back</b> once it is paid with their pay.</li><li>Email: Settings, Usage shows the real daily capacity of our sending services together; nothing to count by hand.</li></ul></section><section class="gd-task" id="finance-calls-first-texts-after-release-37" data-gd-task><h2 class="gd-h2">Calls first, texts after (release 37)</h2><p class="gd-p">Your main priority is always to be on the phone with people.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Answer a ringing call before anything else, and return a missed call at once.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Call before you text.</b> On a lead, a renter or a booking, <b class="gd-ui">Call</b> is the first button and <b class="gd-ui">Text</b> the second.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A text is a follow-up: after a call attempt (no answer, a voicemail left), or when the person asked for a text.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">On your To do and on <b class="gd-ui">Unanswered</b>, missed calls and call-backs are listed above unanswered texts.</div></li></ol></div></section><section class="gd-task" id="finance-a-late-return-is-a-choice-release-42" data-gd-task><h2 class="gd-h2">A late return is a choice (release 42)</h2><p class="gd-p">A car that comes back after the grace period is never charged by itself. The booking shows <b class="gd-ui">Late return</b> with how late the car was and five choices, each with what it costs:</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Charge as an extension</b>: every started day late at the booking&#39;s daily rate, as an extension would have cost.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Charge extra days</b>: you choose the days, from 1 up to the started days, at the daily rate.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Charge the late return fee</b>: the fee of the rental terms (whole days at the daily rate, the started hours after them at the hourly fee, capped a day).</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Charge a custom amount</b>: type the amount before tax and what it is for. The renter sees the reason.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Waive it</b>: no charge, with the reason.</div></li></ol></div><p class="gd-p">Press <b class="gd-ui">Save the late return charge</b>. The charge goes on the return statement and is taken as every return charge is: from the deposit, then the card on file, then a pay link. The renter gets a message on the booking that says what was chosen, and the booking history keeps who chose and why.</p><p class="gd-p">Until someone chooses, nothing is charged for the late return and Fleet has the To do &quot;Late return: choose the charge&quot;. Field staff can choose on the return screen as they complete the return.</p><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A custom amount above your single limit, and a waiver by anyone other than an Admin, Finance or Fleet, waits for an Admin: they get the To do &quot;Late return: approve the charge&quot; and press <b class="gd-ui">Approve as asked</b>, or choose another way. Only an Admin changes a late return that is already decided, and not once it is on a statement or paid.</div></aside></section><section class="gd-task" id="finance-payments-by-e-transfer-or-cash-deposits-and-tips" data-gd-task><h2 class="gd-h2">Payments by e-Transfer or cash, deposits and tips</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Record a payment</b>: a payment of the whole total pays every line of the booking (the rental, short notice, the young driver fee, the Protection Plan), whichever part you record it for. When nothing is open, a booking waiting for payment is confirmed by itself.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">The deposit by e-Transfer or cash is doubled</b>: twice the car&#39;s deposit by default (Program settings). The Security deposit card shows both amounts (&quot;Credit card hold $300.00; e-Transfer or cash $600.00 (2x)&quot;), and the renter sees them on the offer and the pay page before paying.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Collect the deposit</b> &gt; Cash or e-Transfer: leave the amount empty to take what is owed. Less is recorded as a part (the card says <b class="gd-ui">under, still owed $X</b> and <b class="gd-ui">Collect the $X still owed</b> takes the rest); more is held and given back with the deposit (<b class="gd-ui">over, to return $X</b>).</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Change the deposit</b> on Edit booking (an Admin, with the reason), even while the booking waits for payment: the Money tab, the deposit link and Collect $X deposit follow at once.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Voided a deposit by mistake?</b> After the void the deposit is <b class="gd-ui">Not collected</b> again everywhere (the header too): record it again.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Tips</b>: the renter can add one when paying, on the receipt and from the after-trip email. A tip in cash or by e-Transfer: <b class="gd-ui">Tips</b> &gt; <b class="gd-ui">Record a tip</b>. Half goes to the booking&#39;s salesperson and half to the staff member at the handover; with no staff salesperson (a direct booking) CarmaCars keeps that half; one person who did both gets it all. An Admin can give one tip another split (<b class="gd-ui">All to ...</b>, <b class="gd-ui">Back to the usual split</b>). A tip is never part of the rental or the owner&#39;s share.</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">A greyed-out button says under it what to do first.</div></li></ol></div></section><section class="gd-task" id="finance-evidence-for-every-fee-release-48" data-gd-task><h2 class="gd-h2">Evidence for every fee (release 48)</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A fee waiting for its evidence stays off the statement; the rest goes as usual. Issuing a statement with only such a fee says what is missing.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">A To do in the Finance queue asks for a toll or ticket notice, a receipt or an invoice. Attach it on the Money tab (<b class="gd-ui">Attach evidence</b>).</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">When the evidence of a held fee arrives after the Check-out statement, you get <b class="gd-ui">Evidence attached: bill the fee that was waiting</b>: bill it from the Money tab.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Only an Admin charges a fee without its evidence, with the reason.</div></li></ol></div></section><section class="gd-task" id="finance-finance-dashboard-and-the-bank-release-49" data-gd-task><h2 class="gd-h2">Finance dashboard and the bank (release 49)</h2><p class="gd-p"><b class="gd-ui">Money</b> &gt; <b class="gd-ui">Finance</b> is the money of the business on one page, read only: each figure opens the page where it is worked.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Cash position</b>: the bank balance from the latest RBC import and <b class="gd-ui">Free cash</b>: all of that less the deposits held as cash, the owner payouts due, the refunds owed and the HST owed. An account whose balance is more than a week old is marked: import this week&#39;s download.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Money in</b> and <b class="gd-ui">Money out</b> for the month (Earlier month, Later month): rentals and charges taken, owner fees, insurers, tips (for the staff, never revenue); owner payouts due and paid on the 10th, commissions, expenses with HST and refunds.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Held for others</b>: deposits held as cash (owed back unless applied), deposit holds on cards (not money in the bank), what is kept back for claims and tolls, and refunds owed.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">HST</b> for the quarter: collected (renters, owners, insurers) less paid (expenses, payouts to registered owners) is what is owed. An Insurance Fee never carries HST: a line that does is listed in red to correct.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Renter balances overdue</b> (past the statement&#39;s 7 days) and <b class="gd-ui">Insurer invoices unpaid</b> by age (0 to 30, 31 to 60, 61 to 90, over 90 days).</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Twelve months</b>: money in, money out and net by month, beside the monthly statement&#39;s net where one is built.</div></li></ol></div><p class="gd-p"><b class="gd-ui">Bank lines</b> is the reconciliation:</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">In RBC online banking open the account, <b class="gd-ui">Download transactions</b>, CSV or OFX (OFX also has the balance), and drop the file on <b class="gd-ui">Import from RBC online banking</b>. The file stays on your computer; only its lines are saved, with the last four digits of the account. Importing the same days again adds nothing. With a CSV, type the balance shown in online banking.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">A line that fits exactly one record matches by itself: money in from a card payout, an e-Transfer, bank transfer or cheque recorded on a booking or owner invoice, or an insurer invoice; money out to an owner payout, a commission or referral partner payout, an expense or a refund sent by transfer.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">No match</b>: <b class="gd-ui">Match</b> shows the records that fit (amount, and a date within a few days), nearest first: pick one. Nothing fits: record the payment, payout or expense first, then match. <b class="gd-ui">Set aside</b> a bank fee or a transfer between CarmaCars accounts, saying what it is. <b class="gd-ui">Undo</b> takes a reason.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">A line with no match after two days is a To do for Finance and in the Finance morning email; matching it closes the To do. Every step is in the audit log.</div></li></ol></div></section><section class="gd-task" id="finance-check-e-transfer-release-49" data-gd-task><h2 class="gd-h2">Check e-Transfer (release 49)</h2><p class="gd-p">Sales reports an e-Transfer a renter sent, with the screenshot; nothing is recorded until you check the bank. You get an alert and a To do, <b class="gd-ui">Check e-Transfer</b>.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open the To do: the booking opens on its <b class="gd-ui">Money</b> tab. The card shows the amount, what it covers, the sender, who reported it and <b class="gd-ui">Open the screenshot</b>, and says what <b class="gd-ui">Confirm received</b> will record (for both, the deposit part is the deposit still owed by e-Transfer and the rest is the rental and fees).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">In the bank: type the <b class="gd-ui">Bank reference (optional)</b>, then <b class="gd-ui">Confirm received</b>. It is recorded as Record a payment does (method e-Transfer; your single limit applies) and a booking waiting for payment with nothing open is confirmed. The screenshot becomes the payment&#39;s proof.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Not there: <b class="gd-ui">Not received</b>, say why, <b class="gd-ui">Send back to the rep</b>. Nothing is recorded; the rep is told.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">You never check an e-Transfer you reported yourself.</div></li></ol></div><p class="gd-p">The bank&#39;s e-Transfer emails and the Interac texts to our phone line make the same <b class="gd-ui">Check e-Transfer</b> by themselves: the site finds the booking from the booking number in the e-Transfer message, or from the renter&#39;s open e-Transfer request of that amount. Its card says it came from the bank email (with &quot;sender checked&quot; when Google confirmed the email came from Interac). Check the bank and confirm it in one tap as above. Nothing is recorded until you do.</p></section><section class="gd-task" id="finance-match-e-transfer" data-gd-task><h2 class="gd-h2">Match e-Transfer</h2><p class="gd-p">An e-Transfer arrived and the site could not find its booking (no booking number in the message, or two bookings could fit). You get an email and a To do titled Match e-Transfer, with the amount, the sender, the message and why.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Find the booking (the sender&#39;s name, the amount, the date), then press <b class="gd-ui">Match to a booking</b> and type its number. It becomes a <b class="gd-ui">Check e-Transfer</b> on that booking: confirm it there.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Not for a booking (a refund from a supplier, the owner moving money): <b class="gd-ui">Not a booking payment</b>, say what it is. Nothing is recorded. Set aside by mistake or with the wrong reason: <b class="gd-ui">Finance</b> &gt; <b class="gd-ui">Unmatched</b>, <b class="gd-ui">Set aside</b>, under e-Transfer notices set aside type the right reason, then <b class="gd-ui">Change the reason</b> or <b class="gd-ui">Put back</b> (it comes back here to match).</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A <b class="gd-ui">Check e-Transfer</b> you send back with <b class="gd-ui">Not received</b> comes back here to match again, so no e-Transfer is left without a To do.</div></li></ol></div></section><section class="gd-task" id="finance-407-etr-statements" data-gd-task><h2 class="gd-h2">407 ETR statements</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Read the statement PDF or its CSV download (the PDF and the CSV of one statement are the same trips: read one of them).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Each trip is read from its column: the date and the entry time, the plate (from its own column, or the Licence Plate line above its trips), the entry and the exit, and the toll with its camera and trip toll charges. The line&#39;s amount is what the renter owes for the trip; Of which fees is the camera and trip toll charges. A distance is never read as money.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The monthly account fee and a late payment charge are not trips: they are listed under the read as left out.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">A credit or a reversal is left out and said. A line whose charges do not add up to its total is marked for you to check.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Each trip goes to whoever had the car at that minute. Within the boundary margin of Program settings (30 minutes) of a rental&#39;s start or end, a person confirms who had it; nothing is charged by itself there.</div></li></ol></div></section><section class="gd-task" id="finance-log-an-expense-from-the-receipt" data-gd-task><h2 class="gd-h2">Log an expense from the receipt</h2><p class="gd-p"><b class="gd-ui">Finance</b> &gt; <b class="gd-ui">Maintenance and expenses</b> &gt; <b class="gd-ui">Expenses</b>, on a phone or a computer.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Take a photo</b> (or <b class="gd-ui">Upload photos</b>). Add more photos of the same receipt if it is long.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The amount before tax, the HST, the date, the shop, the category and the car are read from the photo. Check each one; anything not read clearly is said above the fields.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Who pays: the car&#39;s owner (it goes on their next statement as a cost, with the receipt in their documents, and they get an email) or CarmaCars (a company expense on the car). Tick <b class="gd-ui">I paid with my own money</b> to be paid back.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Press <b class="gd-ui">Save</b>. The expense is listed under Logged from receipts, with its photos.</div></li></ol></div></section><section class="gd-task" id="finance-winter-tire-fee-on-a-rental" data-gd-task><h2 class="gd-h2">Winter tire fee on a rental</h2><p class="gd-p">Open the booking&#39;s <b class="gd-ui">Money</b> tab. The <b class="gd-ui">Winter tire fee</b> card, with the other fees, sets this rental&#39;s rate a day (0 removes the tires) and, if needed, a cap for the rental, with the reason.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">It works on a rental the renter pays and on an insurer-billed rental (the tires are then one of the charges on the insurer&#39;s invoice).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The change is kept in the booking&#39;s history with who made it and why, and the total is worked out again. The renter of a rental they pay gets an email.</div></li></ol></div></section><section class="gd-task" id="finance-insurance-replacements" data-gd-task><h2 class="gd-h2">Insurance replacements</h2><p class="gd-p"><b class="gd-ui">Money</b> &gt; <b class="gd-ui">Insurance replacements</b> (customer service: the button on Bookings) lists every rental an insurer pays for, with its claim, car, dates, invoice versions, what was billed, approved and paid, and the aging.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Add an insurance replacement</b>: the renter&#39;s name, the insurer and claim, and the dates are enough. <b class="gd-ui">Paste text</b> reads an adjuster&#39;s email for you to check (<b class="gd-ui">Use these</b>). A car not in the fleet is typed in (year, make and model; the plate when known) and stays off the calendar and owner notices. Type the rate a day or the total: the other fills in. Dates in the past are fine: the rental stays open (on rent) until closed by hand.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">On the rental, change any field of the invoice, then <b class="gd-ui">Send as an estimate</b> or <b class="gd-ui">Send the invoice</b>, as often as needed: each send is a version with its PDF and what changed. <b class="gd-ui">Extend</b> moves the return when the insurer authorizes more days, also to a date already passed. <b class="gd-ui">View PDF (latest)</b> shows the latest changes; <b class="gd-ui">Agreement and invoice (one PDF)</b> downloads the Blind Spot agreement and the invoice as one file. <b class="gd-ui">This invoice differs from the booking</b> means the booking changed: press <b class="gd-ui">Use the booking&#39;s figures</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Set the status</b> on the claim (Call back needed, Email sent, Still negotiating with insurer, Cheque mailed or Paid, with a note): the list shows it. <b class="gd-ui">Add a note</b> (kept with its date and your name), mark the cheque mailed with its date and, when it arrives, <b class="gd-ui">Mark the cheque arrived and paid</b> (Finance or an Admin: it records the payment). <b class="gd-ui">Record a payment</b> (cheque, e-Transfer, direct deposit; part payments too), <b class="gd-ui">Approved amount</b>, <b class="gd-ui">Negotiating</b> and <b class="gd-ui">Write off the rest</b> with the reason. Customer service adds and edits rentals; Finance sends invoices and records the money.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Authorized and billed</b> on the rental shows what the insurer authorized (rate, days, total, day, reference), what we entered on the invoice and the difference, with a warning when we are above it. <b class="gd-ui">Record an authorization</b> adds the insurer&#39;s new figures; <b class="gd-ui">Extend</b> adds one for each extension. <b class="gd-ui">Authorized vs billed</b> on the list downloads every rental as CSV or PDF.</div></li></ol></div></section><section class="gd-task" id="finance-when-an-insurer-s-mail-server-refuses-our-email-release-51" data-gd-task><h2 class="gd-h2">When an insurer&#39;s mail server refuses our email (release 51)</h2><p class="gd-p">Some insurers&#39; mailboxes accept only senders on their list. Their server then sends back a bounce email. The site reads it, marks that version <b class="gd-ui">bounced</b> under <b class="gd-ui">Versions sent</b> with the reason, and writes it in the claim history.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">If the insurer has a general claims email (Settings, Insurers), the same invoice or estimate goes again there at once, one time.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Admin gets one urgent To do, &quot;Insurer email bounced&quot;, with the reason, the adjuster, the insurer&#39;s claims contact and an allowlist request ready to copy. Send it from the Blind Spot email, or call the adjuster.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Each version shows how each email went: queued, sent, delivered (no bounce in 24 hours), bounced or failed.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A refusal like this is the insurer&#39;s setting, not ours: the email passed every check on our side. It stops once they add our sender address to their list.</div></aside></section>');
-- GUIDES 6615 END
