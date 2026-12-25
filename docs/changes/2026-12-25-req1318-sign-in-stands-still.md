# REQ-1318, REQ-1343: the sign-in page stands still and answers fast

- The line "Codes by text are paused for the moment" came in above the sign-in form about two seconds after the page opened and pushed the boxes down. It stands under the form now, and the form is never swapped while someone types in it.
- The Google button and the form come in just after the page. Their room is held now on the sign-in and create account pages, and the column starts at the top on a laptop, so nothing jumps when they appear.
- 7745: the question behind that line (is email at its daily limit) read the whole outbox about 20 times, 1.3 to 1.6 seconds on the live site. Three small indexes and two rewritten counts in `app.email_usage` give the same answer in a fraction of that. Every email that is sent asks the same question.
- "Details" in the cookie bar stands on one line with "Opt out".

## Guides
No guide change: no guide chapter describes the sign-in page's notice line or the cookie bar.

## For renters
- The sign-in and create account pages stand still while they load and while you type.
