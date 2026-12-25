# REQ-1172: calls on the website work right after signing in

The browser's phone failed with "The operation is insecure" until the person reloaded the page. A page's security policy belongs to the page that was opened first; signing in goes on to the portal without opening a new one, and the sign-in page's policy did not allow the phone company's address. The sign-in page now allows it (web/src/lib/security/csp.ts), and a tab that came to the portal from a public or account page reloads itself once (web/src/features/phone/voice.ts). Shown in Chromium: under the old policy the phone's connection is blocked after a move from /sign-in to /staff, under the new one it is not.

## Guides
No guide change: no button, page or path changes its name.

## For staff
- Calls on the website connect right after you sign in: no need to reload the page first.

## For Admin
- Calls on the website connect right after you sign in: no need to reload the page first.
