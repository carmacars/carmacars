"""Chapters for what release train 2 changed (REQ-782). Each function adds chapters to one guide, before its Quick reference.

Text only: no screenshots. Button and menu names are copied from the code (web/src). The same calls build the PDFs
(lib.Guide) and the Markdown the portals store (export.MdGuide), so a chapter is written once.
"""
from lib import B, P, U


def va(g):
    g.chapter('Growth',
              "The Growth operator looks after marketing, ads, SEO and the leads, helps the salespeople, prepares the town hall and the Admin weekly call, and reviews each car's numbers. An Admin gives you the Growth function.",
              blurb="Leads, the salespeople, marketing and each car's numbers.")
    g.task('Your Growth page')
    g.steps([
        f'Open {B("Growth")}. The tiles show the new, open and won leads of the last 30 days and the next town hall and Admin weekly call.',
        f'{B("Where leads came from")} and {B("Leads by kind")} show which channels bring leads.',
        f'{B("Salespeople")} shows each salesperson\'s open leads, offers sent and bookings.',
        f'{B("Each car")} shows its views, requests, bookings, days rented and rental revenue.',
    ])
    g.tip('A car with views but no requests needs better photos or a better price: tell an Admin. A car with no views needs to be posted on Marketing.', label='Good to know')
    g.task('Your other pages')
    g.steps([
        f'{B("Marketing")}: ads, SEO, the marketing emails, social posts and the content calendar.',
        f'{P("Owners", "Owner pipeline")}: the owners on their way to listing a car.',
        f'{P("Me", "Townhall")}: the weekly town hall.',
    ])
    g.tip('Growth does no booking, payment or pricing work. Commissions and pay stay with Finance and the Admins. Owner recruitment messages go only with consent in the log.', label='Good to know')

    g.chapter('Your extension, calls and texts',
              'Callers reach you by your extension. The call screen, the automatic first text and the rules for what you may send are the same for every staff function.',
              blurb='Your extension and voicemail, the call screen, the automatic first text and what you may send.')
    g.task('Your extension')
    g.steps([
        f'Every active staff member gets an extension (10, 11, 12 and up) when they start. No Admin step. You get the alert "Your extension is ..." and your {B("Profile")} shows it.',
        'A caller phones the CarmaCars number, chooses the staff extension option in the phone menu and types your extension. The portal and the app ring, also when the app is closed.',
        'Not answered there: the phone on your account rings, if it is a Canada or US number. It shows our number. Press 1 to take the call.',
        'No answer, or you decline: the caller hears one standard greeting with your name and position, then leaves a voicemail of up to 2 minutes. The call is not passed to anyone else.',
        f'You get the alert "Missed call on your extension". Open your {B("Profile")} and press {B("Play")} on the voicemail.',
    ])
    g.tip('You cannot change the greeting. When a person leaves, their extension is free for the next hire.')
    g.task('Place and answer calls')
    g.steps([
        f'Press {B("Call")} on a lead, a renter or a booking. A lead that is yours or that you hold a claim on gives its number even when the number on screen is hidden.',
        'The call screen shows a voicemail script with your extension, to read if the customer does not answer.',
        f'Press the button "Minimize the call" at the top of the call screen to shrink the call to a bar with the name, the timer, {B("Mute")} and {B("End")}. Tap the bar to open it again. On a phone a call you place starts as the bar.',
        f'Press {B("Hold")}: the customer hears a soft tune. {B("Resume")} brings back your microphone.',
        'Many tabs are fine. One tab per browser holds the phone, and you can answer, decline, end, mute and hold from any tab of that browser.',
    ])
    g.tip('If calls will not connect, tell an Admin. Two calls in a row that fail to connect raise a To do for the Admins.')
    g.task('The first text and missed call', 'Every new lead and every booking request a renter sends gets a text and a missed call from the business number at once. A lead from a contact form or the owner program also gets a welcome email. Do not send the same first message again. Leads from insurers get nothing.')
    g.para(f'The first text links "Save us as a contact" (carmacars.ca/carmacars.vcf): a phone that saves it shows the CarmaCars name and logo on every later call and text.')
    g.task('What you may send')
    g.bullets([
        'Texts go to Canada and US numbers only. An automated text to another number is dropped.',
        'A number that texted exactly STOP gets no texts until it texts exactly START. A longer message that only contains the word changes nothing.',
        'A reminder text of one kind goes out once for a booking.',
        'Never send a phone number or an email address to a customer in a chat, a text or an email. The site refuses it with "Not sent: the message has a phone number ..." and an AI reply has the contact removed. Our own numbers and any address at carmacars.ca are allowed.',
    ])

    g.chapter('Sounds, many tabs and the visitor pulse',
              'The portal makes a short sound for what needs you, keeps many open tabs light, and shows how many people visit the site.',
              blurb='The four sounds and how to mute them, working with many tabs, and the visitor pulse.')
    g.task('Sounds')
    g.steps([
        'An open tab plays a short sound for a new customer chat message (two quick notes), a new lead (three notes up), a new notification (two notes down) and a new website visitor (one soft note).',
        'Sounds start after your first click or key press on the page. That is a browser rule.',
        f'The speaker button in the header turns every sound on or off. Under {P("Alerts", "Settings")} the card {B("Sounds in this browser")} turns each kind on or off, and {B("Hear it")} plays it. The choice is kept in this browser.',
        'Office staff hear leads and chats that are not assigned to someone else. Field staff hear their own notifications only. You never hear your own lead, your own reply or something you did yourself.',
    ])
    g.task('Many tabs open')
    g.para('Keep as many tabs as you need. A tab you are not looking at does no work and shows the latest when you come back to it. After about a minute hidden, its live connection closes and opens again when you show it.')
    g.task('The visitor pulse', 'Your home page shows how many people are on the site now, today, yesterday, this week, last week, in 14 days and in 8 weeks, and the cities they are in. It never shows a name, a page or a car. Customer service and Sales also keep the full Visitors page.')
    g.tip('The numbers count one browser once and leave out bots and staff, so they are lower than other site counters.')

    g.chapter('Find a car: our cars and partners\' cars',
              'Sales and customer service can see every car they can offer in one list, and filter it by who owns it.',
              blurb='Find a car, the Whose car filter, and offers on partner cars.')
    g.task('Find a car')
    g.steps([
        f'Open {B("Find a car")} and type nothing. The list shows the cars, available for the dates when you choose dates.',
        f'Filter by {B("All cars")}, {B("Our own")}, {B("01 Motors")} or {B("Other partners")}.',
        f'Press {B("Send an offer")} on a car. The offer screen has a {B("Whose car")} filter too.',
    ])
    g.task('Partner cars')
    g.bullets([
        'A partner car may have no year yet. You can still send the offer: the offer, the renter\'s request page and the agreement name the car without the year until staff confirm it.',
        f'While 01 Motors has no partner ID on file, a request or offer for its car shows {B("Check with 01 Motors first")}, with four steps. Follow them to see if the car is available. The steps stop when the ID is saved.',
        'Sauga City Rentals is a partner too. A car with no price on its site shows "price on request": set the price on the offer.',
    ])
    g.tip('Partner cars are not ours: never promise one before the partner confirms it is available.')

    g.chapter('Finance: tickets, 407 and reimbursements',
              'One place to find every ticket and 407 charge, and to say what a reimbursement is for.',
              blurb='Ticket places, the 407 account, unmatched notices and reimbursement tags.')
    g.task('Find tickets owed')
    g.steps([
        f'Open {B("Deposit reviews")}. Each review and the sweep show {B("Next check")} (the next Monday, Wednesday or Friday sweep).',
        f'Press the button of a place (a city or the 407) to open its pay or lookup page. {B("Open the 407 ETR account")} opens the sign-in where statements download.',
        f'Our company RIN is on the page. Press {B("Copy RIN")} to paste it.',
        f'Press {B("Upload a statement or screenshot")}. To read a notice from another tab, press {B("Take a screenshot")} and paste it with Ctrl+V or Cmd+V.',
    ])
    g.warn('A toll or ticket that matches no booking, staff move or owner use raises an urgent Admin To do at once. Match the notice and it closes.')
    g.para(f'On a toll, {B("Charge the renter")} takes the charge from the deposit first when the deposit is settled.')
    g.task('Reimbursements')
    g.para('When you approve a reimbursement, say what it is for: billed to a renter\'s rental (type the booking number; Finance then gets a To do to add the charge and take it from the deposit), not on rental with the employee who was driving, or our own expense. It never goes on an owner statement. The car comes from your pick, the booking or the plate.')
    g.task('Record a payment')
    g.para(f'On the Finance page, "Record a payment received" is one short form for cash, e-Transfer, cheque or a card payment typed by hand on a booking: what it is for, how, the amount, your initials and a note.')
    g.task('Invoices and subscriptions')
    g.bullets([
        f'{P("Finance", "Invoices")} opens a booking\'s invoices by booking number, and the latest owner and insurer invoices.',
        f'{P("Expenses", "Subscriptions")} lists each subscription with its amount, HST, monthly or yearly, next renewal and category. Flag one to cancel and an Admin gets a To do "Cancel ... before (date)". Each renewal that comes is noted as a company expense.',
    ])

    g.chapter('Insurance replacements: edits and fax',
              'Staff who work insurer rentals can fix what the adjuster needs without starting again.',
              blurb='View PDF (latest), typed agreement boxes, rate or total, the claim status, undo a write-off and fax.')
    g.bullets([
        f'{B("View PDF (latest)")} prints the invoice with the latest saved changes, sent or not. A sent version\'s PDF still shows what was sent.',
        'An insurer rental whose return date has passed is added as on rent. Extend accepts a return date already past.',
        'A car typed in needs its year, make and model. The plate is optional.',
        'Add takes the rate a day or the total. Each fills the other. A car typed in keeps the total to the cent.',
        f'{B("Type into the Blind Spot agreement")} lets you type the charge boxes (winter tires, underage, CDW, VLF, LDW, T&LDW, PAP/PEC: the amount and the rate a day). The form keeps the original and an {B("Edit log")} of every change. A rate a day typed into a charge box also changes the booking (and the insurer invoice\'s next version); an amount that does not divide by the days stays on the form only.',
        f'Set a claim status (Call back needed, Email sent, Still negotiating with insurer, Cheque mailed or Paid) with its date and an optional note.',
        f'{B("Undo the write-off")} on a written-off invoice sends it or part pays it again, with the reason in the history.',
        f'{B("Send by fax")} on a sent version opens a helper: a link to the free fax site, copy buttons for the insurer\'s fax number, the sender (Blind Spot Car Rental) and the cover text, and the PDF to attach. Press {B("Mark faxed")} when done.',
    ])
    g.warn('Nothing sent to an insurer ever names CarmaCars.')
    g.task('Team and people')
    g.para(f'{P("People", "Team")}: use {B("Find a person")}. Inactive staff and old hires are hidden until you tick {B("Show previous hires and inactive")}. Each person\'s buttons sit under {B("Actions")}. A person waiting at the WhatsApp step shows {B("Tag them in the team WhatsApp group")}.')


def admin(g):
    g.chapter('Card payments with Airwallex',
              'Card payments, Apple Pay, Google Pay, deposit holds and refunds run through Airwallex. Stripe\'s account is closed and Helcim is off. Past Stripe payments stay readable. Where a screen or an older chapter still says Stripe, the card payments there now go to Airwallex.',
              blurb='What Airwallex does, recording a payment, disputes and the owner steps.')
    g.task('What it does')
    g.bullets([
        'One payment per booking, with the card saved for later charges. The renter pays on the secure card form on our pages.',
        'A deposit hold lasts up to 30 days on Visa and Mastercard (car rental), otherwise 7 days, then it is charged as before.',
        'Every card payment is sent with the company name 18122211 CANADA INC.',
        'Cards are on only while the Airwallex keys are set. Otherwise the renter pays by e-Transfer.',
    ])
    g.task('Record a payment taken outside the site')
    g.steps([
        f'Open the booking\'s {B("Money")} tab and press {B("Record card payment")} or {B("Link a payment taken outside the platform")}.',
        'Type the payment id: int_ from the Airwallex dashboard, or pi_ or ch_ for a past Stripe payment.',
        'A deposit hold needs its payment id so it can be captured or released from Settle the deposit.',
    ])
    g.task('Disputes and payments no booking knows')
    g.para('A refund or a dispute raises a To do. A payment no booking knows raises "An Airwallex payment is not on any booking". Every 6 hours a sweep pairs or flags each charge. Submit dispute evidence in the Airwallex dashboard, then mark the pack submitted on the booking.')
    g.task('The owner steps (once)')
    g.bullets([
        'Create the API key and set the three GitHub secrets (client id, API key, webhook secret).',
        'Add the webhook https://carmacars.ca/api/webhooks/airwallex in the Airwallex dashboard.',
        'Add carmacars.ca for Apple Pay and press Verify.',
        'The runbook is docs/ops/airwallex-setup.md. Nobody types a key into chat.',
    ])
    g.tip('Unknown: whether a payout amount already has the fees taken out. Compare the first payout with the bank deposit.')

    g.chapter('Documents to sign: text, PDF and two signers',
              'Company documents can be a text or any PDF, with places to sign found for you, and two partners can sign from one shared login.',
              blurb='Upload a PDF to sign, the signing boxes, the shared login and the certificate.')
    g.task('A PDF to sign')
    g.steps([
        f'Open {P("Settings", "Documents")} (or {B("Documents to sign")} on Owners). {B("A PDF to sign")} is the first choice for a new document.',
        'Upload the PDF. The title fills from the file name. The page finds every Signature, Initials, Printed name and Date label and puts a box there.',
        'Move, resize, add, remove or reassign a box. Every Admin is a signer until you untick them. Sending waits until every signer has a signature box.',
        'Each signer reads the PDF exactly as uploaded and signs with the usual signing steps. The signed copy is the original pages with the boxes filled, plus a certificate page with time, method, IP address, device and a SHA-256 per signer.',
    ])
    g.tip('A scanned PDF has no text to find: add the boxes by hand. A PDF holds up to 60 boxes. Printed names use Latin-1 letters.')
    g.task('Two partners, one login')
    g.steps([
        f'On the upload form press {B("Another person signs from this login")}. Give each slot its own name.',
        'When a named slot signs, the page first asks for a personal email. It must not be the login\'s own address or the email the other signer used.',
        'A six-digit code is sent to that email (five codes an hour, five tries a code, valid for 10 minutes). The signature is refused without the code.',
        'The name and the personal email print on the signature page and the certificate.',
    ])

    g.chapter('Overrides and deposit waivers',
              'Some blocks can be passed by an Admin with a reason. Each one is logged and alerts the other Admins.',
              blurb='Override and record with a missing Schedule A, waiving a deposit, and a paid Protection Plan.')
    g.task('The owner\'s Schedule A block')
    g.para(f'A pickup or a past trip on a car whose owner has not signed Schedule A is refused. {B("Override and record")} lists it as "owner_sign" with the gate\'s own words, and passes it with your reason. The car moves for that trip only. It is still not published or delivered until the owner signs. The connector\'s override_handover does the same, previewed then confirmed. A car with no plate also passes an Admin override.')
    g.task('A paid Protection Plan')
    g.para('A Protection Plan that is bought and paid on a confirmed booking is confirmed by itself. Staff no longer press the confirmation.')
    g.task('Waive a deposit')
    g.steps([
        'An Admin can waive all or part of a deposit at any time, with a note, from the booking\'s Money tab.',
        f'Any staff member can ask for a waiver there. The Admins get a To do and an alert. Approve it, or decline with a reason. The asker is told the decision. Nothing is sent to the renter.',
        'Where staff accepted an e-Transfer deposit below the 2x rule, waive the difference. Never tell the renter they owe it.',
    ])
    g.task('Keeping the whole deposit')
    g.para('Keeping the whole deposit needs a reason from the list: damage, cleaning, smoking, missing item, mileage overage, fuel, tolls or tickets, or Other with words of 3 characters or more.')
    g.task('Revive an expired booking')
    g.para('A renter who paid after the booking expired keeps the same booking: use Revive on it, then record the payment.')

    g.chapter('Gemini studio, social pictures and filmed reels',
              'Car views are made in the Gemini app on our subscription, not by a paid API. Social posts use pictures made for social media and real footage.',
              blurb='The Gemini studio page, the 30 photo limit, social pictures and reels.')
    g.task('Gemini studio')
    g.steps([
        f'Open {P("Listings", "Gemini studio")}. It lists the views waiting for an image, the cars most wanted first, each with the words to use.',
        f'Claude in Chrome presses {B("Copy all images in one picture")} and {B("Copy the words")} on a view, pastes both into the Gemini app and pastes the image back here. The site puts the car on the dealership room and publishes it in the standard order.',
        'Nothing is paid per image. Cost guards govern only paid renders.',
    ])
    g.task('Photos on a car')
    g.bullets([
        'A car takes up to 30 photos. The 31st is refused with a clear message from every way in (drop zone, a shot, a Drive import).',
        'Approve and publish holds a car until 10 of its own photos are approved with a cover. Then it publishes by itself.',
        f'The Drive import card {B("Photos on no car")} lists owner folders no car matches and every photo skipped or refused.',
    ])
    g.task('Social posts')
    g.bullets([
        f'Make a feed picture (1080 by 1350) or a story picture (1080 by 1920) under {B("Social pictures")} on the listing page. A photo post, story or carousel uses only these.',
        f'A reel uses only filmed footage uploaded under {B("Short video")}. A photo slideshow stays a download and is never queued as a reel.',
        'Sample cards and website cards can never be queued. Auto-posting stays paused until staff approve each post.',
    ])

    g.chapter('Phone setup: extensions and voicemails',
              'Staff reach each other by extension through one Quo option. Twilio asks the caller for the extension and rings that person\'s portal and app, then their own phone.',
              blurb='The one Quo menu option, the Program setting, voicemails and phone lines.')
    g.task('Set it up (once, in order)')
    g.steps([
        'In the Quo web app, open the main number\'s call flow. Add one phone menu option (9 or a free digit): "Staff extension", forward to an external number, the Twilio business number. Say in the greeting: "If you know your party\'s extension, press 9 at any time."',
        f'In {P("Settings", "Program")} set "Staff extensions: the Quo menu option" to the same digit and press {B("Save")}. Every staff member gets an alert with their extension.',
        'Test: call the main line, press the digit, type a staff extension. Let it ring out and check the voicemail on their profile.',
    ])
    g.task('Voicemails and phone lines')
    g.para(f'{P("Settings", "Staff and roles")}, card {B("Voicemails and phone lines")}: the last 50 voicemails left on extensions (play them in the page) and the lines of people who left, each with {B("Release")}. The per-person {B("Get a number")} buttons are not needed. While the number of someone who left is still paid for, a staff member\'s line shows {B("Use the free number")}: it gives them that number, and no new one is bought.')
    g.para('The site check "Staff extensions" alerts you when a caller reached a voicemail and no phone of that person rang. Give that person a Canada or US phone number on their account, or have them sign in to the app and allow calls. It closes by itself once they have a number, or with the next call that rings.')
    g.task('The Quo webhook alert')
    g.para('Every 5 minutes the site asks Quo whether our webhook exists, is on and delivers. A problem opens the site check "Quo calls and texts webhook" as a To do and an alert. A Quo delivery more than 30 minutes late is recorded only: no AI reply.')

    g.chapter('Shifts planned by hand',
              'No field shift is made by itself. The Admin or Fleet plans next week on Sunday and publishes it.',
              blurb='Plan next week\'s shifts, publish, and what field staff see.')
    g.steps([
        f'Open {P("Field jobs", "Plan next week\'s shifts")} (Fleet: Plan next week\'s shifts in the staff portal). It lists next week\'s pickups and returns that need field staff, and days with no shift.',
        'Add shifts and put people on them. Nothing shows to staff yet: no shift, calendar entry, job or notice.',
        f'Press {B("Publish")}. Each person gets one notice listing their shifts. A second Publish tells only people with a new shift.',
        'A person who cannot be placed (a check, a duplicate or a missing shift) is skipped and listed under Publish with the reason.',
    ])
    g.para('Jobs still reach the person on a held shift. The Sunday Admin call deck has the slide "Plan next week\'s shifts", done once next week is published. With no shift planned, a week reads "Nothing planned for this week".')

    g.chapter('Visitors, funnel and growth tools',
              'Numbers for where visitors go and what to do about it.',
              blurb='The funnel, active users, the Growth page, promos, recruitment and the required settings checklist.')
    g.bullets([
        f'{P("Visitors", "Funnel")}: weekly visits (visit, car looked at, price shown, form started, request sent) and requests (request, offer sent, offer approved, booked) with the biggest drop of the last 4 finished weeks. Older weeks show n/a, never a false zero.',
        'A strip on Visitors shows 30-day unique visitors and signed-in active users by renter, owner and staff.',
        'The live map draws real streets (OpenStreetMap). A pin is a city, never a street. The visitor pulse on the Owner, Investor and Staff homes shows totals only.',
        f'{B("Growth")} (the Growth function and {P("Marketing", "Growth")}): open leads, the salespeople, each car\'s views, requests, bookings and revenue over 30 days, the next town hall and Admin call.',
        f'Promo calendar: a promo for each holiday, GTA event and sale. The discount, reward and end date start empty and a promo waits until you fill them. One To do names the promos coming up that miss them, and the events within four months whose dates nobody has entered.',
        f'{P("Expenses", "Subscriptions")} lists each subscription. Flag one to cancel: the To do falls due on the renewal date. You still cancel at the provider.',
        'The Settings setup checklist lists every required setting still empty, with a link.',
        'A new discount game, the gas pump: stop the meter on exactly $100.00. The Admin setting Discount games turns it off with weight 0.',
        'Partner commissions on insurer rentals: a partner of kind "Insurer rentals" names the insurer. Press "Attribute past rentals" to tie older rentals after a confirm. The sourcer is paid when the rental is finished and paid in full and an Admin approves.',
        f'{P("Logs", "Blocked contacts")} lists every phone number or email the site refused to send to a customer.',
        'Settings > Usage no longer shows retired providers (Workers AI, Claude, Cloudflare CPU and email, Supabase egress). All site AI runs on the server\'s own model. Airwallex replaces the old card screens.',
    ])
    g.task('Holiday greetings', f'{P("Marketing", "Promo calendar", "Holiday greetings")}.')
    g.steps([
        f'{B("Promos")} lists the promos of the year. {B("Holiday greetings")} lists every holiday, the next first, with its greeting and how many it reached last time.',
        f'On the day, during the marketing hours, everyone in the marketing audience gets one email. It leaves out anyone who unsubscribed, a renter with a car out or money owed, insurer renters and bookings marked do not email.',
        f'On the ten main holidays each current owner and active staff member also gets the points, under their own login, and a greeting without a code: an owner in their own WhatsApp group (by email without one, or when WhatsApp is not linked by 3 pm), staff by email. No address gets two marketing emails within two days.',
        f'Press {B("Change the gift")} for the discount, the most it can take off, the days the code works and the points. If a promo of that holiday is running, its code is the gift and no second code is made.',
        f'Press {B("Edit")} to change the words, switch one holiday off, or move a day set by the moon (Ramadan, Eid) by up to 7 days.',
        f'Press {B("Email me a test")} to get that greeting at your own address. A test makes no code and gives no points.',
    ])
    g.task('Calendar sync')
    g.para(f'{P("Hiring")}: press {B("Connect Google Calendar")} once. Then every town hall, Admin call, interview and shift also appears on the CarmaCars admin Google Calendar within minutes, with no second invite.')


def field(g):
    g.chapter('Shifts, sounds and quicker handovers',
              'Shifts are planned by hand now, and a few things are quicker on a handover.',
              blurb='Published shifts, what you hear, and reusing photos.')
    g.bullets([
        'No shift is made by itself. Your Admin or Fleet plans next week and publishes it. You get one notice with your shifts. You cannot claim or book a shift yourself.',
        'You still see the jobs of the shift you hold. Today shows Also today and Before the next shift.',
        'You hear a sound for your own notifications only.',
        f'On a check-in or check-out, one button reuses the other side\'s photos when the car did not move between bookings. The photos are copied under this booking and it records as usual.',
        'The staff tab Check-ins and check-outs lists what is due in the next 3 days, not only today.',
    ])


def owner(g):
    g.chapter('Visitor numbers, referrals and statements',
              'What changed on your portal.',
              blurb='The visitor pulse, your invite link, statements on cutoff day and cancelled trips.')
    g.bullets([
        'Your home shows the visitor pulse: how many people are on the site now and over the last weeks, and the cities. It shows no names.',
        f'{P("Rewards", "Refer an owner")}: your invite link leads to the application and tracks that you referred them. The new owner becomes your referral right away.',
        'Statements are ready on the cutoff day (the 7th), from 22:00 Toronto time, built with the last returns. An Admin approves them that day.',
        'A cancelled or no-show trip is never shown as "not yet collected": only the rental charge kept is on the statement.',
        'An Admin can waive the management fee on one statement, with a note. The fee returns on the next statement. This does not change your terms.',
        'When you add a car, the next oil change due and the current odometer are required. They feed the maintenance dashboard.',
    ])
