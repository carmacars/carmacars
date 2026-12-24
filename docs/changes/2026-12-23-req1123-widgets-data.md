# REQ-1123: the app's widgets and the Lock Screen box show your data

Every store build up to 1.0.31 was signed without the storage the app shares with its widget (an App Group that has to be
registered by hand at Apple). The widget only ever had its starting words ("Sign in"), and a Live Activity had nothing to
draw. The app and its widget now share a keychain group, which needs no registration, and the build is refused when the
signed app does not carry it. A widget without data says "Open CarmaCars". Needs app 1.0.32 or newer.

## Guides
No guide change: the widgets are on the phone, no page or button changes.

## For staff
- The CarmaCars widget on your iPhone now shows your day instead of "Sign in". Update the app to 1.0.32 and open it once.

## For admins
- The CarmaCars widget on your iPhone now shows what needs you, and the black box on the Lock Screen is gone. Update the app to 1.0.32 and open it once.

## For owners
- The CarmaCars widget on your iPhone now shows this month's earnings. Update the app to 1.0.32 and open it once.

## For renters
- The CarmaCars widget on your iPhone now shows your trip and its countdown. Update the app to 1.0.32 and open it once.
