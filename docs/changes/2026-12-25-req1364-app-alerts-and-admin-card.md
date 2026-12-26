---
title: App alerts and the Admin card on the iPhone
date: 2026-12-25
---
App alerts and Dynamic Island cards (REQ-1364, 7768).

- Apple refused every alert to an iPhone (Firebase: 401 THIRD_PARTY_AUTH_ERROR, its Apple push key). The site check "App alerts" now fails when alerts to iPhones or Android phones are refused, with a To do and the Admin email, and closes with the first alert that goes. The key itself is uploaded in Firebase, not here.
- App 1.0.38: `enablePushNotifications` in expo-widgets (no card had a push address before) and `aps-environment` production in `app.config.ts`. `check-app.mjs` and `check-ipa-entitlements.sh` fail a build without them.
- The Admin card shows from app build 1.0.38; older builds get none.
- The app asks for alerts on a phone even when a computer of the same person has them, and tells the site again at each start that alerts are on (`auto`: a phone turned off elsewhere stays off).
- `vps-ops.yml` action `app-push-check`: read only, yes or no and error codes.

## Guides
`admin/fill-a-form-by-voice-and-passes-for-your-phone`

## For Admin
- On the iPhone app, a car late back or a check-in within the hour counts down on your Lock Screen and in the Dynamic Island.
- You get a To do when Apple or Google refuses the app's alerts.
