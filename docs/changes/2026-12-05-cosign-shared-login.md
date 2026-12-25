# REQ-779: two partners sign from one shared Admin login (migration 5710)

Owner (Dec 5, 2026): "the co-owner and i share an admin account" and "just make us both put our personal emails when signing or something".

- A signer slot can carry a name (`company_document_signers.signer_name`). One Admin login may hold several slots on one version when each has its own name. A slot without a name works as before.
- Upload form: "Another person signs from this login" adds a named slot. Connector `company_document_upload`: each signer may carry `name`.
- Signing a named slot asks for a personal email first. The database refuses a missing or malformed email, the login's own address, and the email the other signer used. It is saved on the sign request (`signer_email`) and printed with the name on the signature page, the certificate and the signer list.
- The personal email is confirmed by a six-digit code sent to it (the `document_signing_code` email): five codes an hour, five tries a code, valid `esign_code_minutes` (10). Only the code's SHA-256 is kept (`company_document_email_codes`). The signature is refused without a confirmed code for exactly that email, and a code is used once.
- Tests: `supabase/tests/99_company_doc_cosign.sql`, `pdf-fields.test.ts` (email on the certificate).

## Guides
No guide change: the thread listed no chapter for this record (added by the release owner to pass the gate). The deploy starts the guides workflow, and a guide review of this change stays open.
