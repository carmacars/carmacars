# PDF to sign (REQ-738, 739, 740), Dec 4 2026

Queue sections 21 (PDF filler and signing), 17 and 182 (REQ-683).

- REQ-738 Admin > Documents: upload any PDF as "A PDF to sign". The page reads each page's text (pdf.js, in the browser), puts a box at every Signature, Initials, Printed name and Date label, and the Admin moves, resizes, adds, removes and reassigns boxes. Sending is held until every signer has a signature box.
- REQ-739 The PDF goes out exactly as uploaded. Each signer reads it and signs with the platform's signing steps. The signed copy is the original pages with the boxes filled plus a certificate page (time, method, IP address, device, SHA-256 per signer).
- REQ-740 Findable: Settings item "Documents", an Owners button "Documents to sign", the upload form beside the text-to-sign form.
- No migration. A PDF version is a "signable" version whose stub body has one fill-in (pdf_ready, which holds the sending back) and whose fill-ins keep pdf_source (the original, agreements bucket) and pdf_layout (boxes as text: web/src/features/company-documents/pdf-layout.ts). The existing freeze after the first signature, the sign requests and the notices all apply.
- Limits: 60 boxes (the database keeps a fill-in to 2000 characters). Printed names use Latin-1 letters; other letters print as ?. Scanned PDFs have no text to detect: add boxes by hand.
- Not done: partner pages and staff onboarding links, the shareholder agreement upload (needs the PDF from the owner), the same tool in the Almash builds (port the same files).
- REQ-683: files open on carmacars.ca (storage links start with the site; site.caddy passes /storage/v1/* to Kong). Sign-in emails still use api.carmacars.ca (the auth service's address; moving it breaks Google sign-in).
