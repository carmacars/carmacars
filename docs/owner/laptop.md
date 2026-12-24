# Laptop list

One current list of the laptop work: what Abbas clicks, and what Claude does on his laptop. Claude takes each item to its last step first (page open, fields filled) so he only does the final click. Each item names the Chrome, the page, the button and what happens after. Checked Dec 24.

## Abbas clicks (all in the CarmaCars Chrome unless the item says otherwise)

1. **Text AI back on (interview scores, chat).** Page: https://dash.cloudflare.com/?to=/:account/workers/plans. Button: the one on the **Workers Paid** plan (US$5 a month), then confirm the card. After: AI answers start again by themselves; Claude checks with the vps-ops `ai-check` run.
2. **Texts back on (Quo credits).** Page: https://my.quo.com > Settings > Billing. Button: **Add credits**, then switch on **Auto-recharge**. After: a test text goes within 30 minutes and texts start again by themselves, sign-in codes included. Quo has refused texts for lack of credits since Dec 24, 15:13 UTC.
3. **Android app, first upload.** Page: https://play.google.com/console. The sign-up stopped at the **D-U-N-S number**: press **Confirm** there, pay the one-time US$25 and pass Google's ID check. Then **Create app** with the texts of docs/apps/store-listing.md; Claude hands over the `.aab` file to drop on Testing > Internal testing > Create new release. Google accepts only a first upload made by hand. After: Claude sends every later version by itself.
4. **WhatsApp auto replies.** Page: https://business.facebook.com/wa/manage/phone-numbers. Sign in; read the warning about coexistence in docs/runbooks/social-connections.md first (staff lose WhatsApp Web on the number without it). Then https://developers.facebook.com/apps > the app > WhatsApp > API Setup: copy the **Phone number ID** into Admin > Settings > Program > AI auto-replies. The token goes in GitHub as `WHATSAPP_TOKEN`: https://github.com/carmacars/carmacars/settings/secrets/actions/new, button **Add secret**. After: Claude runs deploy-vps and sends a test.
5. **Google Business Profile address check.** Page: https://business.google.com/locations. If the CarmaCars row shows **Get verified** or **Verification required**, press it and follow the one method Google offers. If it shows Verified, nothing is left. After: Claude checks that the listing shows Verified and takes this item off the list.
6. **Facebook and Instagram.** Page: https://carmacars.ca/admin/settings/meta-publishing. Button: **Enter the details** with the Page token (the steps are on that page), then **Switch on**. Then https://github.com/carmacars/carmacars/settings/secrets/actions/new, name `META_APP_SECRET`, button **Add secret**. After: Claude sets the webhook in the Meta app and sends a test message.
7. **Job board sign-ins.** Page: https://www.onlinejobs.ph (employer), then https://employers.indeed.com. Button: **Log in** on the first, **Sign in** on the second. After: Claude saves the reply text and sets the daily applicant check.
8. **Team and partner WhatsApp posts.** Page: https://github.com/carmacars/carmacars/actions/workflows/wa-relay.yml. Claude presses **Run workflow** (pair) and sends you a code. On the company phone: WhatsApp Business > **Linked devices** > **Link with phone number instead**, type the code. After: updates and partner requests post by themselves.
9. **Tests on our own server.** Page: https://github.com/carmacars/carmacars/settings/actions/runners/new. Choose Linux, copy the token and on the CI machine run `sudo infra/vps/scripts/install-ci-runner.sh <token>`. Then https://github.com/carmacars/carmacars/settings/variables/actions: **New repository variable** `CI_RUNNER` = `carma-ci`, and again for `OPS_RUNNER`. After: Claude runs one full check on it.
10. **Repository private** (only after item 9 has one green full run). Page: https://github.com/carmacars/carmacars/settings. Button: **Change visibility**, then **Make private**; the same for each almashdev repository. After: Claude checks that runs and deploys still start.
11. **AI review of red runs.** Page: https://github.com/carmacars/carmacars/settings/secrets/actions/new. In a terminal run `claude setup-token`, paste the result as `CLAUDE_CODE_OAUTH_TOKEN`, button **Add secret**. After: a red run gets an **AI review** and fix by itself.
12. **Secrets file.** Page: https://github.com/carmacars/carmacars/settings/secrets/actions/new. Follow step A1 of docs/runbooks/owner-setup-guide.md in a terminal; it adds the key, or you paste it as `SOPS_AGE_KEY` and press **Add secret**. After: the deploy reads the **encrypted file**.
13. **Old hosted database.** Page: https://supabase.com/dashboard/projects. Open the old CarmaCars project: Settings > General > **Pause project**; then Organization > Billing > **Change plan** > Free. After: Claude checks the site, backups and email.
14. **Search Console export.** Page: https://search.google.com/search-console, signed in to a personal Google account that owns the property. Button: **Settings**, then **Bulk data export**, with that account's own Cloud project (or open a Google Cloud support case). After: Claude writes the analysis once data arrives.

Done since the last list: email for `in.carmacars.ca` (its mail records answer, receipts@ is live since Dec 11); the Apple developer account (active Dec 7, the app was submitted Dec 15); the App Group for the iPhone widgets (not needed since Dec 23, the widgets share data another way).

## Claude does on the laptop
1. Post the release update in the CarmaCars Team WhatsApp group when the automatic post did not go out.
2. Phone menu greeting: https://my.quo.com > Settings > Phone numbers > the company number > **Edit call flow** > Phone menu > Greeting: "If you know the extension of the person you are calling, enter it at any time." > **Save**.
3. Team WhatsApp group > **Group info**: remove the members with no portal account, as decided.
4. Each partner's WhatsApp group name: https://carmacars.ca/admin/partners > the partner > **Edit** > **Save**.
5. Close every tab opened for these items when done.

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
