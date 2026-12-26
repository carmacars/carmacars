# The phone app already in the stores can sign, through the website (REQ-1438)

The app up to 1.0.38 cannot sign: in person it starts no signing session, and a renter's initials go as typed text, which the
database refuses. No rule of a signature is changed. For those versions only (`x-carmacars-app` below 1.0.39) the server:

- turns the app's Sign and pay links of a booking that waits for a signature into `/sign/site/...`, which the app opens in its
  browser and which leads only to our own signing pages (`features/signing/site-path.ts`);
- shows "Sign on our website" with a button on Sign now on this device, for every staff role that has it;
- answers the app's own signing screen, and typed initials, with the words that say where to sign.

App 1.0.39 is the first that signs by itself, so no build numbered 1.0.39 or higher may go out without the signing fixes.

Checked on a local copy with a made-up renter and staff member: both reach the signing page after signing in, and the fixed
app signs to the end (the agreement is stored as signed, with five drawn initials and a drawn signature).

Left as it is: the app's own signing screen (after an instant booking or from its pay screen) can only show the words, not a button.
Not checked: a real Android phone; the path is chosen by Android's rule for links of the same site and app.

## For renters
- If your phone app cannot take your signature, it now opens our website's signing page. Sign in there once, then sign with your finger.

## For customer service
- Sign now on this device in the phone app shows "Open the signing page". Press it, sign in once, then hand over the phone. The next app version signs by itself.

## For field staff
- Sign now on this device in the phone app shows "Open the signing page". Press it, sign in once, then hand over the phone. The next app version signs by itself.

## For Admins
- The same on your phone: "Open the signing page" until the next app version.

## Guides
No guide change: the signing page is the same page, and the button goes away with the next app version.
