# REQ-1096: private link tokens stay out of error logs, forms and games (Dec 22)

The server's and the browser's error logs kept the whole address of a page opened by a private link (pay, sign, review, returned, meeting, calendar feed), and so did contact capture, the phone box, the games, the live chat, a lead's source page and first page, and a bug report's page. Each now stores the page without its token, for example /pay/private, and an error's message and stack lose the token too. The token is removed before the length is cut. One pattern in lib/track/shared.ts holds every private address, and a test walks the site's pages and calls so a new one cannot be missed.

## Guides
No guide change: no screen changed.

## For admins
- Error logs, leads and chats show a pay, signing or review page without its private link

## For staff
- Leads and chats show a pay, signing or review page without its private link
