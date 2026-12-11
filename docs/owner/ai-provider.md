# AI provider choice (REQ-836, Dec 7 2026)

Decision: **Cloudflare Workers AI** on the Workers Paid plan the CarmaCars Cloudflare account already pays (US$5 a month).
Abbas confirmed Dec 7 01:54 UTC ("if we already have that plan then ya just do that") and asked for the local model to go.

## Models
| Job | Model | Price |
|---|---|---|
| Chat, writing, summaries, translation, interview follow-up and scoring, car value | DeepSeek V4.1 Flash (`@cf/deepseek-ai/deepseek-v4.1-flash-1017`) | US$0.30 in, US$1.20 out per million tokens |
| Reading documents (licence front, VIN, plate, odometer, receipts) when code cannot | Qwen 3.8 27B (`@cf/qwen/qwen3.8-27b`) | US$0.45 in, US$3.20 out |
| Speech to text (interviews, calls, bug reports) | Whisper large v3 turbo (`@cf/openai/whisper-large-v3-turbo`) | US$0.0005 a minute |
| Car and listing photo work (sort, marks, plates, colour, checks) | Not on the API: the Gemini subscription in the CarmaCars Chrome (Admin > Listings > Gemini studio), Abbas Dec 7 | none |
Picked by recency and size, not yet by our own samples: a real chat, licence read and interview score are tested once the key is live.

## Why not Kimi
- Kimi's monthly plans (US$19 to US$199) are Kimi Code memberships, "designed specifically for programming scenarios"; calling the model "in your own product" goes to the pay-per-token platform (kimi.com/en/help/kimi-code/membership-guide).
- Pay-per-token Kimi K3 is US$3 in, US$15 out: about 12 times Cloudflare per call. No speech. The K2 series retires end of Dec 2026, and Kimi on Workers AI is deprecated.

## Cost
app.ai_served, 96 hours to Dec 6 23:53 UTC (vps-ops db-load run 47718798426): about 9,500 calls, 85% photo_sort (now Gemini) and most of
the rest retries of CPU timeouts. After the plain-code switch (REQ-835) what stays on AI is car copy, car value, speech, interview scoring and
guide rewrites: at most about 200 calls a day, likely 30 to 60. About US$0.001 a text call. The free 10,000 neurons a day (about US$0.11)
covers roughly the first 100 calls. Expected: US$0 to about US$4 a month above the US$5 plan.

## Spend guard (migration 6254; lines US$5 and US$6 since 6380, REQ-861)
Each API call records its cost in app.ai_served.usd (tokens x price). app.ai_spend sums the Toronto calendar month: at US$5 one
Admin To do, at US$6 an urgent To do and background AI skips the API until next month. A person's call (chat, live checks, the staff
assistant) is never stopped. The staff assistant's calls are not recorded in app.ai_served (they do not go through the chain).

## Settings (no lock-in)
One adapter (web/src/integrations/ai/api.ts) speaks the OpenAI Chat Completions shape, which Workers AI, Kimi, OpenRouter and Ollama accept:
- `AI_API_KEY` (GitHub secret): the provider key. Workers AI: a token with Workers AI permissions on the CarmaCars account.
- `AI_API_BASE` (variable, optional): another provider's base URL. Empty: Workers AI on CLOUDFLARE_ACCOUNT_ID.
- `AI_TEXT_MODEL`, `AI_VISION_MODEL`, `AI_STT_MODEL` (variables, optional) and their prices `AI_TEXT_PRICE`, `AI_VISION_PRICE` ("in,out" per million), `AI_STT_PRICE` (per minute).
A provider other than Workers AI records as provider `none` in app.ai_served until a migration adds it to the check.

Sources (Dec 6 and 7 2026): developers.cloudflare.com/workers-ai/platform/pricing, developers.cloudflare.com/workers-ai/models,
platform.kimi.ai/docs/pricing/chat, kimi.com/en/help/kimi-code/membership-guide, quotum.app/guides/kimi-coding-plan.
