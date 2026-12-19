# The website reads the database past Caddy; a device read error is not a site crash (REQ-1059; migration 7324)

The owner (Dec 12): "It should be at 0". Dec 19 check (25 h, 7 deploys, 6 with no error): 2 errors left.

- A /buy page failed "fetch failed" at 23:30:05 UTC Dec 18, the second the 4z17 deploy reloaded Caddy: the website
  reached the database API through Caddy, and the reload reset its open connections. The website now calls the stack's
  PostgREST on the server's Docker network (DB_REST_URL, written by the deploy when supabase-rest runs), like the staff
  pool; when it does not answer, the call goes to the public API as before.
- 7324: "NotReadableError" (the visitor's device could not read a file, the camera or the microphone) is kind foreign and
  opens no "Website crash" To do.

## Guides
No guide change: nothing a person sees changed.

## For admins
- Deploys no longer interrupt page loads while the web server reloads.
