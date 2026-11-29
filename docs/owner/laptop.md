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
The 4 simple sites (tokenrocket.ca, boook.ca, buybackprogram.ca, adrunners) have a database, Admin portal and SES email built (branch admin-db-email, merged after a security review). To go live, per site, Claude opens each page and fills it; Abbas clicks:
1. Supabase: create the project (Claude runs the migration and adds the Admin row).
2. Supabase Auth: Abbas sets his own Admin password.
3. Amazon SES: verify the domain (Claude adds the DNS records) and the IAM key with ses:SendEmail (Abbas copies the secret into Vercel).
4. Vercel: Claude sets the other env vars (including a new random LEAD_IP_SALT for the form limit); for boook.ca the old public admin password variables are removed.
cleanguys and almash: the Admin sign-in is being made unforgeable (branch admin-auth-fix); once merged, Abbas sets his Admin password in Supabase Auth.
