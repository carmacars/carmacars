# Photos and voice notes from the app arrive

App builds up to 1.0.38 (26900) never sent a photo, a document or a voice note (REQ-1321). Expo 58 puts its own fetch
in the place of React Native's, and that one refuses a file given as { uri, name, type }; the app then said there was no
connection. `src/api/form-files.ts` gives every such file its bytes just before the form is sent, for every upload in the app. A
file that is gone from the phone now says so.

- Test: `src/api/form-files.test.ts` runs Expo's own code from the installed version, so an update that breaks it again fails.
- The Simulator and emulator checks of the widgets now also send one real picture from the app and fail when it does not arrive.
- Photos of a field job that wait on the phone (1.0.38) are kept by the update and sent when the app is opened.

## Guides

No guide change: the buttons and steps are the same, they work now.

## For staff
- In the phone app, photos, documents and voice notes are sent again. Update the app first. Job photos still waiting on your phone go when you open it.
