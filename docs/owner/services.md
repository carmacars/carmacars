# Services we use and do not use

Owner rules, Dec 4 to Dec 7 2026 (REQ-689, REQ-741, REQ-743, REQ-836; WhatsApp stays, owner Dec 4 18:26). Read before touching any provider.
CI check: `node scripts/check-services.mjs` (allow list: `scripts/services-allow.json`, it only shrinks).

## Used
- Hosting: our own VPS (self-hosted Supabase and Postgres, Caddy) behind Cloudflare. The owner's other builds deploy the same way.
- AI: Cloudflare Workers AI on the Workers Paid plan (REQ-836, Dec 7; reverses REQ-732), through one OpenAI-compatible adapter so the provider is a setting (docs/owner/ai-provider.md). The server's own models (Ollama, whisper.cpp) are removed (Dec 7): the deploy deletes their containers, volumes and images. Only the OCR container (tesseract, REQ-835) stays on the server.
- Gemini: only the manual subscription photo studio in the CarmaCars Chrome (/admin/gemini-studio, REQ-743). No Gemini API, no key.
- Phones: Quo main line (menu, an option goes to the Twilio extension line); Twilio for staff extensions and browser phones.
- Cards: Airwallex. Renters also pay by e-Transfer to rent@.
- Fax: the free fax site link with copy fields and "Mark faxed". No paid fax.
- WhatsApp: contact page, footer, Site settings, auto-replies. Staff messages go on the CarmaCars number only, never a personal number or the Mac app: replies to staff through web.whatsapp.com in the CarmaCars Chrome; release updates to the Team group from the server (REQ-1042, owner Dec 12: no laptop needed), a linked device on that same number (infra/vps/wa-relay, library @whiskeysockets/baileys). The Cloud API cannot post to our existing group.
- Social: Meta (Facebook and Instagram) auto-posting once a post is approved. TikTok only after its app audit.
- Email: Amazon SES for all email, marketing included (REQ-776); Resend only as the fallback within its free daily budget.
- CI and backups: GitHub Actions; R2 for backups, and a second encrypted copy on the company's Google Drive (REQ-1410; the site's own Google client, only the files it makes, within the Drive's own space).
- CI code review and fixes: Claude Code (GitHub Action) on the owner's Claude subscription through the CLAUDE_CODE_OAUTH_TOKEN secret (REQ-789). CI only: no API key, and nothing on the site calls it.
- Role agents (on the company's server since REQ-1148, Dec 13; before that the office PC, REQ-856, Dec 11): the Claude Agent SDK on Haiku (`claude-haiku-5-5`, a setting), billed to the $200 a month of API credits that come with the owner's Ultra plan, through an API key from the Console organization linked to that plan (repository secret CARMA_ANTHROPIC_KEY, written to the server by scripts/deploy/agents.sh; pasted by the owner). Credits do not roll over and requests stop when they run out, so the runner pauses at 90% (`office-agent/sdk-runner.mjs`). This reverses REQ-681 (subscription only) for the agents only. The site itself never calls the Claude API.
- Google Search Console (API, sitemaps, URL inspection) and its bulk data export to BigQuery (REQ-785): clicks and impressions only, inside BigQuery's free tier (10 GB storage, 1 TB queries a month). Crawler errors come from our own server count, not from Google.
- Google Wallet API (REQ-922): approved Dec 8 2026 to create Passes in the Google Pay and Wallet Console (case 05855360). Unlocks the stamp card and other passes in a renter's Google Wallet. Setup state: memory file carmacars-google-wallet.
- Approvals found in the rent@ Services folder (Dec 12 read): Apple Developer Program (Dec 6) and App Store Connect API access (Dec 6, builds reach TestFlight); Twilio Business Profile approved (Dec 6); Quo US carrier registration for texting US numbers, received Dec 6 (approval not seen yet); Google Cloud paid account (Nov 14); Google Business Profile account live (Sep 17). Not approved yet: TikTok audit, Quo US registration.
- WhatsApp on our own number: Telnyx, for WhatsApp only (REQ-1536, the owner's choice on Jan 1 2027: no monthly fee, a small fee a message on top of Meta's). Code: web/src/integrations/whatsapp.ts. Calls and texts stay with Quo and Twilio.
- Driver's licence check with the province: Verifik (REQ-1527, the owner's choice on Jan 1 2027: about US$0.40 a check, no monthly fee). Ontario and Florida. It gets the licence number and nothing else. Code: web/src/integrations/verifik.ts.

- Mailed cheques for city tickets: PostGrid Print & Mail (REQ-1552, Jan 2 2027). Built, off: no account yet, the owner opens it and pastes the key (repository secret POSTGRID_API_KEY). Code: web/src/integrations/payments/postgrid.ts. Used for nothing else.

## Not used (remove, never add)
- Vercel, for any brand.
- The Claude or Anthropic API on the site or in CI (the CI review above uses the subscription; only the office role agents above use an API key, on the plan's credits), the Gemini API or any paid Google AI.
- Stripe (account closed) and Helcim (rejected), and the Stripe card reader. Old payment records stay readable.
- Telnyx for anything but WhatsApp, and Twilio fax.
- OCR (REQ-835): carmacars-ocr on the server (tesseract, infra/vps/ai/ocr), read before any model; photos never leave the server.
