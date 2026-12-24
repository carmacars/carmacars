# Laptop list

One current list of the laptop work: what Abbas clicks, and what Claude does on his laptop. Claude takes each item to its last step first (page open, fields filled) so he only does the final click. Each item names the Chrome, the page, the button and what happens after. Checked Dec 22.

## Abbas clicks (all in the CarmaCars Chrome unless the item says otherwise)

1. **Text AI back on (interview scores, chat).** Page: https://dash.cloudflare.com/?to=/:account/workers/plans. Button: the one on the **Workers Paid** plan (US$5 a month), then confirm the card. After: AI answers start again by themselves; Claude checks with the vps-ops `ai-check` run.
2. **iPhone widgets signed in (App Group).** Page: https://developer.apple.com/account/resources/identifiers/list/applicationGroup. Button: **+**, choose App Groups, Continue, description `CarmaCars`, identifier `group.ca.carmacars.app`, Continue, **Register**. Then in Identifiers open `ca.carmacars.app` and `ca.carmacars.app.ExpoWidgetsTarget`, tick App Groups, Configure, pick that group, **Save**. After: Claude builds the app with `app_group=true`.
3. **Android app, first upload.** Page: https://play.google.com/console. If it asks for an account, sign up as an organisation and pay the one-time US$25. Then **Create app** with the texts of docs/apps/store-listing.md; Claude hands over the `.aab` file to drop on Testing > Internal testing > Create new release. Google accepts only a first upload made by hand. After: Claude sends every later version by itself.
4. **WhatsApp auto replies.** Page: https://business.facebook.com/wa/manage/phone-numbers. Sign in; read the warning about coexistence in docs/runbooks/social-connections.md first (staff lose WhatsApp Web on the number without it). Then https://developers.facebook.com/apps > the app > WhatsApp > API Setup: copy the **Phone number ID** into Admin > Settings > Program > AI auto-replies. The token goes in GitHub as `WHATSAPP_TOKEN`: https://github.com/carmacars/carmacars/settings/secrets/actions/new, button **Add secret**. After: Claude runs deploy-vps and sends a test.
5. **Google Business Profile address check.** Page: https://business.google.com/locations. If the CarmaCars row shows **Get verified** or **Verification required**, press it and follow the one method Google offers. If it shows Verified, nothing is left. After: Claude checks that the listing shows Verified and takes this item off the list.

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
2. **rent@ trash, sorting, filters and auto-responses (REQ-576, REQ-116). Before Jan 2:** Gmail deletes trash after 30 days, and the mail trashed on Dec 3 goes then. With rent@ signed in, Claude:
   - opens https://script.google.com as rent@, makes a new project, pastes `scripts/rent-organiser.gs` and runs `setup`; Abbas accepts Google's access screen. That brings wanted mail back from the trash under the label BACK FROM TRASH, sorts the inbox and starts the 8 AM digest;
   - opens https://mail.google.com/mail/u/0/#settings/filters, lists every filter and removes only the "Delete it" action from any that has it;
   - opens https://mail.google.com/mail/u/0/#settings/general and reads the vacation responder;
   - sends one test email to contact@ and checks the automatic reply arrives.
3. **Quo and Twilio bills (REQ-546).** Claude reads the seats and numbers on the Quo billing page (https://my.quo.com) and the numbers in https://console.twilio.com, then fills docs/finance/phone-cost-comparison.md.
