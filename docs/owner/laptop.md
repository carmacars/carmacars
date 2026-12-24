# Laptop list

One current list of the laptop work: what Abbas clicks, and what Claude does on his laptop. Claude takes each item to its last step first (page open, fields filled) so he only does the final click. Each item names the Chrome, the page, the button and what happens after. Checked Dec 24.

## Abbas clicks (all in the CarmaCars Chrome unless the item says otherwise)

1. **AI interview scores (optional).** Since Dec 21 the Cloudflare plan is the free one. The next deploy answers every other AI text with the free model; only interview scores stay off, and staff score by hand. To have the scores back: Page: https://dash.cloudflare.com/?to=/:account/workers/plans. Button: the one on the **Workers Paid** plan (US$5 a month), then **confirm the card**. After: scores start again by themselves; Claude checks with the vps-ops `ai-check` run.
2. **iPhone widgets signed in (App Group).** Page: https://developer.apple.com/account/resources/identifiers/list/applicationGroup. Button: **+**, choose App Groups, Continue, description `CarmaCars`, identifier `group.ca.carmacars.app`, Continue, **Register**. Then in Identifiers open `ca.carmacars.app` and `ca.carmacars.app.ExpoWidgetsTarget`, tick App Groups, Configure, pick that group, **Save**. After: Claude builds the app with `app_group=true`.
3. **Android app, first upload.** Page: https://play.google.com/console. If it asks for an account, sign up as an organisation and pay the one-time US$25. Then **Create app** with the texts of docs/apps/store-listing.md; Claude hands over the `.aab` file to drop on Testing > Internal testing > Create new release. Google accepts only a first upload made by hand. After: Claude sends every later version by itself.
4. **WhatsApp auto replies.** Page: https://business.facebook.com/wa/manage/phone-numbers. Sign in; read the warning about coexistence in docs/runbooks/social-connections.md first (staff lose WhatsApp Web on the number without it). Then https://developers.facebook.com/apps > the app > WhatsApp > API Setup: copy the **Phone number ID** into Admin > Settings > Program > AI auto-replies. The token goes in GitHub as `WHATSAPP_TOKEN`: https://github.com/carmacars/carmacars/settings/secrets/actions/new, button **Add secret**. After: Claude runs deploy-vps and sends a test.
5. **Google Business Profile address check.** Page: https://business.google.com/locations. If the CarmaCars row shows **Get verified** or **Verification required**, press it and follow the one method Google offers. If it shows Verified, nothing is left. After: Claude checks that the listing shows Verified and takes this item off the list.
6. **Text messages go out again.** Page: https://my.quo.com/settings/billing. Button: **Add credits**, then turn on **Auto-recharge**. After: texts and sign-in codes by text start again by themselves; Claude checks the Quo line of the site check.
7. **Calendar and Google reviews.** Page: https://console.cloud.google.com/apis/credentials. Open the Web application client, add the three addresses of docs/runbooks/owner-setup-guide.md part B2 with **Add URI**, press **Save**, and paste its ID and secret in GitHub as `GOOGLE_REVIEWS_CLIENT_ID` and `GOOGLE_REVIEWS_CLIENT_SECRET` (**Add secret**). After: Claude deploys, then you press Connect Google Calendar once at https://carmacars.ca/admin/hiring signed in as rent@.
8. **WhatsApp posts (partner requests, What's new).** Page: https://github.com/carmacars/carmacars/actions/workflows/wa-relay.yml. Button: **Run workflow**, action `pair`, the CarmaCars WhatsApp number (digits only), then type the 8-letter code in WhatsApp Business > **Linked devices**. Then in Admin > Partners > Edit put the exact WhatsApp group name on both partners. After: each request for a partner's car posts its car and dates to that partner's group.
9. **Stop paying for hosted Supabase.** Page: https://supabase.com/dashboard/projects. Open the CarmaCars project > Settings > General > **Pause project**; then Organization > Billing > Change plan > **Free**. After: nothing changes on the site (it runs on our own server); Claude checks the site, a backup and an email.
10. **AI review of every release.** In a terminal on the laptop run `claude setup-token` and copy the token. Page: https://github.com/carmacars/carmacars/settings/secrets/actions/new. Name **CLAUDE_CODE_OAUTH_TOKEN**, paste, **Add secret**. After: the next release run is reviewed, and a red one repaired, by itself.
11. **One secret instead of many.** Claude opens a terminal and runs `scripts/secrets/sops-init.sh`; you fill in the values. Page: https://github.com/carmacars/carmacars/settings/secrets/actions/new. Name **SOPS_AGE_KEY**, paste the key it prints, **Add secret**. After: Claude commits the encrypted file; later secrets change in the repository.
12. **Tests on our own machine.** Page: https://github.com/carmacars/carmacars/settings/actions/runners/new. Copy the token; Claude runs `infra/vps/scripts/install-ci-runner.sh` with it on a machine that is not the live server. Then at https://github.com/carmacars/carmacars/settings/variables/actions press **New repository variable** twice: **CI_RUNNER** and OPS_RUNNER, both `carma-ci`. After: one full run goes green on it, then the repository is made private.
13. **Shareholder agreement.** Page: https://carmacars.ca/admin/company-documents. Open **Shareholder agreement**, fill your blanks, press **Sign as** (your role); the other shareholder does the same. After: the signed copy is filed there.
14. **Investor documents.** Page: https://carmacars.ca/admin/money/model/forecast. Read the forecast and the business plan, then add the plan, forecast, pitch deck and feature decks at https://carmacars.ca/admin/investors/documents, button **Add the document**. After: each investor gets one email and sees them in the portal.
15. **Incorporation referral.** Page: https://www.ownr.co/affiliates. Press **Sign up** with the CarmaCars email, copy the affiliate link, paste it in Admin > Settings > Incorporation referral, **Save**. After: owners who need a corporation go through our link and each referral is recorded.

Done since the last list: email for `in.carmacars.ca` (its mail records answer, receipts@ is live since Dec 11); the Apple developer account (active Dec 7, the app was submitted Dec 15).

## Claude does on the laptop
1. Post the release update in the CarmaCars Team WhatsApp group when the automatic post did not go out.
2. Close every tab opened for these items when done.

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
