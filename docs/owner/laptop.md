# Laptop list

One current list of the laptop work: what Abbas clicks, and what Claude does on his laptop. Claude takes each item to its last step first (page open, fields filled) so he only does the final click. Updated Nov 28, 18:36.

## Abbas clicks (each page is already open in the CarmaCars Chrome)
1. Cloudflare > Email Routing > Settings (carmacars.ca): under Subdomains type `in` and press Add. Do not press "Add missing records" (that would move carmacars.ca mail off Google).
2. Google Business Profile: the mailing-address verification (tab open).
3. Google Play Console: developer account signup and the US$25 fee (tab open).
4. Apple: sign in or recover the Apple account for the developer enrolment (tabs open).
5. Meta Business: sign in for WhatsApp Manager (tab open).
6. Staff phone lines: the Buy clicks for the new numbers.
7. Phone, not laptop: a screenshot of the iPhone "Add to Home Screen" sheet for the localhost bookmark.

## Claude does on the laptop
1. After item 1: point the in.carmacars.ca catch-all at the Worker carmacars-email-forwarder, then send a test to trips@in.carmacars.ca and check the site reads it.
2. Amazon SES SMTP for the sign-in emails (they still go through Resend): open the SES SMTP page and fill everything; Abbas pastes the secret.
3. Post the release update in the CarmaCars Team WhatsApp group once the deploy is live.
4. Close every tab opened for these items when done.

## Waiting for the laptop (added Dec 22)

1. **Turo trip emails (REQ-122).** The Turo account is turo@carmacars.ca and rent@ has never received a Turo email. Abbas signs in to turo@ in the CarmaCars Chrome: https://mail.google.com (if it is not a mailbox of its own, https://admin.google.com > Directory > Users or Groups shows what it is). Then Claude:
   - searches `from:turo.com in:anywhere` in turo@ to confirm the trip emails are there;
   - opens https://script.google.com as turo@, pastes `scripts/turo-gmail.gs` and sets `MAILBOX` to turo@carmacars.ca;
   - Abbas copies the token from the same script in rent@'s script.google.com (one token for both mailboxes), pastes it in `TOKEN`, runs `setup` and accepts Google's access screen (`setup` sends the last 30 days);
   - Claude checks a trip email arrives on the site.
2. **rent@ trash, filters and auto-responses (REQ-576).** With rent@ signed in, Claude:
   - opens https://mail.google.com/mail/u/0/#settings/filters, lists every filter and removes only the "Delete it" action from any that has it;
   - opens https://mail.google.com/mail/u/0/#trash and moves wanted mail back to the inbox. Gmail deletes trash after 30 days, so mail trashed before then is gone;
   - opens https://mail.google.com/mail/u/0/#settings/general and reads the vacation responder;
   - sends one test email to contact@ and checks the automatic reply arrives.
3. **Quo and Twilio bills (REQ-546).** Claude reads the seats and numbers on the Quo billing page (https://my.quo.com) and the numbers in https://console.twilio.com, then fills docs/finance/phone-cost-comparison.md.
