# Renters choose how they pay: credit, debit or e-Transfer (REQ-1107)

Sign and pay now starts with How you pay. Credit card holds the normal deposit with no fee. Debit card takes twice the deposit and adds a processing fee of 3% of that deposit as a line on the rental, never on the deposit. e-Transfer takes twice the deposit and moves both the rental and the deposit to e-Transfer, and the e-Transfer details are sent right away. Before this, "Pay by e-Transfer instead" moved only the rental and left the deposit as a card hold.

## For renters
- Sign and pay lets you pick Credit card, Debit card or e-Transfer yourself
- Debit adds a 3% processing fee on the deposit amount to the rental; the deposit itself has no fee

## For Admin
- A debit choice adds one "Card processing fee" line to the rental (3% of the debit deposit, setting debit_deposit_fee_bps)
- A card that does not match the renter's choice is taken and the choice follows it (REQ-1115)

## For Finance
- An e-Transfer choice covers the rental and the 2x deposit; match it in Unmatched as before

## Guides

`renter/sign-and-pay` (migration 6718 publishes it): the How you pay step and the e-Transfer step.
