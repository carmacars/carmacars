# AI provider choice (REQ-836, Dec 7 2026)

Decision: **Cloudflare Workers AI** on the Workers Paid plan the CarmaCars Cloudflare account already pays (US$5 a month).
The owner confirmed Dec 7 01:54 UTC ("if we already have that plan then ya just do that") and asked for the local model to go.
Decided Dec 14 (REQ-164): Workers Paid lapses on Dec 21 as cancelled; Workers AI then runs on its free daily allowance (about 100 calls, the site expects 30 to 60; the text model is not on the free plan, see below). Subscribe again only if app.ai_served shows the allowance used up.

## Confirmed with a live test (REQ-934, Dec 24 2026)
- Before the plan lapsed (Dec 7 to about Dec 21) Workers AI answered the site: the record app.ai_served holds text (car copy, interview
  scores, follow-ups, staff assistant) and speech answers with provider workers_ai.
- Live test on the free plan (vps-ops `ai-check`, run 51233959814, Dec 23): the image model answers (HTTP 200) and speech works. The
  text model is refused: HTTP 403, "not available on the Workers Free plan". So text features were off from about Dec 21.
- Fix (REQ-836): when the text model is refused for that reason, the image model (Qwen 3.8 27B, on the free plan) answers the text
  call. The text model is asked first each time, so a paid plan takes over by itself. Interview scores never use the stand-in: a
  score can hire a person, and this model was not tested for it. They were off while the text model was refused.
- Jan 2 2027 (run 53233751076): the text model answers again (HTTP 200), so interview scores run by themselves. Why the account may use it again was not checked. If it is refused again, scores stop and staff score by hand.
- After the deploy of this fix, `ai-check` also makes a text call to the stand-in and prints its answer.

## Models
| Job | Model | Price |
|---|---|---|
| Chat, writing, summaries, translation, interview follow-up and scoring, car value | DeepSeek V4.1 Flash (`@cf/deepseek-ai/deepseek-v4.1-flash-1017`) | US$0.30 in, US$1.20 out per million tokens |
| Reading documents (licence front, VIN, plate, odometer, receipts) when code cannot | Qwen 3.8 27B (`@cf/qwen/qwen3.8-27b`) | US$0.45 in, US$3.20 out |
| Speech to text (interviews, calls, bug reports) | Whisper large v3 turbo (`@cf/openai/whisper-large-v3-turbo`) | US$0.0005 a minute |
| Car and listing photo work (sort, marks, plates, colour, checks) | Not on the API: the Gemini subscription in the CarmaCars Chrome (Admin > Listings > Gemini studio), owner Dec 7 | none |
Picked by recency and size, not yet by our own samples: a real chat, licence read and interview score are tested once the key is live.

## Why not Kimi
- Kimi's monthly plans (US$19 to US$199) are Kimi Code memberships, "designed specifically for programming scenarios"; calling the model "in your own product" goes to the pay-per-token platform (kimi.com/en/help/kimi-code/membership-guide).
- Pay-per-token Kimi K3 is US$3 in, US$15 out: about 12 times Cloudflare per call. No speech. The K2 series retires end of Dec 2026, and Kimi on Workers AI is deprecated.

## Cost
app.ai_served, 96 hours to Dec 6 23:53 UTC (vps-ops db-load run 47718798426): about 9,500 calls, 85% photo_sort (now Gemini) and most of
the rest retries of CPU timeouts. After the plain-code switch (REQ-835) what stays on AI is car copy, car value, speech, interview scoring and
guide rewrites: at most about 200 calls a day, likely 30 to 60. About US$0.001 a text call. The free 10,000 neurons a day (about US$0.11)
covers roughly the first 100 calls. Expected: US$0 to about US$4 a month above the US$5 plan.
The US$200 of API credits (REQ-942, Dec 9): site AI never uses a Claude API key (REQ-836), so those credits do not pay for it. At
US$0 to US$4 a month, Workers AI needs no credit: US$200 would be about 4 years of the high estimate.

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

## AI receptionist against Quo's Sona (REQ-177, Dec 12 2026)
REQ-177 is a later task: the owner picks an option before anything is built. This is the cost comparison it asks for.

Sona (Quo's AI answering, an add-on to a Quo plan that starts at US$15 a user a month) is priced per call, never per minute. Quo's pricing page (quo.com/blog/virtual-receptionist-cost, read Dec 12) lists:

| Sona tier | A month | Calls included | Extra call |
|---|---|---|---|
| Free | $0 | 10 | $1.00 |
| 2 | $25 | 40 | $0.75 |
| 3 | $49 | 100 | $0.65 |
| 4 | $99 | 250 | $0.55 |
| 5 | $199 | 600 | $0.45 |

A call under 15 seconds does not count; overage can be switched off so a call past the allowance goes to a backup number. Effective cost: $0.62 a call at tier 2, $0.49 at tier 3, $0.40 at tier 4, $0.33 at tier 5, when the allowance is used in full.

Own build: a Twilio number the Quo line forwards to, answered by Twilio ConversationRelay (US$0.07 a minute, Twilio's Canada voice page, read Dec 11) plus inbound minutes ($0.0085 a minute) plus our own text model (a fraction of a cent a call). A 3 minute call is about US$0.23. No monthly fee, no call cap. It needs the build (voice agent, hand-off to staff routing, booking lookups) and the Quo option that forwards to the Twilio number, as staff extensions already do (docs/runbooks, REQ-543 to 548).

| Calls a month | Sona (cheapest tier that fits) | Own build |
|---|---|---|
| 10 | $0 | about $2 |
| 40 | $25 | about $9 |
| 100 | $49 | about $23 |
| 250 | $99 | about $58 |

Recommendation: stay on Sona's free 10 calls until the real count of calls the receptionist would take is known (Quo's call log gives it). Under about 100 calls a month the saving is under US$30, which does not pay for the build. Past about 250 a month the own build is about 40% cheaper per call and keeps the transcripts on our server. Nothing is built until the owner picks.
