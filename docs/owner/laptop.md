# Laptop list

One current list of the laptop work: what Abbas clicks, and what Claude does on his laptop. Claude takes each item to its last step first (page open, fields filled) so he only does the final click. Updated Nov 28, 18:36.

## Abbas clicks (each page is already open in the CarmaCars Chrome)
1. Cloudflare > Email Routing > Settings (carmacars.ca): under Subdomains type `in` and press Add. Do not press "Add missing records" (that would move carmacars.ca mail off Google).
2. Stripe: the extra verification details (tab open).
3. Google Business Profile: the mailing-address verification (tab open).
4. Google Play Console: developer account signup and the US$25 fee (tab open).
5. Apple: sign in or recover the Apple account for the developer enrolment (tabs open).
6. Meta Business: sign in for WhatsApp Manager (tab open).
7. Staff phone lines: the Buy clicks for the new numbers.
8. Phone, not laptop: a screenshot of the iPhone "Add to Home Screen" sheet for the localhost bookmark.

## Claude does on the laptop
1. After item 1: point the in.carmacars.ca catch-all at the Worker carmacars-email-forwarder, then send a test to trips@in.carmacars.ca and check the site reads it.
2. Amazon SES SMTP for the sign-in emails (they still go through Resend): open the SES SMTP page and fill everything; Abbas pastes the secret.
3. Post the release update in the CarmaCars Team WhatsApp group once the deploy is live.
4. Close every tab opened for these items when done.

## Almash builds
Owner, Nov 28 19:33: no Vercel, no Supabase cloud; every Almash business moves to the same setup as CarmaCars (OVH server, Cloudflare, Amazon SES, Resend, Quo); OpenClaw removed. The go-live list per business is being written in almashdev/almash, branch almash-rebuild, docs/handoff/OWNER_STEPS.md. Its clicks are added here, taken to the last step, once the move is built.
