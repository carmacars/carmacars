# REQ-1228: texts waiting for Quo credits are never sent late, and the cause is named in minutes (Dec 20)

From Dec 19 about 06:00 UTC Quo refused every text with "Quo 402: not enough prepaid credits". The texts paused as
designed (one probe text every 30 minutes), but texts of kind staff (staff alerts, contact confirmations, offer and
pickup notices, texts a person or an agent wrote) were outside the "never a late text" rule, so 215 piled up. The
self-heal engine only saw "Texts not going out" and restarted the website, which cannot add credits.

Migration 7336:
- Before texts are claimed, an automatic staff text that waited over text_stale_minutes (2 hours) is skipped; a text a
  person or an agent wrote goes by email instead after 30 minutes while Quo is paused (2 hours otherwise). The
  Dec 19-20 backlog is settled the same way when the migration runs.
- A new site check, "Texts: Quo account", fails within 5 minutes of a pause with the reason and the step (add Quo
  credits, switch on auto-recharge). It opens an Admin To do and sends the Admin alert email at once.
- The self-heal engine leaves a Quo pause to that check (no more website restarts for it).

## Guides
No guide change: Site health lists the new check by itself, and the guides do not list each check.

## For admins
- When Quo runs out of credits, Site health shows "Texts: Quo account" failing and you get an alert at once
- Texts that waited too long are no longer sent late; texts a person wrote go by email instead
