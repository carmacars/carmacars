# Social connections (REQ-660): what is connected, what waits for a click

The owner: "Connect all brands to Instagram and TikTok and WhatsApp and Facebook directly". CarmaCars part, Dec 12 2026.
Everything the site needs is built. Each line below is an account step that needs the owner's own sign-in; none can be done from the code.

| Connection | What the code does | State | The click |
|---|---|---|---|
| Facebook Page posts | `integrations/meta.ts`, approved drafts post on their day | Built. Needs the Page id and Page token entered | Admin > Settings > Meta publishing > Enter the details, then Switch on. Steps for the token are on that page |
| Instagram posts | same page, Instagram professional account id | Built. Same entry as Facebook | same page, the Instagram account id box |
| Messenger and Instagram messages (auto replies) | `/api/webhooks/meta`: signed delivery, FAQ answer sent back with the Page token | Built. Needs the app secret and the webhook | GitHub secret `META_APP_SECRET`, then in the Meta app: Webhooks > Page and Instagram > callback `https://carmacars.ca/api/webhooks/meta`, verify token = Program settings "auto_reply_meta_verify_token", subscribe to `messages` |
| WhatsApp messages (auto replies, vendor invoice bot) | same webhook, `WHATSAPP_TOKEN` and the number id | Built. `auto_reply_whatsapp_phone_id` is empty | Meta developer > WhatsApp > API setup: copy the phone number id into Program settings, create a permanent token as GitHub secret `WHATSAPP_TOKEN`, then run deploy-vps |
| TikTok posts | no API (owner Dec 5: no TikTok app); approved reels post through tiktok.com in the CarmaCars Chrome by the hourly job | Built | Keep the CarmaCars Chrome signed in to tiktok.com |

Warning for the WhatsApp line: the CarmaCars number 289-312-5991 is in use on WhatsApp Web by staff and by the linked-device relay (REQ-890). A number on the WhatsApp Cloud API cannot also be used in the normal app unless Meta's "coexistence" is switched on for it. Register it with coexistence on, or use a second number for the Cloud API, or staff lose WhatsApp Web on it.

Check after the clicks: send a text question to the business number and a message to the Page and to Instagram; Admin > Settings > Program > AI auto-replies shows each one (sent or handed to staff) at once.
