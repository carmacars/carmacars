# Social connections (REQ-660): what is connected, what waits for a click

The owner: "Connect all brands to Instagram and TikTok and WhatsApp and Facebook directly". CarmaCars part, Dec 12 2026.
Everything the site needs is built. Each line below is an account step that needs the owner's own sign-in; none can be done from the code.

| Connection | What the code does | State | The click |
|---|---|---|---|
| Facebook Page posts | `integrations/meta.ts`, approved drafts post on their day | Built. Needs the Page id and Page token entered | Admin > Settings > Meta publishing > Enter the details, then Switch on. Steps for the token are on that page |
| Instagram posts | same page, Instagram professional account id | Built. Same entry as Facebook | same page, the Instagram account id box |
| Messenger and Instagram messages (auto replies) | `/api/webhooks/meta`: signed delivery, FAQ answer sent back with the Page token | Built. Needs the app secret and the webhook | GitHub secret `META_APP_SECRET`, then in the Meta app: Webhooks > Page and Instagram > callback `https://carmacars.ca/api/webhooks/meta`, verify token = Program settings "auto_reply_meta_verify_token", subscribe to `messages` |
| WhatsApp messages (answers, staff alerts, vendor invoice bot) | `/api/webhooks/whatsapp` through Telnyx, `TELNYX_API_KEY`, `TELNYX_PUBLIC_KEY` and our number in Program settings | Built, not connected | See "WhatsApp answers like texts" below |
| TikTok posts | no API (owner Dec 5: no TikTok app); approved reels post through tiktok.com in the CarmaCars Chrome by the hourly job | Built | Keep the CarmaCars Chrome signed in to tiktok.com |

Warning for the WhatsApp line: the CarmaCars number 289-312-5991 is in use on WhatsApp Web by staff and by the linked-device relay (REQ-890). A number on the WhatsApp Cloud API cannot also be used in the normal app unless Meta's "coexistence" is switched on for it. Register it with coexistence on, or use a second number for the Cloud API, or staff lose WhatsApp Web on it.

Check after the clicks: send a text question to the business number and a message to the Page and to Instagram; Admin > Settings > Program > AI auto-replies shows each one (sent or handed to staff) at once.

## WhatsApp follow-ups (REQ-1500)

Built and off. The third follow-up to a renter or a lead goes by WhatsApp once all four steps are done:

1. The number is on the WhatsApp Cloud API (the table above, with coexistence or a second number). See "WhatsApp answers like texts" below.
2. Meta Business Manager > WhatsApp Manager > Message templates > Create template, twice. Category Marketing, language English, no header, no buttons:
   - Name `carmacars_offer_open`. Body: `Hi {{1}}, your CarmaCars offer for the {{2}} is still open. The first to pay gets it: {{3}} Reply STOP to get no more messages.` Samples: Sam, 2021 Hyundai Sonata, https://carmacars.ca/account/bookings/CC-10000/offer
   - Name `carmacars_still_looking`. Body: `Hi {{1}}, it is CarmaCars. Are you still looking for a car? See our cars and send us your dates: {{2}} Reply STOP to get no more messages.` Samples: Sam, https://carmacars.ca/cars
3. Both show Active (Meta usually takes minutes, up to a day). The WhatsApp account has a payment method: Meta charges for each marketing message.
4. Admin > Settings > Program settings: switch on "Follow-ups: the third one goes by WhatsApp".

A message Meta refuses three times becomes a To do for customer service. Meta wants the person's consent to marketing on WhatsApp.

## WhatsApp answers like texts (REQ-1536)

Built, off until the number is connected. A WhatsApp message joins the person's text conversation, so the same order, limits, STOP and person-only rules apply, and the answer goes back on WhatsApp. What a person types on the phone counts as our answer. Groups stay by hand.

1. Only the owner connects the number, with Telnyx (WhatsApp only): Telnyx portal > Messaging Suite > WhatsApp Messaging > Add Account, with "Enable WhatsApp Business App coexistence" ticked, and "connect an existing Business app" in Meta's window. Never the plain "Add Number": it takes the number off the phone. Linked devices (WhatsApp Web, the relay) are unlinked once and linked again after: for the relay run wa-relay.yml with action `pair` and type the code on the phone. Until then the partners' chats and the team group get nothing (an Admin has the To do).
2. The number has a messaging profile with the webhook `https://carmacars.ca/api/webhooks/whatsapp`. GitHub secrets: `TELNYX_API_KEY`, and `TELNYX_PUBLIC_KEY` (portal > Keys & Credentials). Then a deploy. In Program settings: our WhatsApp number, digits only with the 1 in front, and "AI auto-replies: WhatsApp" on.
3. Staff alerts: in WhatsApp Manager create a template, category Utility, language English (`en`), one variable, body `CarmaCars update: {{1}} Open the app for details.` When it is Active, put its name in Program settings, "Staff alerts by WhatsApp". An alert not delivered in 5 minutes goes as a text.
4. Messages we start (REQ-1555): a second template, category Utility, English (`en`), one variable, body `A message from CarmaCars: {{1}} You can answer here.` and the footer `Reply STOP to get no more messages.` Its name goes in Program settings, "WhatsApp to somebody who did not write in the last 24 hours". Until then agents and staff answer there only within 24 hours, and everything else goes as a text. Only to people we know or who wrote to us. Meta may put it in the Marketing category, which costs more: check the price shown there.
5. Two connections, one number, no double answers: groups (partners, team) go through the phone link of the server (infra/vps/wa-relay), which also reads staff photos, bug reports and receipts. Every other private chat is Telnyx's. The server's link never answers customers: it is not Meta's own way for automatic messages, and a block would take the number off the phone too.

If WhatsApp refuses a message, it goes as a text. To stop: switch "AI auto-replies: WhatsApp" off; every text then goes by Quo.
