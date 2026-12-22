# A browser crash that is not an Error says what it was (REQ-1059)

The owner (Dec 12): "It should be at 0". Dec 22 03:53 UTC: 3 crashes on /sign-in from one iPhone, logged only as "Unknown
error" with the reporter's own stack, so nobody could tell what failed.

- A thrown or rejected value that is not an Error (an Event from a script or image that failed to load, a plain object) is
  now logged as "Non-error thrown:" with its kind, its short fields and, for an element, its tag and address without the
  query. It carries no stack of its own instead of the reporter's.

## Guides
No guide change: nothing a person sees changed.

## For admins
- "Website crash" To dos now name what failed instead of "Unknown error".
