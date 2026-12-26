# REQ-1018: vendor invoices we paid, sorted to the car and owner, charged with a markup (Dec 12)

Migration 6520. The owner: "we need to be able to auto sort invoices into which vehicle it belongs to and which owner it belongs to. And we don't want to inform owners or show owners any of the invoices that we are paying."

## What it does
- One intake, three doors: the connector (`submit_vendor_invoice`: file plus amount, or `expense_id` for an expense already logged; previewed then confirmed), the WhatsApp bot (a photo or PDF from an Admin, Finance or Fleet number, caption "214.50 hst 24.68 ABCD123 brakes", the server's own OCR when the caption has no total), and Expenses capture with "the owner pays".
- Matching (`app.vendor_invoice_match`): VIN, plate on the invoice date (plate history), VIN end, a plate or VIN in the text, then a unique make and model. Unsure: Expenses > Vendor invoices to sort, likely cars, one Finance To do (`vendor_invoice_review`) that closes when the queue is empty.
- Filing (`app.vendor_invoice_file`): a company expense on the car (owner_id empty). A program owner's car: a line on the car's open draft "Car costs" owner invoice, amount before HST x (1 + markup), HST when the vendor charged HST or there is a markup. Markup: Program setting `owner_rebill_markup_bps`, 15% by default; registration, tolls and fines and shareholder cars at cost. Partner and company cars: no owner charge.
- Owners: the vendor file is a document on no car and no owner (the owner portal lists documents by car or owner), the line text drops the vendor name, drafts send no email. Moving a filed invoice to another car is refused once its owner invoice is issued.
- Tools: `submit_vendor_invoice`, `list_vendor_invoices`, `sort_vendor_invoice`.

## Owner step
The CarmaCars WhatsApp number is not on the WhatsApp Cloud API yet (`auto_reply_whatsapp_phone_id` is empty). The bot answers once the number id, `WHATSAPP_TOKEN` and `META_APP_SECRET` are set and the webhook subscribes to messages.

## Tests
supabase/tests/99_r50h2_expense_receipts.sql (REQ-1018 block), web/src/features/vendor-invoices/caption.test.ts.

## Guides
Chapters `admin/owner-money` and `va/finance`: docs/guides/src/guides/admin.py (Receipts task) and va.py (Finance paragraph). Run `python3 export.py va admin` where the screens folder exists.

## For staff
- Admin, Finance and Fleet can send a photo or PDF of a vendor invoice to the CarmaCars WhatsApp with the amount and plate; it is sorted to the car and owner.

## For admins
- Vendor invoices we paid are sorted to the car and owner, charged with a markup, and never shown to owners.
