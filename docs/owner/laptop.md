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

## Almash go-live (almashdev/almash docs/server/GO-LIVE.md)
The rebuilt apps are now main in every Almash repo; the platform workflows are on main. Your Chrome is signed in to GitHub as carmacars, which cannot see almashdev: sign in to the almashdev GitHub account (or open the Chrome profile that has it) and tell Claude, then Claude opens each page below at its last step.
Abbas clicks:
1. GitHub almashdev/almash > Settings > Actions > General > Access: "Accessible from repositories in the almashdev organization", Save.
2. GitHub fine-grained token (page prefilled: owner almashdev, the 8 repos, Environments + Secrets + Variables read and write, 30 days): Generate, then paste it into the open secret page as ALMASH_ADMIN_TOKEN.
3. OVH panel > the Almash server > SSH keys: paste the key Claude copies from the server-key run (name almash-install), then Reinstall: Ubuntu 24.04, RAID1 default, key almash-install. This wipes the server: say if anything is on it. Send Claude nothing: Claude reads the IP from the panel.
4. Almash Cloudflare: create the API token (template prefilled: DNS Edit, Zone Settings Edit, SSL and Certificates Edit on the 8 zones) and the R2 token for the backup bucket Claude creates; paste each into its open secret page.
5. Password manager: save the 2 backup keys Claude generates (wal-g key, age key).
6. Resend: the API key for alerts@almash.ca into its secret page.
Claude then runs server-key, server-provision, every deploy, server-dns check and apply, server-health, and checks each domain.
Then Abbas deletes (pages opened by Claude): the Vercel projects, the Supabase cloud projects, OPENCLAW_API_KEY wherever set.
