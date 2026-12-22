# REQ-1273: owner payouts check themselves before they go (Dec 22)

From the January 10 run, each owner statement is checked by the site before it is approved and paid: its lines add up to
the payout, no unpaid payout is brought forward twice, no rental keeps a fee above the car's terms, no invoice is taken off
for more than it is, and the insurance bills follow the rules. A statement that passes is approved and paid by itself. One
that fails waits alone, with one To do that says what is wrong, and every other payout still goes.

## Guides
No guide change: the To do and the statement page are the same, only new reasons can show in the To do.

## For admins
- An owner statement that fails a payout check waits alone with one To do naming what is wrong; the rest are paid without a press.
