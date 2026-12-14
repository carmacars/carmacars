"""Chapters for the Sales rules and lead handling (outage group 1, REQ-865 to REQ-882). Text only: no screenshots.

Button and menu names are copied from the code (web/src); web/src/features/guides/upkeep.test.ts fails when one is not on a
screen. The same calls build the PDFs (lib.Guide) and the Markdown the portals store (export.MdGuide).
"""
from lib import B, P


def _selling(g):
    g.chapter('Selling rules: call first, claim, and who handles it',
              'The order of work on a request or a lead, and how the portal shows who is handling it.',
              blurb='Call first, claim the request, send the offer, and see who has it.')
    g.task('Call before you text, email or send an offer')
    g.steps([
        'A new lead or request needs a call attempt before anything else. Until you have called (or the customer texted us first), Text and Email on the lead stay greyed out and say why.',
        f'On a request, press {B("Claim")} first. One person answers a request; the page shows who has it. Press {B("Release")} to hand it back.',
        f'The offer needs your claim and a call: the call must have connected, or you tried twice. Then press {B("Send offer")}. {B("Verify licence")} sits beside it: the licence never blocks the offer, but it must be verified before the car goes out.',
    ])
    g.task('Who is handling it')
    g.steps([
        'Every request, lead, booking and offer shows "Handled by" with the person. A lead someone already worked stays visible to you, with their name on it.',
        'The same customer on two leads is one person: you see them once, and alerts go to whoever already worked them. A new lead is "sent to all salespeople" only when nobody has it yet, and the alert says "Sent to All Sales", never a list of names.',
    ])
    g.task('A car that is not in our fleet')
    g.para(f'When the car for an offer is not in the list, press {B("The car is not in our fleet: add it")} under the car list. Type the year, make, model and plate, who owns it, and the daily price, then press {B("Add the car")}. It is picked for the offer at once. The car is NOT on our insurance: the offer form says so, and an Admin gets a To do to confirm the insurance before any pickup. Never hand the car over until that To do is done.')
    g.task('Open the renter profile')
    g.para(f'On a request, an offer, a booking or a lead, press {B("Renter profile")} (on the offer form, {B("Renter profile: all past activity")}). It opens the person with their bookings, calls, texts, chats, emails and payments, so you see everything before you answer. Sales opens it for the people on their own requests and leads.')
    g.task('Add a salesperson under you')
    g.para(f'Anyone on staff can add a salesperson. Open {P("Me", "My numbers", "My team")} (field work only: {P("Me", "Add a salesperson")}, or {B("My team")} for a manager), type the name and email and press the add button. They join your team and start the academy.')


def _team(g):
    g.chapter('Team contacts, calls and commission requests',
              'A manager sees how to reach each person on the team, books a call with them, and asks an Admin for a commission change.',
              blurb='Contacts, Book a call and Team commission.')
    g.steps([
        f'Open {P("Me", "My team")}. Each person shows an email and a phone number, and {B("Book a call")} opens the meeting form with them ticked.',
        f'Open {B("Ask for a commission change")}. Press {B("Ask for a rate")} or {B("Ask for a one-off")}, fill in the amount, the date and why, and press {B("Send to an Admin")}.',
        'The request shows as waiting. The rate changes only when an Admin approves it. You cannot ask for your own rate or for someone else\'s team, and there is a largest rate an Admin sets.',
    ])
    g.task('Your calendars')
    g.para('Your shifts, your calls (townhall and meetings) and your tasks are three separate calendars. On your profile, choose Connect Google Calendar once for each, so tasks and calls never sit on the car calendar.')
    g.task('Your free rental day')
    g.para('A free rental day is earned: after 30 days on the team, 5 sales and 20 handovers. Only one is open at a time. Three town halls missed in a row lock the portal until you talk to an Admin.')


def va(g):
    _selling(g)
    _team(g)


def admin(g):
    _selling(g)
    g.chapter('Commission requests',
              'Managers ask for a rate or a one-off amount for their team. You approve, change or reject.',
              blurb='Decide what managers ask for.')
    g.steps([
        f'Open {P("Money", "Company", "Commission requests")}. Each request shows the member, what was asked, what it was, the date and why.',
        f'Press {B("Approve")} (change the rate in the box if you want another), or {B("Reject")} and say why. A rate takes effect at once and is logged. A one-off amount becomes a To do for you to pay; approving pays nothing.',
        'The most a manager may ask for is the setting "commission_request_max_bps" (25% by default).',
    ])
    g.task('Offers stay open 48 hours')
    g.para('An offer is open 48 hours from sent, and an accepted offer waits 48 hours for the payment. If the pickup time passes while the offer is open it is not closed: you get a To do to move the dates. Both times are settings (Program settings).')
