# REQ-1547: a refunded deposit is not held any more

A refund of a deposit's own payment is now written on the deposit when it is approved. The booking shows only what is left, a later release pays only that, and a deposit that was already given back can't be refunded again. A refund that is declined or fails puts the money back on the deposit. A refund made in the card processor's own dashboard counts too. A deposit refund is no longer counted as rent given back.

## Guides
No guide change: no button or step changed.

## For Admin
- A deposit can't be paid back twice. When a deposit is refunded, its booking shows only what is left to give back.

## For staff
- Finance: when a deposit is refunded, its booking shows only what is left to give back. A second refund or release of the same money is refused.
