# Release process: after-live checklist

Rule (REQ-801, Abbas Dec 6 2026): "I shouldn't be reminding you of everything that you've said will wait until the deployment is live. You should just be doing it."

1. Every "after deploy / once live" promise is added to the after-live checklist below the moment it is made, with an owner and the exact action.
2. The release owner runs the whole checklist the moment a deploy is live. Items owned by a live thread get a message to that thread; items with no owner are done by the release owner.
3. Only items that need Abbas's hands (passwords, codes, payments, final account clicks) go to him, in one short numbered list.
4. The checklist file for each release lives in /mnt/project-files/after-live-<release>.md and is updated until every item is done or waiting on him.

## After-live checklist (standing items)
- Tell every thread that waited for the deploy that it is live.
- Post the team update in the CarmaCars Team WhatsApp (web.whatsapp.com in the CarmaCars Chrome only).
- Run the live smoke test and report the results.
- Apply the release's data steps (resends, revives, settings, imports) through the Admin connector (preview, then confirm).
- Dispatch post-deploy workflows (seo-data, map tiles, imports).
