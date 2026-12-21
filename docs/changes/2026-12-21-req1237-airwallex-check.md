# REQ-1237: Airwallex check (Dec 21 2026)

Checked live through the Admin connector, then against the code on train4z33.

## Card payments
- Cards are on: card_payments on, provider airwallex, charges and payouts enabled, webhook secret set.
- Card payments do go through. Airwallex settled CAD batches on Dec 17, 19, 20 and 21 (about $4,226 net of fees) and USD on Dec 16. One payment of $39.29 (CC-10947) succeeded on Dec 20 and is recorded. Nothing is untied.
- Seven attempts in the last day were open or failed. The account read now says why (`not_paid`): a declined code, or no card tried because the person left the form.
- Only credit cards are accepted (`card_types_accepted` credit). A debit card is refused on purpose.

## Staff card spend
- The cards are built (REQ-1129) but none exists: `list_staff_cards` shows 0 cards, and `field_cards_on` is off.
- Not yet known: whether Airwallex Issuing is enabled and the key may use it. The account read now answers this (`issuing`), so the first answer after the deploy settles it. If it says no, the owner step is the Airwallex dashboard (Issuing on, key with the Issuing permission); then Admin turns `field_cards_on` on and issues one card first.
- Spend appears in Expenses as a vendor invoice to file, with a Finance To do for the receipt. The 20 expenses now listed are by hand (company debit cards, staff own money); none came from an Airwallex card.

## Mahad's list
Abbas's link (claude.ai artifact NTDP1z7qkxL6YXC3gVqrRd) is outside this organization and returns no text, so the list could not be compared line by line. Needed: the list pasted or exported. Conflicts to look for: a second webhook (ours is /api/webhooks/airwallex), a key edit that drops Payouts, Issuing or Balances permissions, a changed trading name or descriptor, a payment method switched off.

## Changed
- airwallex_account: `not_paid` and `issuing` (read only).
- Test: web/src/integrations/payments/airwallex.test.ts (REQ-1237).

## Guides
No guide change: the connector tool output and a write-up only, no screen changed.

## For admins
- The airwallex_account connector tool now says why card attempts did not pay and whether Issuing answers.
