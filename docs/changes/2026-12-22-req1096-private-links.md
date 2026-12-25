# REQ-1096: private links stay out of Lens and Live visitors (Dec 22)

Lens already skipped every page opened by a private link (pay, sign, review, returned, meeting, interview, gift card, partner portal). Two gaps around it are closed: a page copy kept the addresses of its links (a pay link sent in the chat, for example), and Live visitors stored the whole address of a private page, token included. Copies now carry no link addresses, and a private page is stored as, for example, /pay/private. A test reads every page of the site and fails when a new one could be recorded without being named public.

## Guides
No guide change: no screen changed.

## For admins
- Visitor history shows a pay, signing or review page without its private link

## For staff
- Visitor history shows a pay, signing or review page without its private link
