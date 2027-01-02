# REQ-561: nobody outside can fill the database connections that visitors' browsers use

The owner: "this can never happen again ... is the server overloaded or is this a bug? fix it permanently". On Dec 23, 60 clients
that read the page data (the fleet, the link lists, the site facts) straight from the public database address got errors, and they
held the 20 connections that visitors' searches, prices, calendars and chats also use.

- No browser and no app reads that page data there: only the website's server does, on its own connections. Caddy now refuses it
  from outside (infra/vps/supabase/caddy/Caddyfile, @rest_other). Only the functions browsers call, and our own checks, stay open.
  A test fails when a browser calls a function that is not on that list.
- The load test now makes the calls visitors really make, from a search to a price, and fails when one of them is refused.
- Measured on a local copy with such a flood: before, 6 of 918 visitor calls were refused and half took over 1.4 s. After, none of
  1,775 was refused and half took under 0.03 s.
- Not covered: somebody who floods the search itself, which has to stay open for visitors.

The deploy puts the Caddyfile on the server, and puts the one before back when the website's sign-in stops answering.

## Guides
No guide change: nothing a person sees changed.

## For admins
- Search, prices and chat keep answering when somebody floods the public database address with page reads.
