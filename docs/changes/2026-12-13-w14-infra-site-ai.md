# Infrastructure, CI and site AI: open owner requests finished (Dec 13)

The owner asked for every request he made to be done and live. This branch builds the missing parts of the infrastructure, CI
and site AI requests; docs/owner/requirements.md has each item's status, proof and live check.

- REQ-239: the narrated investor deck video plays right above the slides on /investor/deck and in the app, from the private
  investor-media bucket (signed links for each visit). Nothing shows until .github/workflows/investor-video.yml has uploaded it.
- REQ-266: a text, social or email message about a booking, a payment or a complaint never gets an automatic answer; it goes
  to staff as before for a question the FAQ cannot answer.
- REQ-422: on the company's server, the script and style files of earlier builds stay 8 days (volume web-assets), so a tab
  opened before a deploy keeps working.
- REQ-683: the public car photos on the company's server load from carmacars.ca/storage/v1, never api.carmacars.ca.
- REQ-716: when the database is busy, the Leads page keeps the person's last good list (up to 5 minutes old) with a note,
  and reads again by itself after 20 seconds.
- REQ-318: every night, audits.yml checks the live public pages' first byte against docs/perf/response-budget.json.
- REQ-326: the Android test build (apps-native.yml, android-test) runs on the Android emulator: the app opens, four site
  links open, and a crash fails the run.
- REQ-090: docs/release-process.md holds the helper, model and usage rules. REQ-942: docs/owner/ai-provider.md answers the
  US$200 credit question.

## Guides

No guide change: the investor guide already describes the deck video (`investor`, The investor deck).

## For investors
- The deck page plays the narrated deck video above the slides, on the website and in the app.

## For staff
- When the system is busy, the Leads page keeps your last list on screen and tries again by itself.
