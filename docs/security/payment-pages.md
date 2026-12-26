# The payment pages: scripts, headers and providers (REQ-1408)

Card payments run in Airwallex's Drop-in. The card form is a frame from `checkout.airwallex.com`: the card number is typed
into Airwallex's page, never ours. Our page around the frame can still be attacked (a changed script could show a false
form), so its scripts are listed, controlled and checked every day (PCI DSS 6.4.3 and 11.6.1).

## What may run on a payment page

A payment page is any page with a card form: the pay links, the invoice links, the booking's payment step, gift cards and
the portals. All use one loader (`web/src/lib/card-js.ts`) and the policy in
`web/src/lib/security/csp.ts` (the staff and Admin portals add the addresses their phone calls need).

| Script | Why it is needed | What controls it |
| --- | --- | --- |
| Our own files under `/_next/static/chunks/` | The page itself | Built from this repository; released only through the checks in CI; the daily check compares each file with the server's copy and with the last good check |
| Our own scripts inside the page | Older browsers, a page left open across a release, translated pages, paused motion, where a visit came from, the phone app | Listed word for word with the reason in `web/src/lib/security/payment-page.ts` (`OWN_INLINE`); each response has its own nonce |
| React's and Next's code inside the page | Puts the parts of the page in place and hands over its data | Listed by fingerprint (`FIXED_INLINE`); page data must be plain JSON |
| Airwallex.js, `static.airwallex.com` | Opens Airwallex's card form | Its address is the only one the loader uses; its fingerprint is kept with each daily check. Airwallex changes it without notice, so a new fingerprint alone is not an alarm |
| Apple Pay, `applepay.cdn-apple.com` | The Apple Pay button | Loaded by Airwallex.js, which checks it against a fixed fingerprint |
| Cloudflare Turnstile, `challenges.cloudflare.com` | The bot check on forms | The policy allows this address only |
| Cloudflare's bot check, `/cdn-cgi/challenge-platform/` | Keeps automated card testing away | Added by Cloudflare to our pages; the part in the page is listed by fingerprint |

A new script on a payment page needs three things in one change: the reason, approval by an Admin, and its line in the
code list above and in this table.

## The daily check

`/api/jobs/payment-page` runs once a day (`app.payment_page_due`). It reads `/gift-cards`, `/pay/check` and
`/pay/invoice/check` from outside, through Cloudflare. The first has a card form; the other two are the pay pages as they
open without a person's own link, and they name the same script files, the card form's included. It compares:

1. every security header, the content security policy included, with the one this release sends;
2. every script in the page with the list;
3. every script file with the copy on our server, and with the same file at the last good check. A new
   file name without a new release is a difference too.

Each run is a row in `payment_page_checks`: that table is the evidence. A difference alerts the Admins at once
(`payment_page_changed`, urgent). A difference counts when it is still there a minute later, so a release going
live is not an alarm. While a check is not good it runs again each hour and alerts at most once a day; pages that cannot
be read alert after two days without a good check. PCI DSS asks for a check at least every seven days.

After an alert: if a release, a setting of ours or of Cloudflare, or an update of Cloudflare's own script explains the change, correct the list in the next release. If nothing
explains it, follow [card-data-incident-plan.md](card-data-incident-plan.md) at once.

The check reads the pages as our server and Cloudflare send them. It does not see what a browser extension or a virus on
the payer's own device adds, nor code that shows itself to some visitors only. It is one layer: the policy above, the
checks before a release and the locks on the server are the others.

## Providers that touch card payments

| Provider | What it does for us | Its part | Our part |
| --- | --- | --- | --- |
| Airwallex | Card form, processing, saved cards, refunds, disputes | Everything that holds or sends card numbers | The page around the form, our API key, who can sign in to its dashboard |
| Cloudflare | Stands in front of the site: certificate, firewall, bot checks | Its network and the traffic passing through | Our settings, who can sign in |
| OVH | The server the website runs on | The building, the machine and its network | The system on it, its updates, its firewall and its keys |
| GitHub | Holds the website's code; runs the checks and the releases to the server | Its service and its runners | Who can change the code, the deploy key and the other secrets |

A new provider that can touch a payment page is added here before it is used, after a check of its PCI DSS standing.

Once a year, before the PCI form is signed, an Admin keeps these for each provider in Admin > Company documents, not here:

- the agreement in force, with the words in which the provider accepts its responsibility for card data;
- its current PCI DSS Attestation of Compliance, with its date and the service it covers;
- which requirements are the provider's and which are ours.

A provider whose document is missing, out of date or does not cover the service we use is written on the PCI form as it is,
never as checked.
