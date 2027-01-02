# REQ-542: a page another script changed is told from a fault of ours

React error #418 says that the page in the browser was not the page our server sent. A browser extension, or the browser inside another app, can cause it by putting an element in the page before the page wakes up: the page is then drawn a second time and the visitor has all of it. Reproduced on the home page of a local copy with a box put first in the page, after the header, at the end of the main part and in the hidden part that holds the page's title.

The report now names what was put in. When that is all that differs, it is kept as "foreign": no crash and no To do. When anything of ours differs too, it stays a crash. A report that named nothing before, because a tool had taken React's comments out of the page, says so.

- web/src/lib/client-error/dom-guard.ts: the watch in the head keeps what was added to the page before React began.
- web/src/lib/client-error/noise.ts: `putByOthers` takes that out and compares the rest.
- app.client_error_kind: the new words are foreign.

## Guides
No guide change: no button, page or menu path changes.

## For Admin
- A page that a browser extension changed no longer opens a "Website crash" To do. A fault of the site still does.
