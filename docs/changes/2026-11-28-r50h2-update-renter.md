# R50 hotfix 2: update_renter on the connector (5245)

Migration `5245_r50h2_update_renter.sql`. REQ-149, asked by the owner on Nov 28 11:10: "Remove my number from [person 11]. That's my phone number, the owner".

## Changes

- **update_renter (admin:write).** The renter is named by booking number, renter_id or renter_email; `changes` holds `phone` (null or empty clears it), `email`, `legal_name`. It runs the Admin renter page's action (`app.renter_edit`: a valid email not on file with another person, a name not empty, `renter_edits` and `audit_log`), then the phone follows to the account holder's driver row, the account's contact phone when it is the old number and not a verified sign-in phone, the agreement versions waiting for the renter's signature, and the old number's phone thread is matched again. The email is cleared only for a renter with no sign-in. Previewed by running it and undoing it, then confirmed with the preview_id. One `audit_log` row `renter_contact_update` with before and after; `api_calls` and `api_previews` keep the email and phone masked.
- **A new email reaches the sign-in.** After a confirmed change of a renter's email, `/api/mcp` updates the sign-in as the renter edit screen does (`adminSetEmail`).
- **No phone, no text.** `app.phone_outbox_put` returns null for an empty number. Before, it raised "Not a phone number" for a renter who still had an email or an account, which could stop the action that sent the text.

## Tests

- DB: `supabase/tests/99_r50h2_update_renter.sql`: a former Admin's key and a key without admin:write refused, customer service refused, the preview changes nothing, a confirm with other arguments refused, the confirm clears the phone (renter, driver, account phone) and keeps the rest, the preview used once, the audit row and the connector log, no full phone or email in the logs, no text queued without a phone, a phone set as +1 and ten digits, an email changed (account too), found by email, bad phone, taken email, clearing a sign-in email refused, a renter with no sign-in cleared, unknown renter 404, other fields refused.
- Unit: `web/src/features/api-access/tools.test.ts` (update_renter is admin:write, its fields, the wrapper and preview check).

## Guides

No guide change: a connector tool only; no screen's steps change.
