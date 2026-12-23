-- 7424 (REQ-1235, REQ-1265, REQ-1266, REQ-1267): what the live site still missed for insurance companies after 7362 and 7406 (Dec 23).
--   1. An email from someone at an insurer whose address is not saved (a colleague of the adjuster, the billing desk) was nobody's.
--      It is now the insurer's by the domain of the company's saved addresses, or by a domain that is the company's name (name or nameinsurance);
--      the adjuster is set only when the sender's name is theirs. The sender's address is never saved on an adjuster, so nothing is
--      ever sent to it. An email tied to a rental later is looked at again.
--   2. The rates before also count the daily rate of a paid insurer invoice when the rental has no authorized rate on record.
--   3. The claims card of an insurance call stays 15 minutes after the call (3 for other calls) and through a call of up to 90
--      minutes: Quo may report a call placed in its app only once it has ended, and insurers keep people on hold. Three newer calls no longer push it out of the pop-up.
-- No applied migration is edited: functions are replaced or patched in place (the patch refuses when the text is not found).
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7424: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. whose email it is
-- the company part of an address: "a@cc.intact.net" is intact.net; a personal mailbox is no company
create function app.email_company_domain(p_email text) returns text
language sql immutable as $$
  select case when x.d = any (array['gmail.com', 'googlemail.com', 'hotmail.com', 'hotmail.ca', 'outlook.com', 'live.com', 'live.ca', 'msn.com', 'yahoo.com', 'yahoo.ca', 'ymail.com',
                'icloud.com', 'me.com', 'mac.com', 'aol.com', 'proton.me', 'protonmail.com', 'gmx.com', 'mail.com', 'rogers.com', 'sympatico.ca', 'bell.net', 'shaw.ca', 'telus.net', 'cogeco.ca'])
              then null else x.d end
    from (select substring(lower(btrim(coalesce(p_email, ''))) from '@(?:[a-z0-9-]+\.)*?([a-z0-9-]+\.(?:(?:on|qc|bc|ab|gc|co)\.)?[a-z]{2,})$') as d) x
$$;
comment on function app.email_company_domain(text) is '7424 (REQ-1235): the company domain of an email address, without its subdomains. Null for a personal mailbox.';

create function app.insurer_for_email(p_from text, p_name text, p_booking uuid, p_automated boolean, out insurer_id uuid, out adjuster_id uuid)
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_domain text := app.email_company_domain(p_from);
  v_words text[] := array(select w from regexp_split_to_table(lower(coalesce(p_name, '')), '[^[:alpha:]]+') w where length(w) > 1);
  v_booking_insurer uuid := (select b.insurer_id from bookings b where b.id = p_booking);
begin
  if v_domain is null then return; end if;
  -- a renter or an owner who works at an insurer writes for themselves
  if app.comms_renter(p_from, null) is not null
     or exists (select 1 from owners o left join users u on u.id = o.user_id where lower(o.email) = lower(p_from) or lower(u.email) = lower(p_from)) then return; end if;
  select i.id, a.id into insurer_id, adjuster_id
    from insurers i
    left join lateral (select x.id from insurer_adjusters x
                        where x.insurer_id = i.id and x.is_active and cardinality(v_words) >= 2
                          and v_words <@ regexp_split_to_array(lower(coalesce(x.name, '')), '[^[:alpha:]]+')
                        order by x.updated_at desc limit 1) a on true
   where i.is_active
     and (v_domain in (app.email_company_domain(i.claims_email), app.email_company_domain(i.billing_email))
          or exists (select 1 from insurer_adjusters x where x.insurer_id = i.id and x.is_active and app.email_company_domain(x.email) = v_domain)
          or (length(split_part(i.name, ' ', 1)) >= 6
              and split_part(v_domain, '.', 1) in (lower(split_part(i.name, ' ', 1)), lower(split_part(i.name, ' ', 1)) || 'insurance')))
     and (not coalesce(p_automated, false) or i.id = v_booking_insurer)
   -- companies of one group share a domain: the rental's insurer, then the adjuster by name, then the latest rental
   order by (i.id is not distinct from v_booking_insurer) desc, (a.id is not null) desc,
            (select max(b.pickup_at) from bookings b where b.insurer_id = i.id) desc nulls last, i.id
   limit 1;
end $$;
comment on function app.insurer_for_email(text, text, uuid, boolean) is '7424 (REQ-1235): the insurer (and the adjuster, by name) of an email from an address not saved, by the company''s domain. An automated email only when its rental is that insurer''s.';

create or replace function app.insurer_email_owner() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_from text := lower(btrim(coalesce(new.from_address, '')));
  g record;
begin
  if new.insurer_id is null then
    select a.id, a.insurer_id into new.adjuster_id, new.insurer_id from insurer_adjusters a where lower(a.email) = v_from and a.is_active limit 1;
  end if;
  if new.insurer_id is null then
    select i.id into new.insurer_id from insurers i where i.is_active and v_from in (lower(coalesce(i.claims_email, '')), lower(coalesce(i.billing_email, ''))) limit 1;
  end if;
  if new.insurer_id is null or (new.adjuster_id is null and new.booking_id is not null) then
    select * into g from app.insurer_for_email(v_from, new.from_name, new.booking_id, new.automated);
    -- an insurer already known from the exact address only gives way to the insurer of the rental the email is on
    if g.insurer_id is not null and (new.insurer_id is null or g.insurer_id = new.insurer_id or g.insurer_id = (select b.insurer_id from bookings b where b.id = new.booking_id)) then
      new.insurer_id := g.insurer_id;
      new.adjuster_id := g.adjuster_id;
    end if;
  end if;
  return new;
end $$;
drop trigger insurer_email_owner on inbound_emails;
create trigger insurer_email_owner before insert or update of booking_id on inbound_emails for each row execute function app.insurer_email_owner();

create or replace function app.insurer_log_email() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if tg_op = 'UPDATE' then
    if (new.insurer_id, new.adjuster_id, new.booking_id) is not distinct from (old.insurer_id, old.adjuster_id, old.booking_id) then return null; end if;
    if new.insurer_id is distinct from old.insurer_id then delete from insurer_contact_log where kind = 'email' and source_id = new.id; end if;
  end if;
  if new.insurer_id is not null then
    perform app.insurer_log_contact(new.insurer_id, new.adjuster_id, new.booking_id, 'email', 'Email from them: ' || left(coalesce(nullif(btrim(new.subject), ''), '(no subject)'), 200), new.id, true, null, new.received_at);
  end if;
  return null;
end $$;
drop trigger insurer_log_email on inbound_emails;
create trigger insurer_log_email after insert or update of booking_id on inbound_emails for each row execute function app.insurer_log_email();

-- ================================================================ 2. the rates before, with what the insurer paid
create or replace function app.insurer_rate_history(p_insurer uuid, p_adjuster uuid default null) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with r as (
    select bk.id as booking_id, coalesce(a.class_code, v.class::text) as class_code, a.daily_rate_cents as rate,
           coalesce(a.authorized_on, app.local_date(a.created_at)) as on_day, a.created_at as at, a.seq
      from insurer_authorizations a join bookings bk on bk.id = a.booking_id left join vehicles v on v.id = bk.vehicle_id
     where bk.insurer_id = p_insurer and a.daily_rate_cents is not null and (p_adjuster is null or bk.insurer_adjuster_id = p_adjuster)
    union all
    -- a paid invoice of a rental with no authorized rate: the rental line as sent, its rate or its amount over the days authorized
    select bk.id, coalesce(bk.insurer_authorized_class, v.class::text), l.rate, app.local_date(ii.paid_at), ii.paid_at, 0
      from insurer_invoices ii join bookings bk on bk.id = ii.booking_id left join vehicles v on v.id = bk.vehicle_id
      cross join lateral (select coalesce((e ->> 'rate_cents')::bigint, round((e ->> 'amount_cents')::numeric / nullif(coalesce((e ->> 'quantity')::numeric, bk.insurer_authorized_days), 0))::bigint) as rate
                            from jsonb_array_elements(ii.lines) with ordinality x(e, o)
                           where e ->> 'description' ~* '^(replacement rental|rental charge)' order by o limit 1) l
     where ii.insurer_id = p_insurer and ii.status = 'paid' and ii.paid_at is not null and l.rate > 0 and (p_adjuster is null or bk.insurer_adjuster_id = p_adjuster)
       and not exists (select 1 from insurer_authorizations a where a.booking_id = bk.id and a.daily_rate_cents is not null))
  select coalesce(jsonb_agg(jsonb_build_object('class_code', g.class_code, 'class_label', (select vc.label from vehicle_classes vc where vc.code = g.class_code),
           'lines', g.n, 'bookings', g.bookings, 'min_rate_cents', g.lo, 'max_rate_cents', g.hi, 'last_rate_cents', g.last_rate, 'last_on', g.last_on)
           order by g.class_code nulls last), '[]'::jsonb)
    from (select r.class_code, count(*) as n, count(distinct r.booking_id) as bookings, min(r.rate) as lo, max(r.rate) as hi,
                 (array_agg(r.rate order by r.at desc, r.seq desc))[1] as last_rate, max(r.on_day) as last_on
            from r group by 1) g
$$;

-- ================================================================ 3. the claims card stays long enough to write the note
select pg_temp.patch_fn('app.caller_live_pre7362(uuid, jsonb)'::regprocedure,
  $o$a.started_at > now() - interval '30 minutes'$o$,
  $n$a.started_at > now() - case when t.insurer_id is not null then interval '105 minutes' else interval '30 minutes' end$n$);
select pg_temp.patch_fn('app.caller_live_pre7362(uuid, jsonb)'::regprocedure,
  $o$coalesce(a.ended_at, a.updated_at) > now() - interval '3 minutes'$o$,
  $n$coalesce(a.ended_at, a.updated_at) > now() - case when t.insurer_id is not null then interval '15 minutes' else interval '3 minutes' end$n$);
select pg_temp.patch_fn('app.caller_live_pre7362(uuid, jsonb)'::regprocedure,
  $o$o.ended_at > now() - interval '3 minutes'$o$,
  $n$o.ended_at > now() - case when t.insurer_id is not null then interval '15 minutes' else interval '3 minutes' end$n$);

-- the pop-up lists the three newest calls: an insurance call is listed beside them, so newer calls do not take its card away
select pg_temp.patch_fn('app.caller_live_pre7362(uuid, jsonb)'::regprocedure,
  $o$select x.started_at, x.j from ($o$,
  $n$select x.started_at, x.j from (select y.*, row_number() over (order by y.started_at desc) as newest from ($n$);
select pg_temp.patch_fn('app.caller_live_pre7362(uuid, jsonb)'::regprocedure,
  $o$) x order by x.started_at desc limit 3) c$o$,
  $n$) y) x where x.newest <= 3 or exists (select 1 from phone_threads it where it.id = (x.j ->> 'thread_id')::uuid and it.insurer_id is not null)) c$n$);

-- ================================================================ 4. the server's own functions
revoke all on function app.email_company_domain(text), app.insurer_for_email(text, text, uuid, boolean) from public, anon, authenticated;
grant execute on function app.email_company_domain(text), app.insurer_for_email(text, text, uuid, boolean) to service_role;

-- ================================================================ 5. the emails of the last 180 days (the triggers do the work)
update inbound_emails set booking_id = booking_id where adjuster_id is null and received_at > now() - interval '180 days';

-- ================================================================ 6. the guides say how long the card stays
-- GUIDES 7424 START (generated by supabase/seed/gen-guides.mjs from docs/guides/content; do not edit by hand)
select app.guide_release_section('admin', 'texts-and-calls-the-quo-phone-line', 'chapter', 'live-visitors-and-live-chat', 'Every call and text on the CarmaCars number (Quo) is kept and matched to the person: staff, a renter and their booking, an owner or a lead. Staff answer texts from the same inbox as live chat. It is on by default; Program settings switch each part.

## The inbox

1. Open **Visitors** (type it in the search box at the top of the menu), the **Chat** tab, and press **Texts and calls**. Each number shows who it is (Renter, Owner, Lead, Staff or Unknown caller), unread texts and missed calls.
2. Choose a number. Calls and texts are in order; a call shows its length, and Quo''s summary or a one-line AI summary when there is one.
3. Write a text and press **Send text**: it goes from the CarmaCars number through Quo. **Suggest a reply** puts an AI draft in the box; nothing is ever sent until you press Send text.
4. Beside the conversation: the renter with their bookings, the owner or the lead. A caller who gave the same phone in live chat or a discount game shows their visit on the site.
5. **Stop texts** stops every text to the number, booking texts included. A person who texts STOP is stopped the same way; START allows texts again.

## Unknown callers

Press **Unknown callers**. For a number nobody on file has, type the name if you know it and press **Create lead**, or find the renter and press **Link to** the name. The calls and texts so far follow the link. **Match automatically again** undoes a link made by hand.

## Unmatched calls, texts and emails

Open **Renters** > **Unmatched** (customer service has it under Renters too): calls and texts from numbers nobody knows, and emails to rent@ from addresses on no renter or owner, from the last 30 days. Most tie themselves: every 15 minutes the site ties a number that has since become a renter''s, owner''s or staff member''s, puts each call, text and email of a renter on the booking it falls in by date, and puts an insurer adjuster''s calls on the insurer rental. Job applicants, toll-free business numbers and numbers that only got a sign-in code are not listed, and neither is mail from the systems and vendors we already know (Airwallex, Toronto Hydro, Keycafe, XCover, the Ontario business registry). Press **Tie to a booking** and type the booking number, **Tie to a renter** with their email or phone, or **Not a customer** with the reason. On an email, Not a customer covers its sender: every email from that address, before and after, leaves the list. A booking chosen for a number also takes its calls and texts. Emails that name a booking number, or come from a renter''s or owner''s email, are tied by themselves. The connector has list_unmatched_comms and link_comms.

## Missed calls

A missed call raises the task "Missed call from ..." for the person on duty in customer service (whoever has Live chat or Texts and calls open), otherwise the customer service queue, and the Admins when nobody holds that function. In the quiet hours (11 pm to 7 am) the task is due at 7 am. One open task per number.

> Tip: Quo itself texts back missed callers (its own auto-reply). The platform can do it instead (Program settings, "Missed call: text the caller back"), once per number in 12 hours: turn off Quo''s own auto-reply first, or callers get two texts.

## Calls and texts on records

A renter''s page and a booking''s Messages & history section show the texts, calls, missed calls, voicemails and summaries in the Activity log (chips **Texts** and **Calls**); an owner''s page has "Calls and texts". Calls are recorded: each call has its transcript and a one-line summary in the Activity log, and calls placed from the site''s Call button are recorded too (below).

## The Activity log (release 35)

A renter''s page and a booking''s **Messages & history** section have one **Activity** log: everything about the renter, newest first, grouped by day. It holds the emails and account messages both ways and the emails the platform sent, the texts, the live chat, the calls with their summaries and next steps, the notes, the booking''s events, the payments and refunds, the documents, identity checks and signatures, and the visits to the site with what they did there and the signals.

1. **All** shows everything. Press a chip (Emails, Texts, Live chat, Calls, Notes, Booking, Payments, Documents and ID, Website) to see one type; press **All** to go back.
2. Type in **Search the activity** and press **Search** to find a word in the log; **Clear** takes it away.
3. 50 lines show at a time: **Older** shows the next 50, **Newest** goes back to the top.
4. **Email**, **Call** and **Text** are at the top of the log. An email from the renter has **Reply**, a text or call from them **Text** or **Call**, a chat line **Open the chat**.
5. **Add a note** is above the log; the note shows in it at once.

> Good to know: Payments show to Admins, customer service, Sales and Finance, as the booking''s Money section. The log never shows an email address or a phone number.

## Quo contacts

Everyone on the site with a phone number is a contact in Quo under the same name, with their email and company: staff, renters and their drivers, owners, partners, investors, referral partners, job applicants, named visitors, leads, chauffeur clients, live chats, game players and forms left unfinished.

- A new person is added within about five minutes; a changed name, phone or email is updated the same way. Change people on the site, not in Quo: the site''s version is sent again.
- One contact per number. When two records share a number, the strongest names the contact: staff, then a renter, a driver, an owner, a partner. A number without any name is not sent.
- A contact someone already made in Quo for the number is updated rather than made twice, and its other numbers and emails are kept.
- If Quo is down or slow, bookings and everything else go on; the contacts follow when it answers again.
- **Settings**, **Quo contacts**: how many are in Quo, waiting and in error, the last run and the last error, and **Sync everyone again**. Program settings, "Phone and texts (Quo)", turn it off.

## Booking texts

Since October 22, 2026 these are text alerts: each person chooses Email, Text or Both (the chapter Text alerts, below, and **Settings**, **Text alerts**).

## The settings

Program settings, "Phone and texts (Quo)": the line on or off, calls and texts kept, the missed-call text and its task, who calls back, AI suggestions and summaries with their daily neurons, the visit of a caller, and how long calls and texts of people who are not customers are kept (12 months).


## Call and Text buttons

Every Call and Text button in Admin and the staff portal (a booking, a renter, the Now view, the map''s cards, Visitors, the field jobs) goes through Quo, from the CarmaCars number.

1. Press **Text**: a small window opens with the person and the number. Write the text (sign it CarmaCars) and press **Send**. It goes out from the CarmaCars number at once and is kept in the person''s conversation under **Visitors**, the **Chat** tab, **Texts and calls**; press **Open the conversation** to see it there. A number that asked for no texts is refused with the reason.
2. Press **Call**: on a phone the Quo app opens with the number in its dialer; press call there. On a computer the Quo web app opens in a new tab and the number is copied: open the dialer (Alt+C, or Ctrl+C on a Mac) and paste it. If Quo''s desktop app is your computer''s calling app, tick **On this computer, call with the Quo desktop app** once: Call then opens it straight away. Every call is noted on the conversation as Call started from the site, and Quo adds the call itself when it ends.
3. Fleet, finance and field staff can call and text the people of their work (renters, owners, leads and staff); customer service and Sales any number.
4. To use the phone''s own phone and messages apps instead, turn off **Call and Text buttons go through Quo** in **Settings** > **Program**. With Phone and texts off, the buttons use the phone''s own apps too.

## The CarmaCars app links

**Settings** > **Program**, card The CarmaCars app (App Store and Google Play). Paste the App Store link (https://apps.apple.com/...) and the Google Play link (https://play.google.com/...) once the apps are live and press Save. From then on, iPhones and Android phones browsing the site see **Download the CarmaCars app** in the footer and in the alerts invitation, with the link of their own store. Empty, nothing shows.

## Who is calling: the caller pop-up (release 34)

When someone calls the CarmaCars number, a panel opens at the bottom right of every Admin page (across the bottom on a phone) while the phone rings, and stays while the call goes on and for 3 minutes after it ends. The caller''s name opens their renter, lead or owner page, and every booking of a renter is listed with its number as a link. Customer service get the same panel in their portal. The number is matched to the renter on file (their mobile or their account holder''s), the same way Texts and calls matches it.

1. A renter: their name, the booking on rent (or the next one coming) with the car, the balance they owe now (rental payments due and unpaid charges after a rental, **overdue** when a payment is late), the deposit (held, waived, released, or not taken yet), what they are waiting on (a booking request or offer, a change, a question to them, an open To do) and the last three notes.
2. Write what the call was about in **Note about this call** and press **Add note**: it is kept on the renter with the time, your name and the booking.
3. **Open the renter''s page** opens the full record. The booking opens from its line.
4. An unknown number shows **Unknown caller**: press **Create lead** to keep it as a phone lead, then open the conversation in Texts and calls to name it.
5. Press the cross to close a call; it stays closed in this browser. The panel checks for calls every 10 seconds while you use the portal (once a minute when the page is left alone).

## Calls through the site open the pop-up too (release 48)

1. A call you place from the site (the Call button, the phone in your browser) opens the pop-up at once with the Call helper, for you only. It says **Your call: on now**, then **Call ended**.
2. A call to the CarmaCars number that rings the browsers opens the pop-up for everyone it rings (customer service and Sales, as set in Program settings), and for every Admin. When someone answers, it says **On the phone now** and the history names who took it.
3. The pop-up opens within about a second of the ring: it no longer waits for the 10 second check. Every office role gets it: customer service, Fleet, Sales and Finance.
4. Every call through the site is recorded (both sides), turned into text and summarised. On the renter''s page, choose **Calls** in the Activity log: each call shows the date, in or out, who took it, how long, **Play**, **Show the transcript** and the summary. The booking''s history shows the same.
5. Quo calls show Quo''s recording, transcript and summary there too. When Quo sends no summary, the site writes a one line summary from the transcript.
6. Calls of the last 60 days that were missing a recording, transcript or summary are looked up once at Twilio and at Quo, a few every five minutes.

## Minimize the pop-up, and the Call helper (release 43)

1. The line at the top right of a call minimizes it to a small chip at the bottom of the page: the caller''s name and the call''s timer. A click anywhere outside the panel, or Esc, minimizes it too; nothing is closed by accident. Press the chip to open the call again. The cross still closes a call in this browser, and a new call always opens by itself.
2. Inside each call, the **Call helper** is for new hires: **Say** (the greeting, with the staff member''s first name and the caller''s name and booking when known), a button for each situation with 3 to 6 short steps and links to the right page of their portal, and **Search the quick answers**. **Hide** puts it away in that browser.
3. You write all of it in **Settings** > **Call helper** (see Settings). **Edit** on the helper takes you there.

## Renter notes (release 34)

Every renter page has **Add a note**, and its Activity log lists the notes (chip **Notes**): what staff noted about the renter, newest first, with the date and time, who wrote it and their role, the booking and the words during a call when it was written from the pop-up. Admins and office staff add notes; nobody can change one. To take one away, press **Remove** and give the reason: it is no longer shown, and the note, the removal and the reason stay in the audit log. The same notes show on the caller pop-up, on a renter''s conversation in Texts and calls, and on the staff portal''s renter.

## The Call button through Twilio (release 35)
Since release 44 calls are made and taken in the browser (below); ringing the staff member''s own cell first is a Program setting, off by default. The release 35 way: **Call** on a staff page rings the staff member''s own cell, then connects the customer with the CarmaCars number as caller ID, and logs the call with its length and outcome on the renter, lead or booking. It needs the GitHub secrets TWILIO_ACCOUNT_SID, TWILIO_API_KEY and TWILIO_API_SECRET (and the CarmaCars number as a verified caller ID in Twilio); until then **Call** opens Quo and says why. A staff member with no mobile on their profile is asked for it the first time they press **Call** (a Canadian or US mobile, saved without a texted code), then the call starts (release 40).

## Calls in the browser (release 44)

Staff, Admins included, make and take calls in the browser of the staff and Admin portals, with the CarmaCars number as caller ID. Staff abroad never use their own international number.

1. **Call** anywhere opens the call screen (a card at the bottom left on a computer, the whole screen on a phone): the name and number, then the timer, **Mute**, **Keypad**, **Speaker** (microphone and speaker choice), **Hold** and the red **End call**, which is always on the screen and also cancels a call that is still starting. Switching apps on a phone keeps the call on; closing the page ends a call that is still starting. The round green phone button at the bottom left opens **Keypad** (any number) and **Contacts** (the people called last, or a search of renters and leads; Sales see only their own leads, masked). The browser asks once for the microphone. The call is kept on the person''s history with its length and its recording, as before.
2. A call to the business number rings the browsers of the staff who have a staff page open, by role (customer service and Sales by default), each with **Answer** and **Decline**. Sales sees the caller''s name or the number hidden.
3. Nobody online or nobody answered: the caller hears the message of Program settings and it is a missed call with its task and its text back, like every missed call. With a forward number set, the call goes there instead. Never to a staff member''s own number.
4. **Settings** > **Program**, the phone settings: **Calls in the browser** (on), Whose browser rings (cs, sales; add admin, fleet or finance), **Ring for (seconds)** (25), **Calls in the browser: nobody answered, forward to** (empty), **Calls in the browser: nobody answered, the message**, and Ring my own mobile first (the release 35 way, off).

> Good to know: Setting up Twilio once: save the GitHub repository secrets TWILIO_ACCOUNT_SID (AC...), TWILIO_API_KEY (an API key SID, SK...), TWILIO_API_SECRET (that key''s secret) and TWILIO_AUTH_TOKEN (the account''s Auth Token, which checks every request from Twilio), and TWILIO_CALLER_ID (the business number, for example +12895550123) when it differs from the CarmaCars number of Site settings. The business number must be a Twilio number or a verified caller ID in Twilio. The site makes the TwiML App "CarmaCars browser calls" itself, and points a Twilio business number with no Voice URL at the site. For incoming calls to ring browsers, calls to the business number must reach that Twilio number (buy it in Twilio, or forward to it). Until all is set, **Call** says what is missing.

Sales sees customer numbers hidden. Viewing as a Sales rep, **Reveal** shows a number; every reveal is in the audit log.

## Unanswered

**Leads** > **Unanswered** (customer service has it too): every customer text with no reply and every missed call not called back, oldest first. **Reply** or **Call back** opens the conversation; **Mark answered** when it was answered another way. A customer waiting more than 15 minutes (Program settings, **Unanswered SLA minutes**) alerts customer service and the Admins once. WhatsApp is not in the list: the morning digest reminds you to check it.

## Call recording and transcripts (release 35)

Calls placed from the site''s Call button are recorded from the moment the customer answers. No caller notice plays.

1. The recording is copied to CarmaCars'' private storage and deleted at Twilio once our copy is safe (Program settings, on by default).
2. It is turned into text by the speech model (paid by use); if the month''s AI stop (US$40) is reached, the call waits until next month.
3. The transcript, its summary and Play recording show on the renter''s, the lead''s, the booking''s and the conversation''s history, for Admins, customer service and Sales.
4. The transcript feeds the renter''s and the lead''s intent at once (hot, warm or cold, with what they said they want).
5. Recording and deleting at Twilio are two switches in Program settings, under the phone settings.

## Calls first, texts after (release 37)

Your main priority is always to be on the phone with people.

1. Answer a ringing call before anything else, and return a missed call at once.
2. **Call before you text.** On a lead, a renter or a booking, **Call** is the first button and **Text** the second.
3. A text is a follow-up: after a call attempt (no answer, a voicemail left), or when the person asked for a text.
4. On your To do and on **Unanswered**, missed calls and call-backs are listed above unanswered texts.

## Staff lines and extensions (release 51)

Each staff member can have an extension and their own Twilio number behind it. A call to that number rings only that person''s browser phone, in the portal or the app. Nobody ever sees the number: you see its last 4 digits.

1. **Team** > **Staff and roles**, **Phone line** column: press **Set extension** (empty takes the next free from 1) and **Save**. Quo''s phone menu takes one digit (0 to 9) a menu, up to 10 options; for more people, a digit can open a second menu.
2. Press **Get a number**. The card shows Twilio''s monthly price and the last 4 digits of the number it would sell. Nothing is bought yet. While the number of someone who left is still paid for, the row shows **Use the free number** in place of **Get a number**: it gives the person that number, and nothing is bought.
3. Press **Buy for** the price shown. The number is bought, pointed at the site and recorded. The person gets an alert that the line is ready.
4. In Quo, add the extension to the phone menu: Settings, Phone numbers, the CarmaCars number, "Edit call flow", the "Phone menu" step, "Add keypad option", the digit, then "Forward call" to the staff line. The site never shows the full number: it is in the Twilio Console under Phone Numbers, "Active numbers", named "CarmaCars staff line ext" and the extension. Then press **Added in Quo**. The phone menu greeting asks for an extension without naming staff, because any caller may dial one: "If you know the extension of the person you are calling, enter it at any time."
5. **Release** gives the number back to Twilio and stops the monthly charge.

Not online or not answered: the caller hears the line''s message (Program setting phone_line_message) and the person gets the urgent alert **Missed call on your line**.

> Good to know: A number costs money every month. Only an Admin buys one, and only after seeing the price. The area code is Program setting phone_line_area_code (647).', 'Texts and calls (the Quo phone line)', 'Texts and calls in the chat inbox, unknown callers, missed calls, booking texts, call summaries and the settings.',
  'Every call and text on the CarmaCars number (Quo) is kept and matched to the person: staff, a renter and their booking, an owner or a lead. Staff answer texts from the same inbox as live chat. It is on by default; Program settings switch each part.

## The inbox

1. Open **Visitors** (type it in the search box at the top of the menu), the **Chat** tab, and press **Texts and calls**. Each number shows who it is (Renter, Owner, Lead, Staff or Unknown caller), unread texts and missed calls.
2. Choose a number. Calls and texts are in order; a call shows its length, and Quo''s summary or a one-line AI summary when there is one.
3. Write a text and press **Send text**: it goes from the CarmaCars number through Quo. **Suggest a reply** puts an AI draft in the box; nothing is ever sent until you press Send text.
4. Beside the conversation: the renter with their bookings, the owner or the lead. A caller who gave the same phone in live chat or a discount game shows their visit on the site.
5. **Stop texts** stops every text to the number, booking texts included. A person who texts STOP is stopped the same way; START allows texts again.

## Unknown callers

Press **Unknown callers**. For a number nobody on file has, type the name if you know it and press **Create lead**, or find the renter and press **Link to** the name. The calls and texts so far follow the link. **Match automatically again** undoes a link made by hand.

## Unmatched calls, texts and emails

Open **Renters** > **Unmatched** (customer service has it under Renters too): calls and texts from numbers nobody knows, and emails to rent@ from addresses on no renter or owner, from the last 30 days. Most tie themselves: every 15 minutes the site ties a number that has since become a renter''s, owner''s or staff member''s, puts each call, text and email of a renter on the booking it falls in by date, and puts an insurer adjuster''s calls on the insurer rental. Job applicants, toll-free business numbers and numbers that only got a sign-in code are not listed, and neither is mail from the systems and vendors we already know (Airwallex, Toronto Hydro, Keycafe, XCover, the Ontario business registry). Press **Tie to a booking** and type the booking number, **Tie to a renter** with their email or phone, or **Not a customer** with the reason. On an email, Not a customer covers its sender: every email from that address, before and after, leaves the list. A booking chosen for a number also takes its calls and texts. Emails that name a booking number, or come from a renter''s or owner''s email, are tied by themselves. The connector has list_unmatched_comms and link_comms.

## Missed calls

A missed call raises the task "Missed call from ..." for the person on duty in customer service (whoever has Live chat or Texts and calls open), otherwise the customer service queue, and the Admins when nobody holds that function. In the quiet hours (11 pm to 7 am) the task is due at 7 am. One open task per number.

> Tip: Quo itself texts back missed callers (its own auto-reply). The platform can do it instead (Program settings, "Missed call: text the caller back"), once per number in 12 hours: turn off Quo''s own auto-reply first, or callers get two texts.

## Calls and texts on records

A renter''s page and a booking''s Messages & history section show the texts, calls, missed calls, voicemails and summaries in the Activity log (chips **Texts** and **Calls**); an owner''s page has "Calls and texts". Calls are recorded: each call has its transcript and a one-line summary in the Activity log, and calls placed from the site''s Call button are recorded too (below).

## The Activity log (release 35)

A renter''s page and a booking''s **Messages & history** section have one **Activity** log: everything about the renter, newest first, grouped by day. It holds the emails and account messages both ways and the emails the platform sent, the texts, the live chat, the calls with their summaries and next steps, the notes, the booking''s events, the payments and refunds, the documents, identity checks and signatures, and the visits to the site with what they did there and the signals.

1. **All** shows everything. Press a chip (Emails, Texts, Live chat, Calls, Notes, Booking, Payments, Documents and ID, Website) to see one type; press **All** to go back.
2. Type in **Search the activity** and press **Search** to find a word in the log; **Clear** takes it away.
3. 50 lines show at a time: **Older** shows the next 50, **Newest** goes back to the top.
4. **Email**, **Call** and **Text** are at the top of the log. An email from the renter has **Reply**, a text or call from them **Text** or **Call**, a chat line **Open the chat**.
5. **Add a note** is above the log; the note shows in it at once.

> Good to know: Payments show to Admins, customer service, Sales and Finance, as the booking''s Money section. The log never shows an email address or a phone number.

## Quo contacts

Everyone on the site with a phone number is a contact in Quo under the same name, with their email and company: staff, renters and their drivers, owners, partners, investors, referral partners, job applicants, named visitors, leads, chauffeur clients, live chats, game players and forms left unfinished.

- A new person is added within about five minutes; a changed name, phone or email is updated the same way. Change people on the site, not in Quo: the site''s version is sent again.
- One contact per number. When two records share a number, the strongest names the contact: staff, then a renter, a driver, an owner, a partner. A number without any name is not sent.
- A contact someone already made in Quo for the number is updated rather than made twice, and its other numbers and emails are kept.
- If Quo is down or slow, bookings and everything else go on; the contacts follow when it answers again.
- **Settings**, **Quo contacts**: how many are in Quo, waiting and in error, the last run and the last error, and **Sync everyone again**. Program settings, "Phone and texts (Quo)", turn it off.

## Booking texts

Since October 22, 2026 these are text alerts: each person chooses Email, Text or Both (the chapter Text alerts, below, and **Settings**, **Text alerts**).

## The settings

Program settings, "Phone and texts (Quo)": the line on or off, calls and texts kept, the missed-call text and its task, who calls back, AI suggestions and summaries with their daily neurons, the visit of a caller, and how long calls and texts of people who are not customers are kept (12 months).


## Call and Text buttons

Every Call and Text button in Admin and the staff portal (a booking, a renter, the Now view, the map''s cards, Visitors, the field jobs) goes through Quo, from the CarmaCars number.

1. Press **Text**: a small window opens with the person and the number. Write the text (sign it CarmaCars) and press **Send**. It goes out from the CarmaCars number at once and is kept in the person''s conversation under **Visitors**, the **Chat** tab, **Texts and calls**; press **Open the conversation** to see it there. A number that asked for no texts is refused with the reason.
2. Press **Call**: on a phone the Quo app opens with the number in its dialer; press call there. On a computer the Quo web app opens in a new tab and the number is copied: open the dialer (Alt+C, or Ctrl+C on a Mac) and paste it. If Quo''s desktop app is your computer''s calling app, tick **On this computer, call with the Quo desktop app** once: Call then opens it straight away. Every call is noted on the conversation as Call started from the site, and Quo adds the call itself when it ends.
3. Fleet, finance and field staff can call and text the people of their work (renters, owners, leads and staff); customer service and Sales any number.
4. To use the phone''s own phone and messages apps instead, turn off **Call and Text buttons go through Quo** in **Settings** > **Program**. With Phone and texts off, the buttons use the phone''s own apps too.

## The CarmaCars app links

**Settings** > **Program**, card The CarmaCars app (App Store and Google Play). Paste the App Store link (https://apps.apple.com/...) and the Google Play link (https://play.google.com/...) once the apps are live and press Save. From then on, iPhones and Android phones browsing the site see **Download the CarmaCars app** in the footer and in the alerts invitation, with the link of their own store. Empty, nothing shows.

## Who is calling: the caller pop-up (release 34)

When someone calls the CarmaCars number, a panel opens at the bottom right of every Admin page (across the bottom on a phone) while the phone rings, and stays while the call goes on and for 3 minutes after it ends (15 minutes for an insurance company). The caller''s name opens their renter, lead or owner page, and every booking of a renter is listed with its number as a link. Customer service get the same panel in their portal. The number is matched to the renter on file (their mobile or their account holder''s), the same way Texts and calls matches it.

1. A renter: their name, the booking on rent (or the next one coming) with the car, the balance they owe now (rental payments due and unpaid charges after a rental, **overdue** when a payment is late), the deposit (held, waived, released, or not taken yet), what they are waiting on (a booking request or offer, a change, a question to them, an open To do) and the last three notes.
2. Write what the call was about in **Note about this call** and press **Add note**: it is kept on the renter with the time, your name and the booking.
3. **Open the renter''s page** opens the full record. The booking opens from its line.
4. An unknown number shows **Unknown caller**: press **Create lead** to keep it as a phone lead, then open the conversation in Texts and calls to name it.
5. Press the cross to close a call; it stays closed in this browser. The panel checks for calls every 10 seconds while you use the portal (once a minute when the page is left alone).

## Calls through the site open the pop-up too (release 48)

1. A call you place from the site (the Call button, the phone in your browser) opens the pop-up at once with the Call helper, for you only. It says **Your call: on now**, then **Call ended**.
2. A call to the CarmaCars number that rings the browsers opens the pop-up for everyone it rings (customer service and Sales, as set in Program settings), and for every Admin. When someone answers, it says **On the phone now** and the history names who took it.
3. The pop-up opens within about a second of the ring: it no longer waits for the 10 second check. Every office role gets it: customer service, Fleet, Sales and Finance.
4. Every call through the site is recorded (both sides), turned into text and summarised. On the renter''s page, choose **Calls** in the Activity log: each call shows the date, in or out, who took it, how long, **Play**, **Show the transcript** and the summary. The booking''s history shows the same.
5. Quo calls show Quo''s recording, transcript and summary there too. When Quo sends no summary, the site writes a one line summary from the transcript.
6. Calls of the last 60 days that were missing a recording, transcript or summary are looked up once at Twilio and at Quo, a few every five minutes.

## Minimize the pop-up, and the Call helper (release 43)

1. The line at the top right of a call minimizes it to a small chip at the bottom of the page: the caller''s name and the call''s timer. A click anywhere outside the panel, or Esc, minimizes it too; nothing is closed by accident. Press the chip to open the call again. The cross still closes a call in this browser, and a new call always opens by itself.
2. Inside each call, the **Call helper** is for new hires: **Say** (the greeting, with the staff member''s first name and the caller''s name and booking when known), a button for each situation with 3 to 6 short steps and links to the right page of their portal, and **Search the quick answers**. **Hide** puts it away in that browser.
3. You write all of it in **Settings** > **Call helper** (see Settings). **Edit** on the helper takes you there.

## Renter notes (release 34)

Every renter page has **Add a note**, and its Activity log lists the notes (chip **Notes**): what staff noted about the renter, newest first, with the date and time, who wrote it and their role, the booking and the words during a call when it was written from the pop-up. Admins and office staff add notes; nobody can change one. To take one away, press **Remove** and give the reason: it is no longer shown, and the note, the removal and the reason stay in the audit log. The same notes show on the caller pop-up, on a renter''s conversation in Texts and calls, and on the staff portal''s renter.

## The Call button through Twilio (release 35)
Since release 44 calls are made and taken in the browser (below); ringing the staff member''s own cell first is a Program setting, off by default. The release 35 way: **Call** on a staff page rings the staff member''s own cell, then connects the customer with the CarmaCars number as caller ID, and logs the call with its length and outcome on the renter, lead or booking. It needs the GitHub secrets TWILIO_ACCOUNT_SID, TWILIO_API_KEY and TWILIO_API_SECRET (and the CarmaCars number as a verified caller ID in Twilio); until then **Call** opens Quo and says why. A staff member with no mobile on their profile is asked for it the first time they press **Call** (a Canadian or US mobile, saved without a texted code), then the call starts (release 40).

## Calls in the browser (release 44)

Staff, Admins included, make and take calls in the browser of the staff and Admin portals, with the CarmaCars number as caller ID. Staff abroad never use their own international number.

1. **Call** anywhere opens the call screen (a card at the bottom left on a computer, the whole screen on a phone): the name and number, then the timer, **Mute**, **Keypad**, **Speaker** (microphone and speaker choice), **Hold** and the red **End call**, which is always on the screen and also cancels a call that is still starting. Switching apps on a phone keeps the call on; closing the page ends a call that is still starting. The round green phone button at the bottom left opens **Keypad** (any number) and **Contacts** (the people called last, or a search of renters and leads; Sales see only their own leads, masked). The browser asks once for the microphone. The call is kept on the person''s history with its length and its recording, as before.
2. A call to the business number rings the browsers of the staff who have a staff page open, by role (customer service and Sales by default), each with **Answer** and **Decline**. Sales sees the caller''s name or the number hidden.
3. Nobody online or nobody answered: the caller hears the message of Program settings and it is a missed call with its task and its text back, like every missed call. With a forward number set, the call goes there instead. Never to a staff member''s own number.
4. **Settings** > **Program**, the phone settings: **Calls in the browser** (on), Whose browser rings (cs, sales; add admin, fleet or finance), **Ring for (seconds)** (25), **Calls in the browser: nobody answered, forward to** (empty), **Calls in the browser: nobody answered, the message**, and Ring my own mobile first (the release 35 way, off).

> Good to know: Setting up Twilio once: save the GitHub repository secrets TWILIO_ACCOUNT_SID (AC...), TWILIO_API_KEY (an API key SID, SK...), TWILIO_API_SECRET (that key''s secret) and TWILIO_AUTH_TOKEN (the account''s Auth Token, which checks every request from Twilio), and TWILIO_CALLER_ID (the business number, for example +12895550123) when it differs from the CarmaCars number of Site settings. The business number must be a Twilio number or a verified caller ID in Twilio. The site makes the TwiML App "CarmaCars browser calls" itself, and points a Twilio business number with no Voice URL at the site. For incoming calls to ring browsers, calls to the business number must reach that Twilio number (buy it in Twilio, or forward to it). Until all is set, **Call** says what is missing.

Sales sees customer numbers hidden. Viewing as a Sales rep, **Reveal** shows a number; every reveal is in the audit log.

## Unanswered

**Leads** > **Unanswered** (customer service has it too): every customer text with no reply and every missed call not called back, oldest first. **Reply** or **Call back** opens the conversation; **Mark answered** when it was answered another way. A customer waiting more than 15 minutes (Program settings, **Unanswered SLA minutes**) alerts customer service and the Admins once. WhatsApp is not in the list: the morning digest reminds you to check it.

## Call recording and transcripts (release 35)

Calls placed from the site''s Call button are recorded from the moment the customer answers. No caller notice plays.

1. The recording is copied to CarmaCars'' private storage and deleted at Twilio once our copy is safe (Program settings, on by default).
2. It is turned into text by the speech model (paid by use); if the month''s AI stop (US$40) is reached, the call waits until next month.
3. The transcript, its summary and Play recording show on the renter''s, the lead''s, the booking''s and the conversation''s history, for Admins, customer service and Sales.
4. The transcript feeds the renter''s and the lead''s intent at once (hot, warm or cold, with what they said they want).
5. Recording and deleting at Twilio are two switches in Program settings, under the phone settings.

## Calls first, texts after (release 37)

Your main priority is always to be on the phone with people.

1. Answer a ringing call before anything else, and return a missed call at once.
2. **Call before you text.** On a lead, a renter or a booking, **Call** is the first button and **Text** the second.
3. A text is a follow-up: after a call attempt (no answer, a voicemail left), or when the person asked for a text.
4. On your To do and on **Unanswered**, missed calls and call-backs are listed above unanswered texts.

## Staff lines and extensions (release 51)

Each staff member can have an extension and their own Twilio number behind it. A call to that number rings only that person''s browser phone, in the portal or the app. Nobody ever sees the number: you see its last 4 digits.

1. **Team** > **Staff and roles**, **Phone line** column: press **Set extension** (empty takes the next free from 1) and **Save**. Quo''s phone menu takes one digit (0 to 9) a menu, up to 10 options; for more people, a digit can open a second menu.
2. Press **Get a number**. The card shows Twilio''s monthly price and the last 4 digits of the number it would sell. Nothing is bought yet. While the number of someone who left is still paid for, the row shows **Use the free number** in place of **Get a number**: it gives the person that number, and nothing is bought.
3. Press **Buy for** the price shown. The number is bought, pointed at the site and recorded. The person gets an alert that the line is ready.
4. In Quo, add the extension to the phone menu: Settings, Phone numbers, the CarmaCars number, "Edit call flow", the "Phone menu" step, "Add keypad option", the digit, then "Forward call" to the staff line. The site never shows the full number: it is in the Twilio Console under Phone Numbers, "Active numbers", named "CarmaCars staff line ext" and the extension. Then press **Added in Quo**. The phone menu greeting asks for an extension without naming staff, because any caller may dial one: "If you know the extension of the person you are calling, enter it at any time."
5. **Release** gives the number back to Twilio and stops the monthly charge.

Not online or not answered: the caller hears the line''s message (Program setting phone_line_message) and the person gets the urgent alert **Missed call on your line**.

> Good to know: A number costs money every month. Only an Admin buys one, and only after seeing the price. The area code is Program setting phone_line_area_code (647).',
  '<p class="gd-p">Every call and text on the CarmaCars number (Quo) is kept and matched to the person: staff, a renter and their booking, an owner or a lead. Staff answer texts from the same inbox as live chat. It is on by default; Program settings switch each part.</p><section class="gd-task" id="texts-and-calls-the-quo-phone-line-the-inbox" data-gd-task><h2 class="gd-h2">The inbox</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Visitors</b> (type it in the search box at the top of the menu), the <b class="gd-ui">Chat</b> tab, and press <b class="gd-ui">Texts and calls</b>. Each number shows who it is (Renter, Owner, Lead, Staff or Unknown caller), unread texts and missed calls.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Choose a number. Calls and texts are in order; a call shows its length, and Quo&#39;s summary or a one-line AI summary when there is one.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Write a text and press <b class="gd-ui">Send text</b>: it goes from the CarmaCars number through Quo. <b class="gd-ui">Suggest a reply</b> puts an AI draft in the box; nothing is ever sent until you press Send text.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Beside the conversation: the renter with their bookings, the owner or the lead. A caller who gave the same phone in live chat or a discount game shows their visit on the site.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Stop texts</b> stops every text to the number, booking texts included. A person who texts STOP is stopped the same way; START allows texts again.</div></li></ol></div></section><section class="gd-task" id="texts-and-calls-the-quo-phone-line-unknown-callers" data-gd-task><h2 class="gd-h2">Unknown callers</h2><p class="gd-p">Press <b class="gd-ui">Unknown callers</b>. For a number nobody on file has, type the name if you know it and press <b class="gd-ui">Create lead</b>, or find the renter and press <b class="gd-ui">Link to</b> the name. The calls and texts so far follow the link. <b class="gd-ui">Match automatically again</b> undoes a link made by hand.</p></section><section class="gd-task" id="texts-and-calls-the-quo-phone-line-unmatched-calls-texts-and-emails" data-gd-task><h2 class="gd-h2">Unmatched calls, texts and emails</h2><p class="gd-p">Open <b class="gd-ui">Renters</b> &gt; <b class="gd-ui">Unmatched</b> (customer service has it under Renters too): calls and texts from numbers nobody knows, and emails to rent@ from addresses on no renter or owner, from the last 30 days. Most tie themselves: every 15 minutes the site ties a number that has since become a renter&#39;s, owner&#39;s or staff member&#39;s, puts each call, text and email of a renter on the booking it falls in by date, and puts an insurer adjuster&#39;s calls on the insurer rental. Job applicants, toll-free business numbers and numbers that only got a sign-in code are not listed, and neither is mail from the systems and vendors we already know (Airwallex, Toronto Hydro, Keycafe, XCover, the Ontario business registry). Press <b class="gd-ui">Tie to a booking</b> and type the booking number, <b class="gd-ui">Tie to a renter</b> with their email or phone, or <b class="gd-ui">Not a customer</b> with the reason. On an email, Not a customer covers its sender: every email from that address, before and after, leaves the list. A booking chosen for a number also takes its calls and texts. Emails that name a booking number, or come from a renter&#39;s or owner&#39;s email, are tied by themselves. The connector has list_unmatched_comms and link_comms.</p></section><section class="gd-task" id="texts-and-calls-the-quo-phone-line-missed-calls" data-gd-task><h2 class="gd-h2">Missed calls</h2><p class="gd-p">A missed call raises the task &quot;Missed call from ...&quot; for the person on duty in customer service (whoever has Live chat or Texts and calls open), otherwise the customer service queue, and the Admins when nobody holds that function. In the quiet hours (11 pm to 7 am) the task is due at 7 am. One open task per number.</p><aside class="gd-box"><span class="gd-lbl">Tip</span><div>Quo itself texts back missed callers (its own auto-reply). The platform can do it instead (Program settings, &quot;Missed call: text the caller back&quot;), once per number in 12 hours: turn off Quo&#39;s own auto-reply first, or callers get two texts.</div></aside></section><section class="gd-task" id="texts-and-calls-the-quo-phone-line-calls-and-texts-on-records" data-gd-task><h2 class="gd-h2">Calls and texts on records</h2><p class="gd-p">A renter&#39;s page and a booking&#39;s Messages &amp; history section show the texts, calls, missed calls, voicemails and summaries in the Activity log (chips <b class="gd-ui">Texts</b> and <b class="gd-ui">Calls</b>); an owner&#39;s page has &quot;Calls and texts&quot;. Calls are recorded: each call has its transcript and a one-line summary in the Activity log, and calls placed from the site&#39;s Call button are recorded too (below).</p></section><section class="gd-task" id="texts-and-calls-the-quo-phone-line-the-activity-log-release-35" data-gd-task><h2 class="gd-h2">The Activity log (release 35)</h2><p class="gd-p">A renter&#39;s page and a booking&#39;s <b class="gd-ui">Messages &amp; history</b> section have one <b class="gd-ui">Activity</b> log: everything about the renter, newest first, grouped by day. It holds the emails and account messages both ways and the emails the platform sent, the texts, the live chat, the calls with their summaries and next steps, the notes, the booking&#39;s events, the payments and refunds, the documents, identity checks and signatures, and the visits to the site with what they did there and the signals.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">All</b> shows everything. Press a chip (Emails, Texts, Live chat, Calls, Notes, Booking, Payments, Documents and ID, Website) to see one type; press <b class="gd-ui">All</b> to go back.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Type in <b class="gd-ui">Search the activity</b> and press <b class="gd-ui">Search</b> to find a word in the log; <b class="gd-ui">Clear</b> takes it away.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">50 lines show at a time: <b class="gd-ui">Older</b> shows the next 50, <b class="gd-ui">Newest</b> goes back to the top.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Email</b>, <b class="gd-ui">Call</b> and <b class="gd-ui">Text</b> are at the top of the log. An email from the renter has <b class="gd-ui">Reply</b>, a text or call from them <b class="gd-ui">Text</b> or <b class="gd-ui">Call</b>, a chat line <b class="gd-ui">Open the chat</b>.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Add a note</b> is above the log; the note shows in it at once.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Payments show to Admins, customer service, Sales and Finance, as the booking&#39;s Money section. The log never shows an email address or a phone number.</div></aside></section><section class="gd-task" id="texts-and-calls-the-quo-phone-line-quo-contacts" data-gd-task><h2 class="gd-h2">Quo contacts</h2><p class="gd-p">Everyone on the site with a phone number is a contact in Quo under the same name, with their email and company: staff, renters and their drivers, owners, partners, investors, referral partners, job applicants, named visitors, leads, chauffeur clients, live chats, game players and forms left unfinished.</p><ul class="gd-ul"><li>A new person is added within about five minutes; a changed name, phone or email is updated the same way. Change people on the site, not in Quo: the site&#39;s version is sent again.</li><li>One contact per number. When two records share a number, the strongest names the contact: staff, then a renter, a driver, an owner, a partner. A number without any name is not sent.</li><li>A contact someone already made in Quo for the number is updated rather than made twice, and its other numbers and emails are kept.</li><li>If Quo is down or slow, bookings and everything else go on; the contacts follow when it answers again.</li><li><b class="gd-ui">Settings</b>, <b class="gd-ui">Quo contacts</b>: how many are in Quo, waiting and in error, the last run and the last error, and <b class="gd-ui">Sync everyone again</b>. Program settings, &quot;Phone and texts (Quo)&quot;, turn it off.</li></ul></section><section class="gd-task" id="texts-and-calls-the-quo-phone-line-booking-texts" data-gd-task><h2 class="gd-h2">Booking texts</h2><p class="gd-p">Since October 22, 2026 these are text alerts: each person chooses Email, Text or Both (the chapter Text alerts, below, and <b class="gd-ui">Settings</b>, <b class="gd-ui">Text alerts</b>).</p></section><section class="gd-task" id="texts-and-calls-the-quo-phone-line-the-settings" data-gd-task><h2 class="gd-h2">The settings</h2><p class="gd-p">Program settings, &quot;Phone and texts (Quo)&quot;: the line on or off, calls and texts kept, the missed-call text and its task, who calls back, AI suggestions and summaries with their daily neurons, the visit of a caller, and how long calls and texts of people who are not customers are kept (12 months).</p></section><section class="gd-task" id="texts-and-calls-the-quo-phone-line-call-and-text-buttons" data-gd-task><h2 class="gd-h2">Call and Text buttons</h2><p class="gd-p">Every Call and Text button in Admin and the staff portal (a booking, a renter, the Now view, the map&#39;s cards, Visitors, the field jobs) goes through Quo, from the CarmaCars number.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Text</b>: a small window opens with the person and the number. Write the text (sign it CarmaCars) and press <b class="gd-ui">Send</b>. It goes out from the CarmaCars number at once and is kept in the person&#39;s conversation under <b class="gd-ui">Visitors</b>, the <b class="gd-ui">Chat</b> tab, <b class="gd-ui">Texts and calls</b>; press <b class="gd-ui">Open the conversation</b> to see it there. A number that asked for no texts is refused with the reason.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Call</b>: on a phone the Quo app opens with the number in its dialer; press call there. On a computer the Quo web app opens in a new tab and the number is copied: open the dialer (Alt+C, or Ctrl+C on a Mac) and paste it. If Quo&#39;s desktop app is your computer&#39;s calling app, tick <b class="gd-ui">On this computer, call with the Quo desktop app</b> once: Call then opens it straight away. Every call is noted on the conversation as Call started from the site, and Quo adds the call itself when it ends.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Fleet, finance and field staff can call and text the people of their work (renters, owners, leads and staff); customer service and Sales any number.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">To use the phone&#39;s own phone and messages apps instead, turn off <b class="gd-ui">Call and Text buttons go through Quo</b> in <b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program</b>. With Phone and texts off, the buttons use the phone&#39;s own apps too.</div></li></ol></div></section><section class="gd-task" id="texts-and-calls-the-quo-phone-line-the-carmacars-app-links" data-gd-task><h2 class="gd-h2">The CarmaCars app links</h2><p class="gd-p"><b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program</b>, card The CarmaCars app (App Store and Google Play). Paste the App Store link (https://apps.apple.com/...) and the Google Play link (https://play.google.com/...) once the apps are live and press Save. From then on, iPhones and Android phones browsing the site see <b class="gd-ui">Download the CarmaCars app</b> in the footer and in the alerts invitation, with the link of their own store. Empty, nothing shows.</p></section><section class="gd-task" id="texts-and-calls-the-quo-phone-line-who-is-calling-the-caller-pop-up-release-34" data-gd-task><h2 class="gd-h2">Who is calling: the caller pop-up (release 34)</h2><p class="gd-p">When someone calls the CarmaCars number, a panel opens at the bottom right of every Admin page (across the bottom on a phone) while the phone rings, and stays while the call goes on and for 3 minutes after it ends (15 minutes for an insurance company). The caller&#39;s name opens their renter, lead or owner page, and every booking of a renter is listed with its number as a link. Customer service get the same panel in their portal. The number is matched to the renter on file (their mobile or their account holder&#39;s), the same way Texts and calls matches it.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A renter: their name, the booking on rent (or the next one coming) with the car, the balance they owe now (rental payments due and unpaid charges after a rental, <b class="gd-ui">overdue</b> when a payment is late), the deposit (held, waived, released, or not taken yet), what they are waiting on (a booking request or offer, a change, a question to them, an open To do) and the last three notes.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Write what the call was about in <b class="gd-ui">Note about this call</b> and press <b class="gd-ui">Add note</b>: it is kept on the renter with the time, your name and the booking.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Open the renter&#39;s page</b> opens the full record. The booking opens from its line.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">An unknown number shows <b class="gd-ui">Unknown caller</b>: press <b class="gd-ui">Create lead</b> to keep it as a phone lead, then open the conversation in Texts and calls to name it.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Press the cross to close a call; it stays closed in this browser. The panel checks for calls every 10 seconds while you use the portal (once a minute when the page is left alone).</div></li></ol></div></section><section class="gd-task" id="texts-and-calls-the-quo-phone-line-calls-through-the-site-open-the-pop-up-too-release-48" data-gd-task><h2 class="gd-h2">Calls through the site open the pop-up too (release 48)</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A call you place from the site (the Call button, the phone in your browser) opens the pop-up at once with the Call helper, for you only. It says <b class="gd-ui">Your call: on now</b>, then <b class="gd-ui">Call ended</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">A call to the CarmaCars number that rings the browsers opens the pop-up for everyone it rings (customer service and Sales, as set in Program settings), and for every Admin. When someone answers, it says <b class="gd-ui">On the phone now</b> and the history names who took it.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The pop-up opens within about a second of the ring: it no longer waits for the 10 second check. Every office role gets it: customer service, Fleet, Sales and Finance.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Every call through the site is recorded (both sides), turned into text and summarised. On the renter&#39;s page, choose <b class="gd-ui">Calls</b> in the Activity log: each call shows the date, in or out, who took it, how long, <b class="gd-ui">Play</b>, <b class="gd-ui">Show the transcript</b> and the summary. The booking&#39;s history shows the same.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Quo calls show Quo&#39;s recording, transcript and summary there too. When Quo sends no summary, the site writes a one line summary from the transcript.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">Calls of the last 60 days that were missing a recording, transcript or summary are looked up once at Twilio and at Quo, a few every five minutes.</div></li></ol></div></section><section class="gd-task" id="texts-and-calls-the-quo-phone-line-minimize-the-pop-up-and-the-call-helper-release-43" data-gd-task><h2 class="gd-h2">Minimize the pop-up, and the Call helper (release 43)</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The line at the top right of a call minimizes it to a small chip at the bottom of the page: the caller&#39;s name and the call&#39;s timer. A click anywhere outside the panel, or Esc, minimizes it too; nothing is closed by accident. Press the chip to open the call again. The cross still closes a call in this browser, and a new call always opens by itself.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Inside each call, the <b class="gd-ui">Call helper</b> is for new hires: <b class="gd-ui">Say</b> (the greeting, with the staff member&#39;s first name and the caller&#39;s name and booking when known), a button for each situation with 3 to 6 short steps and links to the right page of their portal, and <b class="gd-ui">Search the quick answers</b>. <b class="gd-ui">Hide</b> puts it away in that browser.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">You write all of it in <b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Call helper</b> (see Settings). <b class="gd-ui">Edit</b> on the helper takes you there.</div></li></ol></div></section><section class="gd-task" id="texts-and-calls-the-quo-phone-line-renter-notes-release-34" data-gd-task><h2 class="gd-h2">Renter notes (release 34)</h2><p class="gd-p">Every renter page has <b class="gd-ui">Add a note</b>, and its Activity log lists the notes (chip <b class="gd-ui">Notes</b>): what staff noted about the renter, newest first, with the date and time, who wrote it and their role, the booking and the words during a call when it was written from the pop-up. Admins and office staff add notes; nobody can change one. To take one away, press <b class="gd-ui">Remove</b> and give the reason: it is no longer shown, and the note, the removal and the reason stay in the audit log. The same notes show on the caller pop-up, on a renter&#39;s conversation in Texts and calls, and on the staff portal&#39;s renter.</p></section><section class="gd-task" id="texts-and-calls-the-quo-phone-line-the-call-button-through-twilio-release-35" data-gd-task><h2 class="gd-h2">The Call button through Twilio (release 35)</h2><p class="gd-p">Since release 44 calls are made and taken in the browser (below); ringing the staff member&#39;s own cell first is a Program setting, off by default. The release 35 way: <b class="gd-ui">Call</b> on a staff page rings the staff member&#39;s own cell, then connects the customer with the CarmaCars number as caller ID, and logs the call with its length and outcome on the renter, lead or booking. It needs the GitHub secrets TWILIO_ACCOUNT_SID, TWILIO_API_KEY and TWILIO_API_SECRET (and the CarmaCars number as a verified caller ID in Twilio); until then <b class="gd-ui">Call</b> opens Quo and says why. A staff member with no mobile on their profile is asked for it the first time they press <b class="gd-ui">Call</b> (a Canadian or US mobile, saved without a texted code), then the call starts (release 40).</p></section><section class="gd-task" id="texts-and-calls-the-quo-phone-line-calls-in-the-browser-release-44" data-gd-task><h2 class="gd-h2">Calls in the browser (release 44)</h2><p class="gd-p">Staff, Admins included, make and take calls in the browser of the staff and Admin portals, with the CarmaCars number as caller ID. Staff abroad never use their own international number.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Call</b> anywhere opens the call screen (a card at the bottom left on a computer, the whole screen on a phone): the name and number, then the timer, <b class="gd-ui">Mute</b>, <b class="gd-ui">Keypad</b>, <b class="gd-ui">Speaker</b> (microphone and speaker choice), <b class="gd-ui">Hold</b> and the red <b class="gd-ui">End call</b>, which is always on the screen and also cancels a call that is still starting. Switching apps on a phone keeps the call on; closing the page ends a call that is still starting. The round green phone button at the bottom left opens <b class="gd-ui">Keypad</b> (any number) and <b class="gd-ui">Contacts</b> (the people called last, or a search of renters and leads; Sales see only their own leads, masked). The browser asks once for the microphone. The call is kept on the person&#39;s history with its length and its recording, as before.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">A call to the business number rings the browsers of the staff who have a staff page open, by role (customer service and Sales by default), each with <b class="gd-ui">Answer</b> and <b class="gd-ui">Decline</b>. Sales sees the caller&#39;s name or the number hidden.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Nobody online or nobody answered: the caller hears the message of Program settings and it is a missed call with its task and its text back, like every missed call. With a forward number set, the call goes there instead. Never to a staff member&#39;s own number.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program</b>, the phone settings: <b class="gd-ui">Calls in the browser</b> (on), Whose browser rings (cs, sales; add admin, fleet or finance), <b class="gd-ui">Ring for (seconds)</b> (25), <b class="gd-ui">Calls in the browser: nobody answered, forward to</b> (empty), <b class="gd-ui">Calls in the browser: nobody answered, the message</b>, and Ring my own mobile first (the release 35 way, off).</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Setting up Twilio once: save the GitHub repository secrets TWILIO_ACCOUNT_SID (AC...), TWILIO_API_KEY (an API key SID, SK...), TWILIO_API_SECRET (that key&#39;s secret) and TWILIO_AUTH_TOKEN (the account&#39;s Auth Token, which checks every request from Twilio), and TWILIO_CALLER_ID (the business number, for example +12895550123) when it differs from the CarmaCars number of Site settings. The business number must be a Twilio number or a verified caller ID in Twilio. The site makes the TwiML App &quot;CarmaCars browser calls&quot; itself, and points a Twilio business number with no Voice URL at the site. For incoming calls to ring browsers, calls to the business number must reach that Twilio number (buy it in Twilio, or forward to it). Until all is set, <b class="gd-ui">Call</b> says what is missing.</div></aside><p class="gd-p">Sales sees customer numbers hidden. Viewing as a Sales rep, <b class="gd-ui">Reveal</b> shows a number; every reveal is in the audit log.</p></section><section class="gd-task" id="texts-and-calls-the-quo-phone-line-unanswered" data-gd-task><h2 class="gd-h2">Unanswered</h2><p class="gd-p"><b class="gd-ui">Leads</b> &gt; <b class="gd-ui">Unanswered</b> (customer service has it too): every customer text with no reply and every missed call not called back, oldest first. <b class="gd-ui">Reply</b> or <b class="gd-ui">Call back</b> opens the conversation; <b class="gd-ui">Mark answered</b> when it was answered another way. A customer waiting more than 15 minutes (Program settings, <b class="gd-ui">Unanswered SLA minutes</b>) alerts customer service and the Admins once. WhatsApp is not in the list: the morning digest reminds you to check it.</p></section><section class="gd-task" id="texts-and-calls-the-quo-phone-line-call-recording-and-transcripts-release-35" data-gd-task><h2 class="gd-h2">Call recording and transcripts (release 35)</h2><p class="gd-p">Calls placed from the site&#39;s Call button are recorded from the moment the customer answers. No caller notice plays.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The recording is copied to CarmaCars&#39; private storage and deleted at Twilio once our copy is safe (Program settings, on by default).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">It is turned into text by the speech model (paid by use); if the month&#39;s AI stop (US$40) is reached, the call waits until next month.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The transcript, its summary and Play recording show on the renter&#39;s, the lead&#39;s, the booking&#39;s and the conversation&#39;s history, for Admins, customer service and Sales.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">The transcript feeds the renter&#39;s and the lead&#39;s intent at once (hot, warm or cold, with what they said they want).</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Recording and deleting at Twilio are two switches in Program settings, under the phone settings.</div></li></ol></div></section><section class="gd-task" id="texts-and-calls-the-quo-phone-line-calls-first-texts-after-release-37" data-gd-task><h2 class="gd-h2">Calls first, texts after (release 37)</h2><p class="gd-p">Your main priority is always to be on the phone with people.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Answer a ringing call before anything else, and return a missed call at once.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Call before you text.</b> On a lead, a renter or a booking, <b class="gd-ui">Call</b> is the first button and <b class="gd-ui">Text</b> the second.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A text is a follow-up: after a call attempt (no answer, a voicemail left), or when the person asked for a text.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">On your To do and on <b class="gd-ui">Unanswered</b>, missed calls and call-backs are listed above unanswered texts.</div></li></ol></div></section><section class="gd-task" id="texts-and-calls-the-quo-phone-line-staff-lines-and-extensions-release-51" data-gd-task><h2 class="gd-h2">Staff lines and extensions (release 51)</h2><p class="gd-p">Each staff member can have an extension and their own Twilio number behind it. A call to that number rings only that person&#39;s browser phone, in the portal or the app. Nobody ever sees the number: you see its last 4 digits.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Team</b> &gt; <b class="gd-ui">Staff and roles</b>, <b class="gd-ui">Phone line</b> column: press <b class="gd-ui">Set extension</b> (empty takes the next free from 1) and <b class="gd-ui">Save</b>. Quo&#39;s phone menu takes one digit (0 to 9) a menu, up to 10 options; for more people, a digit can open a second menu.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Get a number</b>. The card shows Twilio&#39;s monthly price and the last 4 digits of the number it would sell. Nothing is bought yet. While the number of someone who left is still paid for, the row shows <b class="gd-ui">Use the free number</b> in place of <b class="gd-ui">Get a number</b>: it gives the person that number, and nothing is bought.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Buy for</b> the price shown. The number is bought, pointed at the site and recorded. The person gets an alert that the line is ready.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">In Quo, add the extension to the phone menu: Settings, Phone numbers, the CarmaCars number, &quot;Edit call flow&quot;, the &quot;Phone menu&quot; step, &quot;Add keypad option&quot;, the digit, then &quot;Forward call&quot; to the staff line. The site never shows the full number: it is in the Twilio Console under Phone Numbers, &quot;Active numbers&quot;, named &quot;CarmaCars staff line ext&quot; and the extension. Then press <b class="gd-ui">Added in Quo</b>. The phone menu greeting asks for an extension without naming staff, because any caller may dial one: &quot;If you know the extension of the person you are calling, enter it at any time.&quot;</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Release</b> gives the number back to Twilio and stops the monthly charge.</div></li></ol></div><p class="gd-p">Not online or not answered: the caller hears the line&#39;s message (Program setting phone_line_message) and the person gets the urgent alert <b class="gd-ui">Missed call on your line</b>.</p><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A number costs money every month. Only an Admin buys one, and only after seeing the price. The area code is Program setting phone_line_area_code (647).</div></aside></section>');
select app.guide_release_section('va', 'texts-and-calls', 'chapter', 'live-visitors-and-live-chat', 'Customer service and Sales answer texts to the CarmaCars number in the same place as live chat. Every call and text is kept with the renter, owner or lead it belongs to.

## Answer a text

1. Open **Visitors**, the **Chat** tab, and press **Texts and calls**. Unread texts and missed calls are counted on each number.
2. Choose a number: calls and texts in order, and beside them who it is, with their bookings.
3. Write the text and press **Send text**. It goes from the CarmaCars number.
4. **Suggest a reply** writes a draft into the box. Read it and change it: it is never sent until you press Send text.

## Unknown callers

Press **Unknown callers**. Type the name if they told you and press **Create lead**, or find the renter and press **Link to** their name.

## Unmatched calls, texts and emails

Open **Renters** > **Unmatched**: calls and texts from numbers nobody knows, and emails to rent@ from addresses on no renter or owner, from the last 30 days. Most tie themselves: every 15 minutes the site ties a number that has since become a renter''s, owner''s or staff member''s, puts each call, text and email of a renter on the booking it falls in by date, and puts an insurer adjuster''s calls on the insurer rental. Job applicants, toll-free business numbers and numbers that only got a sign-in code are not listed, and neither is mail from the systems and vendors we already know (Airwallex, Toronto Hydro, Keycafe, XCover, the Ontario business registry). Someone paying for a friend is the usual case. Press **Tie to a booking** and type the booking number: its calls and texts, or the email, show on that booking and its renter. **Tie to a renter** takes their email or phone. Spam, suppliers and wrong numbers: **Not a customer** with the reason. On an email, Not a customer covers its sender: every email from that address, before and after, leaves the list.

Quo''s contacts follow the site: everyone on the site with a phone number is a contact in Quo under the same name, added or updated within about five minutes. Change a name or number on the site, not in Quo: the site''s version is sent again.

## Missed calls

A missed call gives you the task "Missed call from ..." when you have Live chat or Texts and calls open; otherwise it waits in the customer service queue. Call back with the Call button, or text, then mark the task done. Quo itself texts the caller back, so do not send the same message again.

> Tip: A number that texted STOP gets no texts from us, booking texts included, until they text START. Prices go in a quote, never in a text from memory.

## Email, text or both

Each renter and owner chooses how we reach them. Their page in Admin shows it under How we reach them; ask an Admin, or change it there if you can open the page. Texts need a phone they verified with a code. Your own choice is on your Profile, under Messages.


## Call and Text buttons

Every Call and Text button in the staff portal (a booking, a renter, the Now view, the map''s cards, Visitors, the field jobs) goes through Quo, from the CarmaCars number.

1. Press **Text**: a small window opens with the person and the number. Write the text (sign it CarmaCars) and press **Send**. It goes out from the CarmaCars number at once and is kept in the person''s conversation under **Visitors** > **Chat** > **Texts and calls** (customer service and Sales); press **Open the conversation** to see it there. A number that asked for no texts is refused with the reason.
2. Press **Call**: on a phone the Quo app opens with the number in its dialer; press call there. On a computer the Quo web app opens in a new tab and the number is copied: open the dialer (Alt+C, or Ctrl+C on a Mac) and paste it. If Quo''s desktop app is your computer''s calling app, tick **On this computer, call with the Quo desktop app** once: Call then opens it straight away. Every call is noted on the conversation as Call started from the site, and Quo adds the call itself when it ends.
3. Fleet, finance and field staff can call and text the people of their work (renters, owners, leads and staff); customer service and Sales any number.
4. An Admin can switch the buttons back to the phone''s own apps in Program settings. With Phone and texts off, the buttons use the phone''s own apps too.

## Who is calling: the caller pop-up (release 34)

Customer service: when someone calls the CarmaCars number, a panel opens at the bottom right of every page of your portal (across the bottom on a phone) while the phone rings, and stays while the call goes on and for 3 minutes after it ends.

1. A renter: their name, the booking on rent (or the next one coming) with the car, the balance they owe now (**overdue** when a payment is late), the deposit (held, waived, released, or not taken yet), what they are waiting on (a request, an offer, a change, a question to them, an open To do) and the last three notes.
2. Write what the call was about in **Note about this call** and press **Add note**. It is kept on the renter with the time, your name and the booking.
3. **Open the renter''s page** opens their record. If it is outside your window, opening it from their call is logged as an opening for 24 hours with the reason Incoming call, as **Open with a reason** is.
4. An unknown number shows **Unknown caller**: press **Create lead** to keep it as a phone lead.
5. Press the line at the top right of the call to minimize it: it becomes a small chip at the bottom of the page with the caller''s name and the call''s timer. Clicking anywhere outside the panel, or pressing Esc, minimizes it too. Press the chip to open the call again.
6. Press the cross to close a call; it stays closed in this browser. A new call always opens by itself.

## Calls through the site (release 48)

1. A call you place from the site (the Call button) opens the pop-up at once with the Call helper, for you only. It says **Your call: on now**, then **Call ended**.
2. A call to the CarmaCars number that rings your browser opens the pop-up for you too. Sales get it now, not only customer service and Fleet.
3. Every call through the site is recorded, turned into text and summarised. Open the renter and choose **Calls** in the Activity log: press **Play** or **Show the transcript** on a call.

## The Call helper (release 43)

Inside every call on the pop-up, the **Call helper** tells you what to say and do. It is made for your first weeks; press **Hide** when you no longer need it (**Show** brings it back).

1. **Say**: the greeting to read out, with your first name, and the caller''s name and booking when we know them. Start every call with it.
2. **What is the call about?** Press the button that fits: New booking or price question, Change or extend a booking, Running late or late return, Pick-up and delivery, Deposit and payments, Insurance and protection, Accident or damage, Complaint, Owner wants to list a car, or Job applicant. You get 3 to 6 short steps. Words in bold quotes are what to say; a link opens the right page of your portal. **All situations** goes back.
3. **Search the quick answers**: type a word (deposit, late, cancel, km) for the short answer to the questions callers ask most.
4. The amounts, days and percentages in the steps and answers come from the settings, so they are always the ones in force. Never quote a price from memory: the offer screen works it out.
5. Always finish with **Note about this call**.

> Good to know: An Admin writes the greetings, the steps and the answers. Something wrong or missing? Tell an Admin: they change it in Settings and you see it on the next call.

## Renter notes (release 34)

A renter''s record (**Find a renter**, then Open) has **Add a note**, and the notes are in its Activity log (chip **Notes**), newest first, each with the date and time, who wrote it and their role. Add a note for every situation: what they asked, what you told them, what happens next. Notes cannot be changed or removed by staff, so write a new note to correct one; an Admin can remove a note with a reason. The notes also show on the caller pop-up and on a renter''s conversation in Texts and calls.

## Lanes, the Call button and hidden numbers (release 35)
1. Each conversation has a lane: **Fleet** for a car on rent, or a pickup, return, delivery or collection within a day; **Customer service** for the rest. The inbox has a tab for each. The caller pop-up rings for Fleet first on Fleet''s calls; customer service gets them when no Fleet staff member is on duty or nobody answered within 20 seconds.
2. **Call** places the call in your browser (release 44, below): the customer sees the CarmaCars number, and the call is noted on their history with its length. Until calling from the site is set up, **Call** opens Quo as before and says why.
3. Sales sees customer numbers hidden, like (647) •••-••00. Use **Call** and **Text** on the page: the number is found on our side. Search by phone still works.

## Calls in your browser (release 44)

You make and take calls in the staff portal, in your browser, on the CarmaCars number. Your own phone number is never used and never shown, wherever you work from.

1. Use a computer with a headset (or earphones with a microphone) in Chrome, Edge or Safari. The first time you call, the browser asks to use the microphone: press **Allow**.
2. Press **Call** on a lead, a renter, a booking or any staff page. The call screen opens (a card at the bottom left on a computer, the whole screen on a phone) with the person''s name, the number and **Starting the call...**, then the call''s timer once they answer. The customer sees the CarmaCars number. Sales: the number stays hidden, the call goes through all the same.
3. To call someone without opening their page, press the round green phone button at the bottom left. **Keypad**: type any number and press the green button. **Contacts**: the people you called last, or type a name or number to find a lead (Sales: your own leads) or a renter, then tap the person.
4. During the call: **Mute**, **Keypad** (for a phone menu that asks you to press a number), **Speaker** (choose the microphone and, where the browser allows, the speaker), **Hold** and the red **End call** button. **End call** is always on the screen, also while the call is still starting (it then says **Cancel**). Switching apps on a phone keeps the call on; closing the page ends a call that is still starting.
5. Incoming calls: when someone calls the CarmaCars number, your browser rings while a staff page is open (customer service and Sales by default). Press **Answer** or **Decline**. The first person to answer takes the call and the others stop ringing. You see the caller''s name when we know it (Sales: the number hidden).
6. Nobody online, or nobody answers: the caller hears a short message, and it is a missed call with its task, like every missed call. A call is never forwarded to your own phone.
7. Keep a staff page open during your shift with the computer''s sound on, so you hear the ring.
8. A call that fails (the microphone not allowed, the connection lost): the call screen says what to do. Press **Close**, fix it and call again.

## Calls first, texts after (release 37)

Your main priority is always to be on the phone with people.

1. Answer a ringing call before anything else, and return a missed call at once.
2. **Call before you text.** On a lead, a renter or a booking, **Call** is the first button and **Text** the second.
3. A text is a follow-up: after a call attempt (no answer, a voicemail left), or when the person asked for a text.
4. On your To do and on **Unanswered**, missed calls and call-backs are listed above unanswered texts.

## A lead you handle on a call (release 37)

When you answer or place a call with a lead, add a note on it, or create it from a call, the lead is yours for a limited time (15 minutes, as a Sales claim; an Admin can change it in **Settings** > **Sales**). Every call you handle adds the time again.

- Sales see **Being handled by** your first name and your function with the time, on the lead and in every list. They cannot claim it, call, text or email it, or set an outcome meanwhile, and **Next lead** skips it.
- Another customer service or Fleet person can still work it; their call or note takes the hold over.
- When it ends, the lead goes back to the salesperson who had a claim on it or who brought it, else to the open list. An Admin can **Release hold** earlier.
- A booking made from the lead is credited as always: customer service and Fleet get no sales commission for it.
- Nobody who has not finished onboarding holds a lead.

## Calling from the site: your mobile (release 40)

**Call** on a lead, a renter, a request or a booking rings your own mobile first, then connects the person. They see the CarmaCars number, never yours. Sales see the number hidden and call this way only.

1. The first time, with no mobile on your profile, a small window asks **Your mobile number**. Type your Canadian or US mobile (10 digits, for example (647) 555-0123) and press **Save and call**. No code is texted: it is saved to your profile and the call starts.
2. Your phone rings. Answer it: you hear "CarmaCars call. Connecting you now." and the person''s phone rings.
3. A call that cannot start says why in the same window, with **Try again**. Calling from the site not set up: ask customer service or an Admin to call, and tell an Admin.
4. To add your number as a sign-in, use **Profile** > **Sign-in** > **Add and verify my phone number**. No code after a minute? Press **Resend the code**, or **Save it without a code**: calls still ring it, but you sign in with your email until it is verified.


## Your extension (release 51)

Your Admin may give you an extension on the CarmaCars phone menu. Callers press it and the call rings your browser phone, in the portal and in the app, while you are signed in. Your extension is on your **Profile**. Keep a staff page open on your shift; a call you miss is in your alerts as **Missed call on your line**.


## Which calls you see (REQ-933)

The call pop-up shows you only your own calls: the ones you place from the site and the ones you answer, including a call to your extension. A call another person is on, or one nobody has answered, does not show on your screen. An Admin sees every call. If you were told a call was for you and it did not ring, tell the office.
', 'Texts and calls', 'Reading and answering texts, suggestions, unknown callers and missed calls.',
  'Customer service and Sales answer texts to the CarmaCars number in the same place as live chat. Every call and text is kept with the renter, owner or lead it belongs to.

## Answer a text

1. Open **Visitors**, the **Chat** tab, and press **Texts and calls**. Unread texts and missed calls are counted on each number.
2. Choose a number: calls and texts in order, and beside them who it is, with their bookings.
3. Write the text and press **Send text**. It goes from the CarmaCars number.
4. **Suggest a reply** writes a draft into the box. Read it and change it: it is never sent until you press Send text.

## Unknown callers

Press **Unknown callers**. Type the name if they told you and press **Create lead**, or find the renter and press **Link to** their name.

## Unmatched calls, texts and emails

Open **Renters** > **Unmatched**: calls and texts from numbers nobody knows, and emails to rent@ from addresses on no renter or owner, from the last 30 days. Most tie themselves: every 15 minutes the site ties a number that has since become a renter''s, owner''s or staff member''s, puts each call, text and email of a renter on the booking it falls in by date, and puts an insurer adjuster''s calls on the insurer rental. Job applicants, toll-free business numbers and numbers that only got a sign-in code are not listed, and neither is mail from the systems and vendors we already know (Airwallex, Toronto Hydro, Keycafe, XCover, the Ontario business registry). Someone paying for a friend is the usual case. Press **Tie to a booking** and type the booking number: its calls and texts, or the email, show on that booking and its renter. **Tie to a renter** takes their email or phone. Spam, suppliers and wrong numbers: **Not a customer** with the reason. On an email, Not a customer covers its sender: every email from that address, before and after, leaves the list.

Quo''s contacts follow the site: everyone on the site with a phone number is a contact in Quo under the same name, added or updated within about five minutes. Change a name or number on the site, not in Quo: the site''s version is sent again.

## Missed calls

A missed call gives you the task "Missed call from ..." when you have Live chat or Texts and calls open; otherwise it waits in the customer service queue. Call back with the Call button, or text, then mark the task done. Quo itself texts the caller back, so do not send the same message again.

> Tip: A number that texted STOP gets no texts from us, booking texts included, until they text START. Prices go in a quote, never in a text from memory.

## Email, text or both

Each renter and owner chooses how we reach them. Their page in Admin shows it under How we reach them; ask an Admin, or change it there if you can open the page. Texts need a phone they verified with a code. Your own choice is on your Profile, under Messages.


## Call and Text buttons

Every Call and Text button in the staff portal (a booking, a renter, the Now view, the map''s cards, Visitors, the field jobs) goes through Quo, from the CarmaCars number.

1. Press **Text**: a small window opens with the person and the number. Write the text (sign it CarmaCars) and press **Send**. It goes out from the CarmaCars number at once and is kept in the person''s conversation under **Visitors** > **Chat** > **Texts and calls** (customer service and Sales); press **Open the conversation** to see it there. A number that asked for no texts is refused with the reason.
2. Press **Call**: on a phone the Quo app opens with the number in its dialer; press call there. On a computer the Quo web app opens in a new tab and the number is copied: open the dialer (Alt+C, or Ctrl+C on a Mac) and paste it. If Quo''s desktop app is your computer''s calling app, tick **On this computer, call with the Quo desktop app** once: Call then opens it straight away. Every call is noted on the conversation as Call started from the site, and Quo adds the call itself when it ends.
3. Fleet, finance and field staff can call and text the people of their work (renters, owners, leads and staff); customer service and Sales any number.
4. An Admin can switch the buttons back to the phone''s own apps in Program settings. With Phone and texts off, the buttons use the phone''s own apps too.

## Who is calling: the caller pop-up (release 34)

Customer service: when someone calls the CarmaCars number, a panel opens at the bottom right of every page of your portal (across the bottom on a phone) while the phone rings, and stays while the call goes on and for 3 minutes after it ends (15 minutes for an insurance company).

1. A renter: their name, the booking on rent (or the next one coming) with the car, the balance they owe now (**overdue** when a payment is late), the deposit (held, waived, released, or not taken yet), what they are waiting on (a request, an offer, a change, a question to them, an open To do) and the last three notes.
2. Write what the call was about in **Note about this call** and press **Add note**. It is kept on the renter with the time, your name and the booking.
3. **Open the renter''s page** opens their record. If it is outside your window, opening it from their call is logged as an opening for 24 hours with the reason Incoming call, as **Open with a reason** is.
4. An unknown number shows **Unknown caller**: press **Create lead** to keep it as a phone lead.
5. Press the line at the top right of the call to minimize it: it becomes a small chip at the bottom of the page with the caller''s name and the call''s timer. Clicking anywhere outside the panel, or pressing Esc, minimizes it too. Press the chip to open the call again.
6. Press the cross to close a call; it stays closed in this browser. A new call always opens by itself.

## Calls through the site (release 48)

1. A call you place from the site (the Call button) opens the pop-up at once with the Call helper, for you only. It says **Your call: on now**, then **Call ended**.
2. A call to the CarmaCars number that rings your browser opens the pop-up for you too. Sales get it now, not only customer service and Fleet.
3. Every call through the site is recorded, turned into text and summarised. Open the renter and choose **Calls** in the Activity log: press **Play** or **Show the transcript** on a call.

## The Call helper (release 43)

Inside every call on the pop-up, the **Call helper** tells you what to say and do. It is made for your first weeks; press **Hide** when you no longer need it (**Show** brings it back).

1. **Say**: the greeting to read out, with your first name, and the caller''s name and booking when we know them. Start every call with it.
2. **What is the call about?** Press the button that fits: New booking or price question, Change or extend a booking, Running late or late return, Pick-up and delivery, Deposit and payments, Insurance and protection, Accident or damage, Complaint, Owner wants to list a car, or Job applicant. You get 3 to 6 short steps. Words in bold quotes are what to say; a link opens the right page of your portal. **All situations** goes back.
3. **Search the quick answers**: type a word (deposit, late, cancel, km) for the short answer to the questions callers ask most.
4. The amounts, days and percentages in the steps and answers come from the settings, so they are always the ones in force. Never quote a price from memory: the offer screen works it out.
5. Always finish with **Note about this call**.

> Good to know: An Admin writes the greetings, the steps and the answers. Something wrong or missing? Tell an Admin: they change it in Settings and you see it on the next call.

## Renter notes (release 34)

A renter''s record (**Find a renter**, then Open) has **Add a note**, and the notes are in its Activity log (chip **Notes**), newest first, each with the date and time, who wrote it and their role. Add a note for every situation: what they asked, what you told them, what happens next. Notes cannot be changed or removed by staff, so write a new note to correct one; an Admin can remove a note with a reason. The notes also show on the caller pop-up and on a renter''s conversation in Texts and calls.

## Lanes, the Call button and hidden numbers (release 35)
1. Each conversation has a lane: **Fleet** for a car on rent, or a pickup, return, delivery or collection within a day; **Customer service** for the rest. The inbox has a tab for each. The caller pop-up rings for Fleet first on Fleet''s calls; customer service gets them when no Fleet staff member is on duty or nobody answered within 20 seconds.
2. **Call** places the call in your browser (release 44, below): the customer sees the CarmaCars number, and the call is noted on their history with its length. Until calling from the site is set up, **Call** opens Quo as before and says why.
3. Sales sees customer numbers hidden, like (647) •••-••00. Use **Call** and **Text** on the page: the number is found on our side. Search by phone still works.

## Calls in your browser (release 44)

You make and take calls in the staff portal, in your browser, on the CarmaCars number. Your own phone number is never used and never shown, wherever you work from.

1. Use a computer with a headset (or earphones with a microphone) in Chrome, Edge or Safari. The first time you call, the browser asks to use the microphone: press **Allow**.
2. Press **Call** on a lead, a renter, a booking or any staff page. The call screen opens (a card at the bottom left on a computer, the whole screen on a phone) with the person''s name, the number and **Starting the call...**, then the call''s timer once they answer. The customer sees the CarmaCars number. Sales: the number stays hidden, the call goes through all the same.
3. To call someone without opening their page, press the round green phone button at the bottom left. **Keypad**: type any number and press the green button. **Contacts**: the people you called last, or type a name or number to find a lead (Sales: your own leads) or a renter, then tap the person.
4. During the call: **Mute**, **Keypad** (for a phone menu that asks you to press a number), **Speaker** (choose the microphone and, where the browser allows, the speaker), **Hold** and the red **End call** button. **End call** is always on the screen, also while the call is still starting (it then says **Cancel**). Switching apps on a phone keeps the call on; closing the page ends a call that is still starting.
5. Incoming calls: when someone calls the CarmaCars number, your browser rings while a staff page is open (customer service and Sales by default). Press **Answer** or **Decline**. The first person to answer takes the call and the others stop ringing. You see the caller''s name when we know it (Sales: the number hidden).
6. Nobody online, or nobody answers: the caller hears a short message, and it is a missed call with its task, like every missed call. A call is never forwarded to your own phone.
7. Keep a staff page open during your shift with the computer''s sound on, so you hear the ring.
8. A call that fails (the microphone not allowed, the connection lost): the call screen says what to do. Press **Close**, fix it and call again.

## Calls first, texts after (release 37)

Your main priority is always to be on the phone with people.

1. Answer a ringing call before anything else, and return a missed call at once.
2. **Call before you text.** On a lead, a renter or a booking, **Call** is the first button and **Text** the second.
3. A text is a follow-up: after a call attempt (no answer, a voicemail left), or when the person asked for a text.
4. On your To do and on **Unanswered**, missed calls and call-backs are listed above unanswered texts.

## A lead you handle on a call (release 37)

When you answer or place a call with a lead, add a note on it, or create it from a call, the lead is yours for a limited time (15 minutes, as a Sales claim; an Admin can change it in **Settings** > **Sales**). Every call you handle adds the time again.

- Sales see **Being handled by** your first name and your function with the time, on the lead and in every list. They cannot claim it, call, text or email it, or set an outcome meanwhile, and **Next lead** skips it.
- Another customer service or Fleet person can still work it; their call or note takes the hold over.
- When it ends, the lead goes back to the salesperson who had a claim on it or who brought it, else to the open list. An Admin can **Release hold** earlier.
- A booking made from the lead is credited as always: customer service and Fleet get no sales commission for it.
- Nobody who has not finished onboarding holds a lead.

## Calling from the site: your mobile (release 40)

**Call** on a lead, a renter, a request or a booking rings your own mobile first, then connects the person. They see the CarmaCars number, never yours. Sales see the number hidden and call this way only.

1. The first time, with no mobile on your profile, a small window asks **Your mobile number**. Type your Canadian or US mobile (10 digits, for example (647) 555-0123) and press **Save and call**. No code is texted: it is saved to your profile and the call starts.
2. Your phone rings. Answer it: you hear "CarmaCars call. Connecting you now." and the person''s phone rings.
3. A call that cannot start says why in the same window, with **Try again**. Calling from the site not set up: ask customer service or an Admin to call, and tell an Admin.
4. To add your number as a sign-in, use **Profile** > **Sign-in** > **Add and verify my phone number**. No code after a minute? Press **Resend the code**, or **Save it without a code**: calls still ring it, but you sign in with your email until it is verified.


## Your extension (release 51)

Your Admin may give you an extension on the CarmaCars phone menu. Callers press it and the call rings your browser phone, in the portal and in the app, while you are signed in. Your extension is on your **Profile**. Keep a staff page open on your shift; a call you miss is in your alerts as **Missed call on your line**.


## Which calls you see (REQ-933)

The call pop-up shows you only your own calls: the ones you place from the site and the ones you answer, including a call to your extension. A call another person is on, or one nobody has answered, does not show on your screen. An Admin sees every call. If you were told a call was for you and it did not ring, tell the office.
',
  '<p class="gd-p">Customer service and Sales answer texts to the CarmaCars number in the same place as live chat. Every call and text is kept with the renter, owner or lead it belongs to.</p><section class="gd-task" id="texts-and-calls-answer-a-text" data-gd-task><h2 class="gd-h2">Answer a text</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Visitors</b>, the <b class="gd-ui">Chat</b> tab, and press <b class="gd-ui">Texts and calls</b>. Unread texts and missed calls are counted on each number.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Choose a number: calls and texts in order, and beside them who it is, with their bookings.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Write the text and press <b class="gd-ui">Send text</b>. It goes from the CarmaCars number.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Suggest a reply</b> writes a draft into the box. Read it and change it: it is never sent until you press Send text.</div></li></ol></div></section><section class="gd-task" id="texts-and-calls-unknown-callers" data-gd-task><h2 class="gd-h2">Unknown callers</h2><p class="gd-p">Press <b class="gd-ui">Unknown callers</b>. Type the name if they told you and press <b class="gd-ui">Create lead</b>, or find the renter and press <b class="gd-ui">Link to</b> their name.</p></section><section class="gd-task" id="texts-and-calls-unmatched-calls-texts-and-emails" data-gd-task><h2 class="gd-h2">Unmatched calls, texts and emails</h2><p class="gd-p">Open <b class="gd-ui">Renters</b> &gt; <b class="gd-ui">Unmatched</b>: calls and texts from numbers nobody knows, and emails to rent@ from addresses on no renter or owner, from the last 30 days. Most tie themselves: every 15 minutes the site ties a number that has since become a renter&#39;s, owner&#39;s or staff member&#39;s, puts each call, text and email of a renter on the booking it falls in by date, and puts an insurer adjuster&#39;s calls on the insurer rental. Job applicants, toll-free business numbers and numbers that only got a sign-in code are not listed, and neither is mail from the systems and vendors we already know (Airwallex, Toronto Hydro, Keycafe, XCover, the Ontario business registry). Someone paying for a friend is the usual case. Press <b class="gd-ui">Tie to a booking</b> and type the booking number: its calls and texts, or the email, show on that booking and its renter. <b class="gd-ui">Tie to a renter</b> takes their email or phone. Spam, suppliers and wrong numbers: <b class="gd-ui">Not a customer</b> with the reason. On an email, Not a customer covers its sender: every email from that address, before and after, leaves the list.</p><p class="gd-p">Quo&#39;s contacts follow the site: everyone on the site with a phone number is a contact in Quo under the same name, added or updated within about five minutes. Change a name or number on the site, not in Quo: the site&#39;s version is sent again.</p></section><section class="gd-task" id="texts-and-calls-missed-calls" data-gd-task><h2 class="gd-h2">Missed calls</h2><p class="gd-p">A missed call gives you the task &quot;Missed call from ...&quot; when you have Live chat or Texts and calls open; otherwise it waits in the customer service queue. Call back with the Call button, or text, then mark the task done. Quo itself texts the caller back, so do not send the same message again.</p><aside class="gd-box"><span class="gd-lbl">Tip</span><div>A number that texted STOP gets no texts from us, booking texts included, until they text START. Prices go in a quote, never in a text from memory.</div></aside></section><section class="gd-task" id="texts-and-calls-email-text-or-both" data-gd-task><h2 class="gd-h2">Email, text or both</h2><p class="gd-p">Each renter and owner chooses how we reach them. Their page in Admin shows it under How we reach them; ask an Admin, or change it there if you can open the page. Texts need a phone they verified with a code. Your own choice is on your Profile, under Messages.</p></section><section class="gd-task" id="texts-and-calls-call-and-text-buttons" data-gd-task><h2 class="gd-h2">Call and Text buttons</h2><p class="gd-p">Every Call and Text button in the staff portal (a booking, a renter, the Now view, the map&#39;s cards, Visitors, the field jobs) goes through Quo, from the CarmaCars number.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Text</b>: a small window opens with the person and the number. Write the text (sign it CarmaCars) and press <b class="gd-ui">Send</b>. It goes out from the CarmaCars number at once and is kept in the person&#39;s conversation under <b class="gd-ui">Visitors</b> &gt; <b class="gd-ui">Chat</b> &gt; <b class="gd-ui">Texts and calls</b> (customer service and Sales); press <b class="gd-ui">Open the conversation</b> to see it there. A number that asked for no texts is refused with the reason.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Call</b>: on a phone the Quo app opens with the number in its dialer; press call there. On a computer the Quo web app opens in a new tab and the number is copied: open the dialer (Alt+C, or Ctrl+C on a Mac) and paste it. If Quo&#39;s desktop app is your computer&#39;s calling app, tick <b class="gd-ui">On this computer, call with the Quo desktop app</b> once: Call then opens it straight away. Every call is noted on the conversation as Call started from the site, and Quo adds the call itself when it ends.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Fleet, finance and field staff can call and text the people of their work (renters, owners, leads and staff); customer service and Sales any number.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">An Admin can switch the buttons back to the phone&#39;s own apps in Program settings. With Phone and texts off, the buttons use the phone&#39;s own apps too.</div></li></ol></div></section><section class="gd-task" id="texts-and-calls-who-is-calling-the-caller-pop-up-release-34" data-gd-task><h2 class="gd-h2">Who is calling: the caller pop-up (release 34)</h2><p class="gd-p">Customer service: when someone calls the CarmaCars number, a panel opens at the bottom right of every page of your portal (across the bottom on a phone) while the phone rings, and stays while the call goes on and for 3 minutes after it ends (15 minutes for an insurance company).</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A renter: their name, the booking on rent (or the next one coming) with the car, the balance they owe now (<b class="gd-ui">overdue</b> when a payment is late), the deposit (held, waived, released, or not taken yet), what they are waiting on (a request, an offer, a change, a question to them, an open To do) and the last three notes.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Write what the call was about in <b class="gd-ui">Note about this call</b> and press <b class="gd-ui">Add note</b>. It is kept on the renter with the time, your name and the booking.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Open the renter&#39;s page</b> opens their record. If it is outside your window, opening it from their call is logged as an opening for 24 hours with the reason Incoming call, as <b class="gd-ui">Open with a reason</b> is.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">An unknown number shows <b class="gd-ui">Unknown caller</b>: press <b class="gd-ui">Create lead</b> to keep it as a phone lead.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Press the line at the top right of the call to minimize it: it becomes a small chip at the bottom of the page with the caller&#39;s name and the call&#39;s timer. Clicking anywhere outside the panel, or pressing Esc, minimizes it too. Press the chip to open the call again.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">Press the cross to close a call; it stays closed in this browser. A new call always opens by itself.</div></li></ol></div></section><section class="gd-task" id="texts-and-calls-calls-through-the-site-release-48" data-gd-task><h2 class="gd-h2">Calls through the site (release 48)</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A call you place from the site (the Call button) opens the pop-up at once with the Call helper, for you only. It says <b class="gd-ui">Your call: on now</b>, then <b class="gd-ui">Call ended</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">A call to the CarmaCars number that rings your browser opens the pop-up for you too. Sales get it now, not only customer service and Fleet.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Every call through the site is recorded, turned into text and summarised. Open the renter and choose <b class="gd-ui">Calls</b> in the Activity log: press <b class="gd-ui">Play</b> or <b class="gd-ui">Show the transcript</b> on a call.</div></li></ol></div></section><section class="gd-task" id="texts-and-calls-the-call-helper-release-43" data-gd-task><h2 class="gd-h2">The Call helper (release 43)</h2><p class="gd-p">Inside every call on the pop-up, the <b class="gd-ui">Call helper</b> tells you what to say and do. It is made for your first weeks; press <b class="gd-ui">Hide</b> when you no longer need it (<b class="gd-ui">Show</b> brings it back).</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Say</b>: the greeting to read out, with your first name, and the caller&#39;s name and booking when we know them. Start every call with it.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">What is the call about?</b> Press the button that fits: New booking or price question, Change or extend a booking, Running late or late return, Pick-up and delivery, Deposit and payments, Insurance and protection, Accident or damage, Complaint, Owner wants to list a car, or Job applicant. You get 3 to 6 short steps. Words in bold quotes are what to say; a link opens the right page of your portal. <b class="gd-ui">All situations</b> goes back.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Search the quick answers</b>: type a word (deposit, late, cancel, km) for the short answer to the questions callers ask most.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">The amounts, days and percentages in the steps and answers come from the settings, so they are always the ones in force. Never quote a price from memory: the offer screen works it out.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Always finish with <b class="gd-ui">Note about this call</b>.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>An Admin writes the greetings, the steps and the answers. Something wrong or missing? Tell an Admin: they change it in Settings and you see it on the next call.</div></aside></section><section class="gd-task" id="texts-and-calls-renter-notes-release-34" data-gd-task><h2 class="gd-h2">Renter notes (release 34)</h2><p class="gd-p">A renter&#39;s record (<b class="gd-ui">Find a renter</b>, then Open) has <b class="gd-ui">Add a note</b>, and the notes are in its Activity log (chip <b class="gd-ui">Notes</b>), newest first, each with the date and time, who wrote it and their role. Add a note for every situation: what they asked, what you told them, what happens next. Notes cannot be changed or removed by staff, so write a new note to correct one; an Admin can remove a note with a reason. The notes also show on the caller pop-up and on a renter&#39;s conversation in Texts and calls.</p></section><section class="gd-task" id="texts-and-calls-lanes-the-call-button-and-hidden-numbers-release-35" data-gd-task><h2 class="gd-h2">Lanes, the Call button and hidden numbers (release 35)</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Each conversation has a lane: <b class="gd-ui">Fleet</b> for a car on rent, or a pickup, return, delivery or collection within a day; <b class="gd-ui">Customer service</b> for the rest. The inbox has a tab for each. The caller pop-up rings for Fleet first on Fleet&#39;s calls; customer service gets them when no Fleet staff member is on duty or nobody answered within 20 seconds.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Call</b> places the call in your browser (release 44, below): the customer sees the CarmaCars number, and the call is noted on their history with its length. Until calling from the site is set up, <b class="gd-ui">Call</b> opens Quo as before and says why.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Sales sees customer numbers hidden, like (647) •••-••00. Use <b class="gd-ui">Call</b> and <b class="gd-ui">Text</b> on the page: the number is found on our side. Search by phone still works.</div></li></ol></div></section><section class="gd-task" id="texts-and-calls-calls-in-your-browser-release-44" data-gd-task><h2 class="gd-h2">Calls in your browser (release 44)</h2><p class="gd-p">You make and take calls in the staff portal, in your browser, on the CarmaCars number. Your own phone number is never used and never shown, wherever you work from.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Use a computer with a headset (or earphones with a microphone) in Chrome, Edge or Safari. The first time you call, the browser asks to use the microphone: press <b class="gd-ui">Allow</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Call</b> on a lead, a renter, a booking or any staff page. The call screen opens (a card at the bottom left on a computer, the whole screen on a phone) with the person&#39;s name, the number and <b class="gd-ui">Starting the call...</b>, then the call&#39;s timer once they answer. The customer sees the CarmaCars number. Sales: the number stays hidden, the call goes through all the same.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">To call someone without opening their page, press the round green phone button at the bottom left. <b class="gd-ui">Keypad</b>: type any number and press the green button. <b class="gd-ui">Contacts</b>: the people you called last, or type a name or number to find a lead (Sales: your own leads) or a renter, then tap the person.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">During the call: <b class="gd-ui">Mute</b>, <b class="gd-ui">Keypad</b> (for a phone menu that asks you to press a number), <b class="gd-ui">Speaker</b> (choose the microphone and, where the browser allows, the speaker), <b class="gd-ui">Hold</b> and the red <b class="gd-ui">End call</b> button. <b class="gd-ui">End call</b> is always on the screen, also while the call is still starting (it then says <b class="gd-ui">Cancel</b>). Switching apps on a phone keeps the call on; closing the page ends a call that is still starting.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Incoming calls: when someone calls the CarmaCars number, your browser rings while a staff page is open (customer service and Sales by default). Press <b class="gd-ui">Answer</b> or <b class="gd-ui">Decline</b>. The first person to answer takes the call and the others stop ringing. You see the caller&#39;s name when we know it (Sales: the number hidden).</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">Nobody online, or nobody answers: the caller hears a short message, and it is a missed call with its task, like every missed call. A call is never forwarded to your own phone.</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">Keep a staff page open during your shift with the computer&#39;s sound on, so you hear the ring.</div></li><li><span class="gd-n" aria-hidden="true">8</span><div class="gd-t">A call that fails (the microphone not allowed, the connection lost): the call screen says what to do. Press <b class="gd-ui">Close</b>, fix it and call again.</div></li></ol></div></section><section class="gd-task" id="texts-and-calls-calls-first-texts-after-release-37" data-gd-task><h2 class="gd-h2">Calls first, texts after (release 37)</h2><p class="gd-p">Your main priority is always to be on the phone with people.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Answer a ringing call before anything else, and return a missed call at once.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Call before you text.</b> On a lead, a renter or a booking, <b class="gd-ui">Call</b> is the first button and <b class="gd-ui">Text</b> the second.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A text is a follow-up: after a call attempt (no answer, a voicemail left), or when the person asked for a text.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">On your To do and on <b class="gd-ui">Unanswered</b>, missed calls and call-backs are listed above unanswered texts.</div></li></ol></div></section><section class="gd-task" id="texts-and-calls-a-lead-you-handle-on-a-call-release-37" data-gd-task><h2 class="gd-h2">A lead you handle on a call (release 37)</h2><p class="gd-p">When you answer or place a call with a lead, add a note on it, or create it from a call, the lead is yours for a limited time (15 minutes, as a Sales claim; an Admin can change it in <b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Sales</b>). Every call you handle adds the time again.</p><ul class="gd-ul"><li>Sales see <b class="gd-ui">Being handled by</b> your first name and your function with the time, on the lead and in every list. They cannot claim it, call, text or email it, or set an outcome meanwhile, and <b class="gd-ui">Next lead</b> skips it.</li><li>Another customer service or Fleet person can still work it; their call or note takes the hold over.</li><li>When it ends, the lead goes back to the salesperson who had a claim on it or who brought it, else to the open list. An Admin can <b class="gd-ui">Release hold</b> earlier.</li><li>A booking made from the lead is credited as always: customer service and Fleet get no sales commission for it.</li><li>Nobody who has not finished onboarding holds a lead.</li></ul></section><section class="gd-task" id="texts-and-calls-calling-from-the-site-your-mobile-release-40" data-gd-task><h2 class="gd-h2">Calling from the site: your mobile (release 40)</h2><p class="gd-p"><b class="gd-ui">Call</b> on a lead, a renter, a request or a booking rings your own mobile first, then connects the person. They see the CarmaCars number, never yours. Sales see the number hidden and call this way only.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The first time, with no mobile on your profile, a small window asks <b class="gd-ui">Your mobile number</b>. Type your Canadian or US mobile (10 digits, for example (647) 555-0123) and press <b class="gd-ui">Save and call</b>. No code is texted: it is saved to your profile and the call starts.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Your phone rings. Answer it: you hear &quot;CarmaCars call. Connecting you now.&quot; and the person&#39;s phone rings.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A call that cannot start says why in the same window, with <b class="gd-ui">Try again</b>. Calling from the site not set up: ask customer service or an Admin to call, and tell an Admin.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">To add your number as a sign-in, use <b class="gd-ui">Profile</b> &gt; <b class="gd-ui">Sign-in</b> &gt; <b class="gd-ui">Add and verify my phone number</b>. No code after a minute? Press <b class="gd-ui">Resend the code</b>, or <b class="gd-ui">Save it without a code</b>: calls still ring it, but you sign in with your email until it is verified.</div></li></ol></div></section><section class="gd-task" id="texts-and-calls-your-extension-release-51" data-gd-task><h2 class="gd-h2">Your extension (release 51)</h2><p class="gd-p">Your Admin may give you an extension on the CarmaCars phone menu. Callers press it and the call rings your browser phone, in the portal and in the app, while you are signed in. Your extension is on your <b class="gd-ui">Profile</b>. Keep a staff page open on your shift; a call you miss is in your alerts as <b class="gd-ui">Missed call on your line</b>.</p></section><section class="gd-task" id="texts-and-calls-which-calls-you-see-req-933" data-gd-task><h2 class="gd-h2">Which calls you see (REQ-933)</h2><p class="gd-p">The call pop-up shows you only your own calls: the ones you place from the site and the ones you answer, including a call to your extension. A call another person is on, or one nobody has answered, does not show on your screen. An Admin sees every call. If you were told a call was for you and it did not ring, tell the office.</p></section>');
-- GUIDES 7424 END
