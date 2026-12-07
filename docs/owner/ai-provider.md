# AI provider choice (REQ-836, Dec 7 2026)

Decision: **Cloudflare Workers AI on the Workers Paid plan** (US$5 a month, then usage). Kimi was checked and is not chosen.

## Why
| | Cloudflare Workers AI | Kimi (Moonshot API) |
|---|---|---|
| Text | Llama 4 Scout 17B: US$0.27 in, US$0.85 out per million tokens | Kimi K3: US$3 in, US$15 out (K3.1 Pro US$2 / US$10) |
| Images (licence, VIN, plate, odometer, receipts, photo sort) | Same model reads images | Not stated for K3 on the pricing page; K2 series retires end of Dec 2026 |
| Speech (interviews, calls, bug reports) | Whisper large v3 turbo: US$0.0005 a minute | None |
| Free allowance | 10,000 neurons a day (about US$0.11 a day) | None |
| Account | The CarmaCars Cloudflare account we already use | New account and top-up |

Kimi on Workers AI (K2.5, K2.6) is deprecated (K2.6 on Nov 20 2026), so it is not an option either.

## Our volume and cost
app.ai_served, 96 hours to Dec 6 23:53 UTC (vps-ops db-load run 47718798426): about 9,500 AI calls, 85% of them photo_sort, most of
those retries of timeouts on the CPU model. Upper bound: about 2,400 calls a day, about 72,000 a month. At about 2,000 tokens in and
150 out per call (a 1280 px photo): Workers AI about US$0.0007 a call, at most about US$50 a month; once the timeouts and retries
stop, expected US$10 to US$20 a month plus the US$5 plan. Kimi K3 at the same volume: about US$0.008 a call, 12 times more.

## Settings (no lock-in)
One adapter (web/src/integrations/ai/api.ts) speaks the OpenAI Chat Completions shape, which Workers AI, Kimi, OpenRouter and
Ollama all accept. Change provider or model with settings only:
- `AI_API_KEY` (GitHub secret): the provider key. For Workers AI: an API token with Workers AI Read and Edit on the CarmaCars account.
- `AI_API_BASE` (variable, optional): another provider's base URL, e.g. `https://api.moonshot.ai/v1`. Empty: Workers AI on CLOUDFLARE_ACCOUNT_ID.
- `AI_TEXT_MODEL`, `AI_VISION_MODEL`, `AI_STT_MODEL` (variables, optional): defaults in api.ts API_DEFAULTS.
A provider other than Workers AI records as provider `api`, which app.ai_served does not accept yet: add it to the check in
the same change (migration).

Sources (checked Dec 7 2026): developers.cloudflare.com/workers-ai/platform/pricing, developers.cloudflare.com/workers-ai/models,
platform.kimi.ai/docs/pricing/chat, benchlm.ai/moonshot/api-pricing.
