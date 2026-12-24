# REQ-1219: the 407 tolls are charged, and a return with no readings is never silent (Dec 23)

38 tolls waited for a copy of the 407 statement. The file was already in the system, read by an older reader that missed its columns. It is now attached to them and the hourly job charges the renters. The To do that asks for the odometer and fuel after a return was closed by the clean-up as "the booking is over", so km and gas were never billed. It now stays open until the readings are in.

## Guides
No guide change: the tolls chapter already says that a return with a missing reading waits for Fleet and that a notice needs its copy; no screen changed.

## For admins
- The waiting 407 tolls have their statement and are charged by themselves: the deposit first, a pay link for the rest.
- Km and gas are billed only when the odometer and fuel are recorded at pickup and at return.

## For staff
- Fleet and field: enter the odometer and fuel at every pickup and return. The To do stays open until both are in.
