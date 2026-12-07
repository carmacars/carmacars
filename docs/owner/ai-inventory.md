# AI inventory (REQ-834, Dec 7 2026)

Rule: code first. A model runs only where plain code cannot do the job. Only the server's own model exists (REQ-732).

## Replaced with plain code
| Feature | Now | Where |
|---|---|---|
| Live chat assistant | Rules planner: dates, car, price, availability, booking request, hand-over. Prices from the database tools, every reply checked. No model. | features/chat/rules.ts, server/chat.ts |
| FAQ auto-reply (SMS, email, WhatsApp, Meta) | Entry picked by word match (coverage, score, lead over the next entry); reply is the entry's own text; unsure goes to staff | features/auto-reply/faq.ts pickAnswer |
| Turo email reading, Turo car tie-break | Rules only; unsure goes to staff ("Which car is this?") | features/turo, server/turo-ai.ts |
| Insurer notice reading | Rules only | features/insurance/model.ts |
| Lead intent top-up | Rules only (the AI top-up job is gone) | features/intent |
| Licence back (PDF417) | Barcode first, 3 sizes x 4 turns | features/licence/barcode.ts |

## Still AI, and why code cannot do it yet
| Feature | Why | Code path to try next |
|---|---|---|
| Licence front when the barcode fails | needs OCR of printed text | OCR sidecar (tesseract) on the VPS, then field validation; the model only if OCR fails |
| Pickup face match, signature vs ID | comparing faces and handwriting | none in plain code that is reliable; a person checks "unsure" |
| VIN, plate, odometer, permit, toll, receipt, agreement fields (photos with no barcode) | OCR | same OCR sidecar, with VIN check digit and plate format checks |
| Car colour read, photo sort and marks, guide review | image judgement | colour by pixel sampling is possible later |
| Interview follow-up and scoring | judging free-text answers | none; staff review the score |
| Call summary, phone draft, staff assistant | free-text writing | extractive summary is possible but weaker |
| Listing copy, SEO pages, articles, guide rewrite, translate | writing | templates exist for most SEO pages; model only for notes and translation |
| Car value estimate | needs market prices | a listings feed would replace it |

The Almash kit is outside this repository and was not checked here.
