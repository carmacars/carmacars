---
title: The app asks before AI reads a licence, a chat or a voice note
date: 2026-12-25
---
App Store rules checked screen by screen before 1.0.38 goes in (REQ-1184, 7776).

- App: `src/ai-permission.ts` asks once for each kind (licence and selfie photos, the live chat, Speak instead of typing) before anything goes to the AI service; "Not now" sends nothing. The privacy policy names the service (section 4).
- Rewards game: says it is free, and on iPhone that Apple is not a sponsor. No Google Pay or Google Play on an iPhone screen.

## Guides
No guide change: no button, menu or step changed; the question explains itself.

## For renters
- The app now asks you before AI reads your licence, your chat or your voice.
