# REQ-044 auto replies answered again, REQ-549 contact card link, REQ-660 social connections, REQ-177 Sona comparison

Auto replies stopped for two reasons, both fixed. The gate (public.server_auto_reply_gate) still asked the AI allowance of the day before every answer, although the answer is plain code since REQ-835; migration 6637 removes that check (the channel switch, the sender's answers of the day, a person already talking with them, opt-out and staff numbers stay). And faq.ts pickAnswer returned the word cover (0.5 to 1) as its confidence while Program settings asks for 90%, so nearly every pick went to staff; it now returns 1 when its own rules pass (top entry scores 3 or more, covers half the question, leads the next by 2).

REQ-549: the contact card (/carmacars.vcf, named CarmaCars.ca, red logo) was already built and linked from the first text; it is now also linked from /contact. The live audit failed because its check opened the download in a page view; the check is now a page check.

REQ-660: docs/runbooks/social-connections.md lists every connection and its one owner click. REQ-177: the cost comparison is in docs/owner/ai-provider.md. REQ-270 and REQ-284 are supplier and desk follow-ups, not code.

Tests: web/src/features/auto-reply/faq.test.ts, supabase/tests/99_req814_automated_senders.sql (gate block).

## For renters
- A simple question by text, email, Messenger, Instagram or WhatsApp gets an automatic answer from our FAQ again, and a person follows up when it cannot.
- The Contact page has a link to save CarmaCars.ca to your phone contacts, so our texts show the logo and name.

## For admins
- Admin > Settings > Program > AI auto-replies shows each automatic answer sent and each question handed to staff.

## Guides
No guide change: automatic answers and the contact card link need no new steps for staff; the Program settings card already existed.
