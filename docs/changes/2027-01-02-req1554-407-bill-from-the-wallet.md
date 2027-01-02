# REQ-1554: the 407 bill is paid from the Airwallex wallet

Airwallex can pay 407 ETR as a bill payment straight from the wallet. The site now does that for our newest 407 statement. It is off as shipped, with no limits set, and the deploy pays nothing.

- Money > Payments > Automatic releases has a card "407 bills from Airwallex". An Admin types a limit for one bill and for a month and turns it on. 407 ETR becomes a payee at Airwallex at that moment; if Airwallex refuses, it stays off and says why.
- A statement is paid once, only for our own account, and only when its trips and fees add up to the amount due. Every other case stays with a person.
- While a bill is being sent, its "Pay 407" To do says not to pay it by hand. When it arrives, each notice is recorded as paid and the To do closes.

## Guides
`admin/automatic-releases`: the section "407 bills".

## For Admin
- The 407 bill can be paid from the Airwallex wallet by itself. It is off until an Admin sets the limits under Automatic releases.
