# AI inventory (REQ-835, Dec 7 2026)

Rule: code first. A model runs only where plain code cannot do the job. The models are on Workers AI (REQ-836, docs/owner/ai-provider.md); the server's own model is gone.

## Replaced with plain code
| Feature | Now | Where |
|---|---|---|
| Live chat assistant | Rules planner: dates, car, price, availability, booking request, hand-over. Prices from the database tools, every reply checked. No model. | features/chat/rules.ts, server/chat.ts |
| FAQ auto-reply (SMS, email, WhatsApp, Meta) | Entry picked by word match (coverage, score, lead over the next entry); reply is the entry's own text; unsure goes to staff | features/auto-reply/faq.ts pickAnswer |
| Turo email reading, Turo car tie-break | Rules only; unsure goes to staff ("Which car is this?") | features/turo, server/turo-ai.ts |
| Insurer notice reading | Rules only | features/insurance/model.ts |
| Lead intent top-up | Rules only (the AI top-up job is gone) | features/intent |
| Licence back (PDF417) | Barcode first, 3 sizes x 4 turns | features/licence/barcode.ts |
| Licence front, VIN photo, plate photo | Server OCR (carmacars-ocr, tesseract) first. A licence counts only when Ontario's number rule holds (letter = family name, last 6 digits = birth date) with name and dates read; a VIN only when its check digit adds up; a plate only when exactly one Ontario-shaped plate is in the text. Else the model. | integrations/ocr, features/ocr/read.ts, infra/vps/ai/ocr |

| Permit photo | OCR text; used only when the VIN and plate pass their checks and 6 of 9 fields read and checked | features/ocr/read.ts permitFromOcr |
| Receipt photo | OCR text; used only when the amounts add up and a date and vendor were read | features/ocr/read.ts receiptFromOcr |
| Call summary, suggested text reply | Topic words and our own lines; templates, no price, no promise | features/phone/rules.ts |
| Listing copy | Already templates (server/listing-worker.ts plainCopy: true, features/seo/copy.ts plainDraft); the model path is not used | features/seo/copy.ts |
| Search copy (car, page, article) | Already off: the writer is off by default and the daily batch writes it | seo_ai_writer_enabled |

## Still AI, and why (one reason each)
| Feature | Reason |
|---|---|
| Licence front, VIN, plate, permit, receipt photos whose OCR text fails its checks | blurry or unusual photo: only a model can still read it |
| Pickup face match, signature vs ID | comparing faces and handwriting has no reliable plain-code check |
| Fuel gauge (dash photo) | the needle is a picture: odometer digits alone would not fill the form |
| Toll and fine notices (scanned), partner agreement fields, plate boxes on listing photos | many layouts and positions: the existing PDF text profiles cover typed PDFs, scans need the model |
| Car colour read, photo sort and marks, guide review | judging what is in a picture |
| Interview scoring and follow-up (scores need the paid plan, docs/owner/ai-provider.md) | it decides hires (Sales are auto-hired at a score): keyword rules can be gamed and would hire or reject the wrong people; staff still review |
| Staff assistant | free-form questions to staff tools |
| Translation (new strings, once, stored per language) | no rule translates new text; results are stored and reused |
| Guide rewrite, blog articles | writing |
| Car value estimate | needs market prices |

The shared kit is outside this repository and was not checked here.
