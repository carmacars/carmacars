"""Chapters for what release train 3 changed (REQ-795). Each function adds chapters to one guide, before its Quick reference.

Meetings (REQ-787), the academy's practice runs (REQ-786), the on/off switches (REQ-788). Text only: no screenshots.
Button and menu names are copied from the code (web/src); web/src/features/guides/upkeep.test.ts fails when one is not on a
screen. The same calls build the PDFs (lib.Guide) and the Markdown the portals store (export.MdGuide).
"""
from lib import B, P


def _meetings(g, admin):
    where = (f'Open {P("People", "Meetings and Academy", "Meetings")}.' if admin
             else f'Open {P("Me", "Meetings")}.')
    g.chapter('Meetings with the team and owner leads',
              'Book a video call or a phone call with colleagues or with an owner lead, on the platform. Everyone gets an email with a calendar invite, and the video call opens in the site with screen sharing.',
              blurb='Book, move and cancel meetings, set your meeting hours, join the call, and meet an owner lead.')
    g.task('Book a meeting')
    g.steps([
        where + f' {B("My meetings ahead")} lists what is booked.' if not admin else where + f' {B("My meetings ahead")} lists what is booked; {B("Everyone\'s")} shows every meeting.',
        f'In {B("Book a meeting")}, type a title. Under Call, choose {B("Video call in the site, with screen sharing")} or {B("Phone call")}, then the length.',
        f'Tick the people in {B("Who to meet")} (use {B("Find a person")} to narrow the list) and press {B("Show available times")}. Only times when everyone is inside their meeting hours and available are shown. Pick a day, then a time.',
        f'Add a note if you want and press {B("Book the meeting")}. Everyone in it gets an email with the calendar invite, and an alert in the portal.',
    ])
    if admin:
        g.tip('An Admin can book outside someone\'s hours: open "Admin: book outside their hours", tick the box and type the day and time. A clash with another meeting is still refused.')
    g.task('Move or cancel a meeting')
    g.steps([
        f'On the meeting, press {B("Move")}, pick another available time and press {B("Move it there")}. Everyone gets the updated invite: the old one is replaced, not doubled.',
        f'Press {B("Cancel")}, type why (everyone in it sees the reason) and press {B("Cancel the meeting")}. Everyone gets the cancellation for their calendar.',
    ])
    g.task('Your meeting hours')
    g.para(f'In {B("My meeting hours")}, tick the days you take meetings and set from and to (Toronto time), then press {B("Save my hours")}. Not set yet: people can book you Monday to Friday, 9 am to 5 pm. A day left unticked has no meetings.')
    g.task('Join the call')
    g.steps([
        f'Fifteen minutes before the time, the meeting shows {B("Join")} (before that it shows {B("Open")}). Press it.',
        'The call opens in the site: camera, microphone and screen sharing. A phone meeting between colleagues uses the same room with the camera off.',
        'Calls in the site can be off: the page then says so. Call each other on the browser phone instead.',
    ])
    g.task('Meet an owner lead')
    g.steps([
        f'Open the owner lead. In its Owner steps, the step {B("Book a meeting")} has two buttons.',
        f'{B("Book in Meetings")} opens the form with the lead filled in. Pick video or phone, an available time of yours, and press {B("Book the meeting")}. The owner gets a branded email with the invite and a page of their own to move, cancel or join.',
        f'{B("Email the booking page")} sends the owner a page where they pick an available time themselves. The step shows "Booking page emailed" until they do, then the time and the kind of call.',
        'A phone meeting with a lead is not made in the meeting page. At the time, open the lead and press Call: the browser phone calls the owner.',
    ])
    g.warn('The owner never sees your email address or your phone number. Do not type either in the note or the title.')
    g.tip('Meetings are Toronto time everywhere. A booking page, an invite and an alert all show the same time.', label='Good to know')


def _partners(g, admin):
    g.chapter('Partner sign-ups from the website',
              'Rental companies apply on the partner pages of the website. Each application is a task for Sales and a row in Admin; an Admin approves or declines it.',
              blurb='Read an application, reply, then approve or decline it.')
    if admin:
        g.task('Decide an application')
        g.steps([
            f'Open {P("Partners and investors", "Rental partners")}. The list {B("Sign-ups from the website")} is at the top, with how many are open.',
            'Read the row: company, where, cars, fleet system, what they want and their message. Reply to them (never send a staff email address or phone number).',
            f'Press {B("Mark contacted")} once you replied. You can add a note.',
            f'Press {B("Approve")} to make them a partner: they get the welcome email and appear under Rental partners, where you set up the rate sheet, feed or CRM link. Press {B("Decline")} for a polite no, or {B("Spam")} for junk.',
        ])
        g.tip('Approve, Decline and Spam close the Sales task by themselves. A decided application cannot be decided again.')
    else:
        g.task('A partner sign-up task')
        g.steps([
            'A rental company that applies on the website puts the task "New partner sign-up" in the Sales queue, due in 4 hours of opening time.',
            'Take it, read the application and reply to the company. Do not send an email address or phone number of staff.',
            'An Admin approves or declines it under Partners and investors, Rental partners. The task closes when they decide: tell the Admin in a note on the task that you replied.',
        ])


def _agents(g, admin):
    if admin:
        g.chapter('Role agents',
                  'Agents answer chat escalations and auto-reply hand-offs for the role their words name, and take jobs staff send them. They are off until you switch them on.',
                  blurb='Switch an agent on, give it instructions, and read what it did.')
        g.steps([
            f'Open {P("Settings", "Site health", "Agent desk")}. It has four tabs, {B("Desk")}, {B("Activity")}, {B("Review")} and {B("Knowledge")}. On Desk the cards are {B("Tell an agent")}, {B("The agents")}, {B("WhatsApp with the owners")} and {B("Agent desk")}.',
            f'The first time, press {B("Set up all agents")}. It makes an account and a key for every agent, then shows {B("Copy the keys")}: press it once and run the key script on the office PC. The keys are shown only once.',
            f'To talk to an agent, use {B("Talk to this agent")} on its card: type a message and press {B("Send")}. Its answer appears under your message.',
            f'Each agent has a name and shows On or Off. Change the {B("Name")} if you like: one word, and never the name of somebody on the team. Tick {B("Customers see this name")} and the agent signs with it. There are five: customer service, sales, fleet, finance and growth. Fleet also gives field jobs to the field person and schedules details. Sales follows up every car owner who stops before the last step, up to five times. An agent hands work to the next one by itself; work that waits an hour shows as a To do. Check its {B("Agent account (an Admin account with its own API key)")}, add {B("Extra instructions for this agent")} and set {B("Runs an hour at most")}.',
            f'Tick {B("Switched on")} and press {B("Save")}. The box stays disabled until the agent has passed its academy: the quiz of its role\'s path, up to 3 tries a section.',
            f'On the {B("Agent desk")} card open {B("What the agent did")}. Press {B("Cancel")}, {B("Try again")} or {B("Undo its changes")} as needed. A request that Needs a person waits for you.',
        ])
        g.task('When an agent needs you')
        g.para('An agent asks one short question, with what it advises and two or three answers. Tap one, or write your own. The agent then finishes the job and tells the customer. The first answer counts. '
               f'It opens over the whole screen, on the website and when you tap the alert on your phone. While you type or are on a call, it waits in one line at the bottom. Under {B("Ask me again")}, put it off for yourself: the others can still answer. '
               f'Tap {B("I\'ll handle it")} to take it yourself: it goes on your To dos. The field person gets only questions about a car, a handover or a job. Money out is still approved in its own To do.')
        g.para('When you have not opened it in the app after 5 to 10 minutes, the question comes to your WhatsApp from the CarmaCars number, with a number for each answer. Send the number back. For your own words, send the number given for that, a colon and the words. Never at night, unless it is urgent.')
        g.task('Activity')
        g.para(f'The {B("Activity")} tab lists everything the agents did, handed to a person or failed at, newest first. Filter by {B("Everything")}, {B("Did")}, {B("Handed to a person")} or {B("Failed")}, and by agent ({B("Every agent")}). {B("Details")} shows the values before and after.')
        g.steps([
            f'Press {B("Undo")}. It shows what will change.',
            f'Press {B("Undo it")}. The change is put back in your name.',
        ])
        g.para('Messages and money cannot be undone. Nor can a record that changed since.')
        g.task('Review')
        g.para(f'Each morning every conversation of the day before is read, also the ones a person answered. The {B("Review")} tab shows who wrote to customers each day: code, the website\'s AI, the agents, our staff, or an Admin key. Open {B("Why a person stepped in")} for the causes. Below it is what was wrong, with promises that are still open first. Open a name to read the conversation.')
        g.para(f'{B("Details")} shows the agent\'s words and the new rule it learned. If a line is right as it was, press {B("Not a mistake")}: the line goes and the rule is switched off.')
        g.task('Knowledge')
        g.para(f'The {B("Knowledge")} tab is what our team tells customers. Every agent and the website\'s AI answer from it. When a person tells a customer something new, it is on the list the next morning. Prices, favours, codes and names never are.')
        g.steps([
            f'When our team said something else than the list, it waits under {B("Which answer is right?")}. Press {B("Use the new answer")} or {B("Keep the old answer")}. You are asked once.',
            f'Open {B("Details")} on a line and press {B("Take it away")} when it is wrong. {B("Use it again")} brings it back.',
            f'Open {B("Add an answer")} to write one yourself. Untick {B("The website may say it too")} for something only the agents may know.',
        ])
        g.warn('Money, settings, staff and accepting an offer are in no agent\'s role. Each agent runs on its own Admin account and key, so keep the key private.')
    else:
        g.chapter('Ask an agent',
                  'An agent is a Claude account that works one function for you: it reads, prepares and answers, and hands anything it may not do back to a person.',
                  blurb='Send a job to an agent and read its answer.')
        g.steps([
            f'Open {P("To do", "Ask an agent")}.',
            f'Choose {B("Which agent")}. Type {B("What should it do")} and the details (booking number, name, what you already tried).',
            f'Press {B("Send to the agent")}. It shows under {B("Your requests")} as Waiting, Working, Done, Needs a person, Failed or Cancelled.',
            'When it answers you get the notice "An agent answered: ...".',
        ])
        g.warn('An agent never moves money, changes settings or staff, or accepts an offer. If it needs one of those it hands the job back to a person.')


QUICK = 'The CarmaCars button for Control Center on an iPhone (iOS 18 or newer), or the CarmaCars tile in Quick Settings on Android, opens what needs you now. Add it once from the edit screen there.'


def phone_extras(g, who):
    """Wallet passes, the Lock Screen, Fill by voice and customers' own trackers (REQ-1179, 1180, 1190, 1191)."""
    if who == 'renter':
        g.chapter('Wallet, Lock Screen and your own tracker',
                  'Keep your booking in Apple Wallet, see your trip clock on the Lock Screen, and follow a CarmaCars tracker you own.',
                  blurb='Passes for your iPhone, the trip clock, and your own trackers.')
        g.task('Apple Wallet on an iPhone')
        g.steps([
            f'Open your booking and press {B("Add to Apple Wallet")}. The pass shows the car, the times and the place, in your Rewards colour with your points. It changes by itself when the booking changes.',
            f'In the app, open {B("Account")}. Under {B("Apple Wallet")}, press "Add Incident card": what to do in an accident or a breakdown, on hand without a signal.',
        ])
        g.task('The trip clock on the Lock Screen')
        g.para('While a rental is on, the app shows the car and the time left to the return on the Lock Screen and at the top of the screen on newer iPhones. The clock starts a day before your pickup and stays if you are late. An offer or a payment that is due within a day counts down there too. After an accident or a breakdown it shows when your report is due. Tap it to open the page.')
        g.para(QUICK)
        g.task('Your own tracker')
        g.steps([
            f'A CarmaCars tracker in your own car works without renting. Open {B("My trackers")} in the account menu.',
            f'Under {B("Add a tracker")}, type the {B("Serial number")} and the {B("Last 6 digits of the IMEI")}, both printed on the box, and press {B("Add this tracker")}. A friend\'s referral code is optional.',
            'The page then shows the last signal, the battery, your trips and your alerts. We also email you an alert: over the speed level, unplugged, low battery or no signal.',
            'Each tracker earns 100 Rewards points for a month of service.',
        ])
    elif who == 'owner':
        g.chapter('Your car on your iPhone',
                  'Your earnings in Apple Wallet, and the Lock Screen while your car is out.',
                  blurb='The earnings pass and the Lock Screen.')
        g.steps([
            f'In the app, open {B("Earnings")} and press "Add my earnings to Apple Wallet". The pass changes by itself when your earnings change.',
            'While your car is on rent, the Lock Screen says your car is out. On its last day it counts down to the return. Tap it to open your cars.',
        ])
        g.para(QUICK)
    elif who == 'field':
        g.chapter('Your next job on the Lock Screen',
                  'The app counts down to your next job on the Lock Screen, and at the top of the screen on newer iPhones.',
                  blurb='The countdown to your next job and to the end of your shift.')
        g.steps([
            'From 6 hours before a job, the Lock Screen shows what it is, the car and the time left. Tap it to open the job.',
            'With no job soon, it shows the jobs left today and when your shift ends. After that it says "Clock out" until you do.',
        ])
        g.para(QUICK)
    else:
        g.chapter('Fill a form by voice, and passes for your phone',
                  'Say a quote, a rental, a ticket, an invoice or an expense and let the form fill itself. Your numbers can sit in Apple Wallet and on the Lock Screen.',
                  blurb='Fill by voice, Speak instead of typing, Wallet passes and the Lock Screen.')
        g.task('Fill by voice')
        g.steps([
            f'Press {B("Fill by voice")} at the top of an offer, a rental added by hand, a toll or ticket, an invoice or an expense.',
            'Talk normally. For an invoice: "Invoice Blue Water Towing, three days of storage at 80 dollars a day and a tow for 250 dollars, due January 5th". For a ticket: "Parking ticket from the City of Toronto, plate ABCD 123, December 3rd at 3 pm, 75 dollars".',
            f'Press {B("Stop and read it")}. A list shows what was found. Check it, then press {B("Fill the form")} or {B("Discard")}.',
            'Read the form before you save or send: nothing is saved by speaking.',
        ])
        g.tip('Long note boxes have their own button, "Speak instead of typing". The recording is thrown away once it is text, and a card number said out loud is removed.')
        g.task('Your iPhone')
        if who == 'admin':
            g.para(f'In the app, open {B("Account")}. Under {B("Apple Wallet")}: "Add Admin pulse" shows cars out and visitors now, "Add My commissions" shows your sales.')
        else:
            g.para(f'Sales: in the app, open {B("Account")}. Under {B("Apple Wallet")}, "Add My commissions" shows your days booked, your tier and what you earned this month.')
        if who == 'admin':
            g.para('A car late back, or a check-in or check-out within the hour, counts down on the Lock Screen and at the top of newer iPhones. Tap it to open the booking. A call you are on shows its timer there too.')
            g.para(QUICK)
        else:
            g.para('The Lock Screen counts down to what is next for you: a lead you claimed and have not contacted, your next check-in or check-out, then the end of your shift. A call you are on shows its timer. Tap it to open the page.')
        g.para(QUICK)
        if who == 'admin':
            g.task('People who only use our trackers')
            g.para(f'Open {P("Cars", "Fleet tracking", "Customers")}: each person, their trackers, points and alerts. {B("Free it")} gives a tracker added by mistake back to stock.')


def _photos(g, who):
    g.chapter('Upload many photos',
              'Pick the check-in and check-out photos from the camera roll in one go. They are sorted into sessions and each session is matched to its booking.',
              blurb='Catch up on handover photos in bulk and let them find their booking.')
    if who == 'field':
        where = f'On your {B("Today")} page press the link {B("Upload many photos from the camera roll")}. It opens {B("Add old photos")} on {B("A pile of photos")}.'
    else:
        where = f'Open the tab {B("Check-ins and check-outs")} and press {B("Upload many photos")}. It opens {B("Add old photos")} on {B("A pile of photos")}.'
    g.steps([
        where,
        f'Press {B("Choose all the photos")} and pick every photo. Photos taken close together, at the same place, are one session. Each session shows the booking it most likely belongs to, with its flags: due back, other open bookings on the car, insurance replacement, the deposit and whether a check-in is on file.',
        f'A session marked {B("Check")} is not certain (another booking is close in time, the time came from the file date, or it is far from the booking): pick the right one under {B("Not this one?")} or tick {B("I checked: this is the right booking")}.',
        f'Type the odometer and pick the fuel, or press {B("Read from photos")} to read them from the last photos (the dashboard). What you type wins.',
        f'Press the session\'s red button. When the check-in or check-out was never recorded it is recorded first, at the session\'s time. If a check stops it, say why and press {B("Override and record")} (staff: {B("Ask an Admin to override")}).',
    ])
    if who != 'field':
        g.para(f'You can also choose {B("Who did it")} for each session, and press {B("Add all")} to add every clear session at once: check the list and press {B("Confirm")}.')
    g.para(f'{B("Tagged to me")} lists the check-ins and check-outs tagged to you that still miss photos or readings.')
    if who == 'field':
        g.para(f'From {B("Camera")}, a photo taken with no booking chosen goes to the tab {B("Unsorted")}. Tap the photos there, choose the booking and press {B("Put on the booking")}. With no signal, photos wait on your phone and send themselves later.')
    g.tip('A session is matched by the camera time, so do not edit the photos first: an edited copy may lose its time.')
    g.para("Or send them by WhatsApp. Message the CarmaCars WhatsApp number from the phone number saved on your profile (a one-to-one chat, not a group). Send the photos with the booking number and in or out as the caption, for example CC-12345 in for a check-in or CC-12345 out for a check-out. The photos are added to that booking's check-in or check-out, as with Upload many photos, and the answer comes back in the same chat. To add photos to a car's gallery, send them with its fleet number as the caption, for example CC 4219. To report a bug, send a message that starts with bug and says what happened, with a screenshot if you have one. To send a receipt, send the photo with the word receipt. Messages from a number that is not on a staff profile are ignored.")


def _checkout(g):
    g.chapter('What you found in the car, and tires',
              'At a check-out, Fleet and Admin say what they found inside the car; the cleaning fee is drafted from it. Tire size and season are kept on each car.',
              blurb='The check-out findings box, the Tires card and the tire questions for a new owner car.')
    g.task('At a check-out')
    g.steps([
        f'On the one-screen check-out, answer {B("What did you find inside the car?")}: tick {B("Dirt or mess")}, {B("A smell")}, {B("Smoke")} or {B("Pet hair")}. Leave all unticked when the car is clean.',
        f'When you tick one, describe it in {B("Describe it (where, how strong)")}. Press {B("Speak instead of typing")} to say it instead; the same button is on the check-out note.',
        'Take the photos of it first. The finding is written on the check-out report and drafts the cleaning fee, which Fleet and Finance review; the fee is not charged without the photos.',
    ])
    g.task('Tires')
    g.steps([
        f'Open the car\'s page: the card {B("Tires")} has {B("Tire size")} (as printed on the tire side, for example 225/45R17) and {B("On the car now")} (Summer, Winter, All-season or All-weather).',
        f'Press {B("Save the tires")}.',
        f'{B("Add a car for an owner")} asks {B("Tire size")} and {B("Tires on the car now")} too ("Not sure yet" is allowed).',
    ])


def admin(g):
    _meetings(g, True)
    _partners(g, True)
    _photos(g, 'admin')
    _checkout(g)
    _agents(g, True)
    _payouts(g, True)
    _staff_cards(g, True)
    phone_extras(g, 'admin')

    g.chapter('Practice runs in the academy',
              'Before their portal opens, staff do the real jobs of their role on a copy of the real screens, with a sample customer and car. Nothing is saved or sent.',
              blurb='What staff practise, what holds a portal closed, and where you see each person\'s runs.')
    g.task('What staff do')
    g.bullets([
        'On the academy home, the card "Practice: learn by doing" lists the runs of their role: Send an offer, Answer a booking request, Add a rental, Follow up a lead, Pickup handover (Check in), Return handover (Check out), Log a field expense, Record an e-Transfer, Review a deposit, Approve field expenses and Car maintenance.',
        'Each run copies a real screen with the same labels and order. They choose "Show me each step" (it points at the next button) or "Try it on my own" (a hint only after a mistake).',
        'A run is done when they press the last button. Finishing in under 15 seconds is refused. They can do it again as often as they like.',
        'No offer, booking, payment, email, text or notice is made by a run. The only thing saved is one row: which run, how, the mistakes and the seconds.',
    ])
    g.task('What it holds closed')
    g.para('The rest of the portal opens once the person passes the basics of their path and finishes every run marked Required. The academy home says how many are left ("Training first"). Staff who had already passed the academy when practice began are not held. Admins and the role agents are never held: the Admin path has no runs.')
    g.task('Where you see it')
    g.steps([
        f'Open {P("People", "Academy")} and a person, or their candidate page in Hiring: the card {B("Academy gate")} lists their practice runs: done (how many times, mistakes last time, shown or on their own), "to do (required)" or "not done".',
        'You get an academy alert when a person finishes a run.',
        f'{B("Waive the academy")} on that card also opens the portal without the runs.',
    ])
    g.tip('A run that does not match a real screen any more is a bug: tell the owner. The guide names the same buttons as the run.', label='Good to know')

    g.chapter('On/off switches',
              'A setting that is only on or off is now a sliding switch, not a tick box.',
              blurb='What the switches are and which controls stayed tick boxes.')
    g.task('Switches')
    g.steps([
        'Click or tap the switch to flip it. With the keyboard, press Space on it. The knob slides and the colour changes.',
        'It does exactly what the tick box did: the same setting, saved the same way.',
        'A list where you choose several things (people for a meeting, days of the week, items to include) keeps its tick boxes.',
    ])


def _staff_cards(g, admin):
    g.chapter('Field staff expense cards',
              'A field person can have an expense card in Apple Pay. It stays frozen until they clock in on a job, then it works up to a spend limit, and it freezes again when they clock out.',
              blurb='Who has a card, when it is on, and what to do with the receipt.')
    if admin:
        g.task('Issue and manage cards')
        g.steps([
            f'Open {P("Field jobs")} and find {B("Field staff cards")}.',
            f'Turn cards on with {B("Turn cards on")} once Airwallex Issuing is enabled, and set the spend limit.',
            f'Staff ask for their own card from {P("Today")} (they type their own date of birth and address). To do it for someone, open {B("Issue a card")}, choose the person and fill the same details. Airwallex checks the person first; the card appears as Ready.',
            f'{B("Switch on")} turns a card on for a set time (for a purchase outside a job); {B("Freeze")} turns it off at once; {B("Close card")} ends it for good.',
            'Every purchase appears in Expenses as a vendor invoice to file, with a To do for Finance to get the receipt.',
        ])
        g.tip('The person adds the card to Apple Pay once, in the Airwallex app. After that you only switch it on and off here.')
    else:
        g.task('Your expense card')
        g.steps([
            f'No card yet? Press {B("Get an expense card")} on {P("Today")}, type your date of birth and home address, and press {B("Request card")}. They go to Airwallex once and we do not keep them. Add the card to Apple Pay in the Airwallex app when it is ready.',
            f'{P("Today")} shows whether your expense card is on. It switches on by itself when you clock in on a job and freezes when you finish.',
            'Pay with it in Apple Pay for the job only.',
            'Text or email the receipt for each purchase so Finance can file it.',
        ])


def _payouts(g, admin):
    g.chapter('Payouts through Airwallex',
              'Owners, staff, referral partners and investors are paid by Airwallex bank transfer. An Admin approves each payout in the Sunday Admin call; Airwallex then sends it to the payee\'s verified bank account.',
              blurb='The Payouts board, the Sunday call approval, and what to do when a payout fails or has no bank account.')
    g.task('The Payouts board')
    g.steps([
        (f'Open {P("Money", "Owner money", "Payouts")}.' if admin else f'Open {P("Money", "Owner money", "Payouts")}: you read it, an Admin approves.'),
        'The line under the title says whether Airwallex payouts are on and when the next Admin call is. The tiles count Waiting for the call, Approved, Airwallex sending, Failed and Paid.',
        'Each row shows the payee, what it is for (a statement opens), the amount, the bank (ending in the last 4 digits, or "none verified"), the due date, the status with the Airwallex status, who approved it in the call, and its reference.',
        'Filter by Status: Waiting for the call, Approved, Sending, Paid, Failed or Cancelled.',
    ])
    if admin:
        g.task('Approve in the Sunday call')
        g.steps([
            f'The run is built before each call from approved statements, pay runs and partner commissions. {B("Build the payout run now")} builds it at once.',
            f'While the Admin call is on (30 minutes before it starts until 4 hours after it ends), press {B("Approve")} on a payout, or approve it on the slide "Payouts to approve" in the Admin call. Outside the call, Approve is refused. Read the confirmation: it names the amount and the account.',
            f'Where both partners must approve, the first approval shows {B("Second approval")} for the other Admin.',
            'Airwallex sends the transfer within 5 minutes. The row shows Sending, then Paid by itself.',
        ])
        g.task('When something is wrong')
        g.bullets([
            f'No bank account verified: the confirmation says so, and the payee is asked for one by email. Pay it by hand and press {B("Record paid by hand")} with the transfer reference.',
            f'A partner\'s new bank account waits in the card "Partner bank accounts to verify": call the partner on the number on file, then press {B("Verify")} and say how you confirmed it. Only a verified account is paid.',
            f'A payout stuck while sending shows {B("Not sent at Airwallex")}: open the Airwallex dashboard, Transfers, search the request id in the confirmation, and press it only when no transfer exists.',
            f'{B("Cancel")} stops a payout that has not been sent. Give the reason.',
        ])
        g.bullets([f'{B("Turn Airwallex payouts off")} stops approved payouts going out until you turn them on again.'])
        g.warn('Never press Record paid by hand for a payout Airwallex is sending. The page hides it while a transfer is on its way.')
    else:
        g.para('Approving, cancelling and recording a payout stay with the Admins, in the Sunday Admin call. Tell an Admin when a payee says they were not paid.')
    g.tip('Referral partners add their bank account on their own page under "Where we pay you". We call them to confirm a new account before the first payment.', label='Good to know')


def owner(g):
    g.chapter('Payouts by Airwallex',
              'Your payouts are sent by bank transfer after an Admin approves them in the Sunday call.',
              blurb='How and when you are paid.')
    g.task('How you are paid')
    g.steps([
        f'Add your bank account under {P("Account", "Banking")}, "Where we pay you".',
        'Your statement is approved. Admins approve each payout in the Sunday call, and the transfer arrives by bank transfer shortly after.',
        'No bank account yet? You get an email asking for it. We never ask for bank details by email or text, so use the page only.',
    ])
    phone_extras(g, 'owner')


def va(g):
    _meetings(g, False)
    _partners(g, False)
    _photos(g, 'staff')
    _checkout(g)
    _agents(g, False)
    _payouts(g, False)
    phone_extras(g, 'va')
    _practice(g, 'Customer service, Sales, Fleet, Finance and Growth')


def field(g):
    _meetings(g, False)
    _staff_cards(g, False)
    _photos(g, 'field')
    phone_extras(g, 'field')
    _practice(g, 'Field work')


def _practice(g, who):
    g.chapter('Practice runs before your portal opens',
              'In the academy you also do the real jobs of your role on a copy of the real screens, with a sample customer and car. Nothing you do there is saved or sent.',
              blurb='What the practice runs are, how to do one, and how they open your portal.')
    g.task('Do a run')
    g.steps([
        f'Open {P("Me", "Academy")}. The card "Practice: learn by doing" lists the runs of your role, each marked Required, then Done or To do.',
        f'Press a run. Choose {B("Show me each step")} (it points at what to press next) or {B("Try it on my own")} (it gives a hint only after a mistake).',
        'Read the sample customer, then press the buttons and fill the boxes as you would on the real screen. A wrong choice says what it would have done. Nothing is made: no offer, booking, payment, email or text.',
        f'At the last step the page says Practice done with your mistakes. Press {B("Back to the academy")}, or {B("Do it again")}.',
    ])
    g.tip('Do the runs before the lessons, between them or after: whichever way you learn best. Finishing in under 15 seconds does not count.')
    g.task('What it opens')
    g.para('The rest of the portal opens once you pass the basics of your path and finish every run marked Required. The academy home says how many are left. An Admin sees each run you finish. If you had passed the academy before practice began, you are not held.')
    g.para(f'Runs by role: {who} each have their own. The offer, request, rental and lead runs are for customer service and Sales; pickup, return and expense for Field work; payment, deposit and approve for Finance; maintenance for Fleet.')
