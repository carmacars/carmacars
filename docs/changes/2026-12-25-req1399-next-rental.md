# REQ-1399: the agents ask about extending, then line up the next rental

A rental ending within 72 hours gets an "extend or returning" To do for the Customer service agent (7761, job `carmacars-next-rental`, every 15 minutes). It asks the renter, reads the answer, chases once, then tells a person. Only a confirmed return with no rental in the 3 days after gets the Sales "line up the next rental" To do. Nothing is accepted or charged. The To dos close themselves when the return moves or a rental follows. Owner use and rolling weekly rentals are skipped.

## Guides
No guide change: no button or screen is new.

## For customer service
- New To do before every return: ask whether the renter keeps the car. The Customer service agent takes it first.

## For sales
- A car confirmed coming back with nothing after it gets a To do to line up the next rental. The Sales agent takes it first.
