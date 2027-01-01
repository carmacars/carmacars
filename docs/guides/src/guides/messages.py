"""Messages (REQ-982, REQ-983) and the simpler menus (REQ-984, the co-owner doc 2 edits 30 and 36), Dec 11 2026.

One chapter for every staff guide (Admin, staff, field), built once here. Text only: no screenshots. Button and menu
names are copied from web/src/features/messenger/Messenger.tsx and the top bar (features/top-bar).
"""
from lib import B, P


def staff(g, admin=False, field=False):
    where = 'Messages, at the top of every page' if not field else 'Messages, in your menu and at the top of every page'
    g.chapter('Messages',
              'Every conversation that is yours in one place, like a phone\'s messages: renters, owners, leads, numbers we do not '
              'know yet, live chats, and chats with your team. The list is on the left; the chat is on the '
              'right. On a phone the list opens a chat full screen, with Back.',
              blurb='Read and answer every conversation, staff notes, hand over, quick replies, team and direct chats.')
    g.task('Find a conversation')
    g.steps([
        f'Open {B("Messages")} ({where}). The number on it is how many conversations have something you have not read.',
        'Type a name, a booking number, a car or a word in the search box at the top of the list.'
        + ('' if field else f' Whoever has waited for an answer in the last two weeks is on top, then the newest. The chips narrow the list: {B("Needs answer")} (the customer wrote last, with how long), {B("Unread")}, {B("Handed to me")}, {B("Renters")}, {B("Owners")}, {B("Leads")} and {B("Staff chats")}.'),
        f'Press {B("Pin")} to keep a conversation at the top, {B("Mute")} to stop its alerts.',
        ('You see the conversations about the bookings of your jobs.' if field else
         'An Admin sees every conversation. Customer service, Fleet and Finance see every customer; Sales see their leads and their bookings; field staff the bookings of their jobs.'),
    ])
    g.task('Answer')
    g.steps([
        'The reply goes back the way the person wrote: a text when they texted us, the portal and email when they wrote in the portal or by email, the chat for a live chat.'
        + ('' if field else ' Pick another way under Reply by when the person has more than one. On a booking marked "do not email", a portal reply stays in the renter\'s account: tick Email this reply anyway to email that one reply.'),
        f'Type and press {B("Send")}. {B("File")} sends a photo or a PDF, {B("Voice")} records a voice note (press {B("Stop")} to send it).'
        + ('' if field else f' {B("Quick")} fills in a ready reply with the renter\'s name and booking.'),
        'Your message shows your name and position. Ticks show Sent, Delivered and Read.',
    ])
    if not field:
        g.task('Staff notes and handing over')
        g.steps([
            'Tick Staff note (not sent) to write a note only staff see. It shows with a dashed yellow border and is never sent to the customer.',
            f'Press {B("Hand over")}, choose who takes it and add a note for them. They get an alert, and a reminder when the customer waits 15 minutes for a reply.',
            f'Press {B("Details")} to see the person beside the chat: their bookings with {B("Open")}, {B("Payment link")} and {B("Request documents")}, and {B("Send an offer")}.',
        ])
    g.task('Chats with your team')
    g.steps([
        'Your team chats (customer service, Sales, Fleet, Finance, field, everyone) are already in your list.',
        f'Press {B("New")} and pick a colleague to start a direct chat.' + (' An Admin can also make a named group.' if admin else ''),
    ])
    if not field:
        g.task('Search and Create at the top')
        g.steps([
            ('The search box at the top of the menu finds pages, bookings, cars, owners and renters.' if admin else
             'The search box at the top of the menu finds a booking by its number, the renter\'s name or the plate, and the renters, cars and leads your role opens.'),
            f'{B("Create")} on the top bar starts the common tasks: {B("Send an offer")}, {B("Add a rental")}, {B("Record a payment")} and {B("New message")}.',
        ])
