# REQ-824: the quiet blog at /notes (migration 6180)

- What: a blog of plain how-it-works posts at /notes. Not in the menu; one small link in the Legal column of the footer; its own sitemap file (sitemap-notes.xml) listed in the sitemap index.
- The voice lint, link plan, prompt, pipeline and post checks are the shared blog module, copied into web/src/features/notes/blog because this repository cannot install that package. CarmaCars only sets its config (web/src/features/notes/config.ts) and reads and writes posts through three server-only functions (blog_posts_all, blog_post, blog_post_save).
- Starting posts: web/src/features/notes/seeds.ts (four, written by hand; the kit adds them to the database on the search job's tick). Later posts: the search job calls the kit tick at most once an hour; the kit writes one post at most every 3 days on the server's own model and publishes only what passes the lint. A post an Admin unpublished (status draft) stays unpublished.
- Link rules (the reason: many templated links between commonly owned sites are read as a link scheme): at most 2 links to other businesses per post, 30% of posts have none, only businesses that share a subject with the post, once per business per post, an anchor at most twice per business, links inside sentences only, no sidebar or footer link blocks. One named business is never linked (web/src/features/notes/blog/lint.ts). The byline is the team, never an invented person.
- Owner step: none. After deploy: submit /sitemap-notes.xml is not needed (it is in the index); Search Console picks it up with the index.

## Guides

No guide change: /notes is a public page with no portal screen, button or step.
