# AI answers baseline, Dec 23 2026 (REQ-1188)

The 30 questions of web/src/features/accident-help/prompts.ts, each asked once, word for word, in Claude's own web search
(the search a Claude answer reads its sources from), on Dec 23 2026.

| Engine | Asked | carmacars.ca among the sources | Note |
|---|---|---|---|
| Claude (web search) | 30 | 0 | The sources were read, not a written answer |
| ChatGPT, Gemini, Perplexity, Brave AI | 0 | not measured | No browser was connected; the growth agent asks them, one engine a day (REQ-1188 in office-agent/briefs/growth.md) |

Who is there instead: BrokerLink and FSRA on most "what do I do" questions, then Ratehub, Sonnet, Toronto Police and injury
law firms. On the replacement rental questions: Enterprise, Hertz, Advantage and one small local rental company.

Why we are not: that search does know carmacars.ca, but an old copy. Limited to our site, the accident question gave the
body shop page, the contact page and body shop pages for towns in Mexico and Arizona that left the site in November and
December. None of the 209 /accident-help addresses was in it. The situation and city pages have been live since Dec 18; all are in
/sitemap-pages.xml, first in /llms.txt and linked from the home page, so they wait for that search to read the
site again. The old foreign addresses already redirect in one step.

Next: compare each week with this table (Admin > Settings > Search > AI answers, or the connector tool ai_answers).
