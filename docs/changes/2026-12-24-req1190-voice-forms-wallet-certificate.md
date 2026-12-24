# REQ-1179, 1180, 1190, 1191: Fill by voice on every long form, the Wallet certificate, guides (Dec 24)

- REQ-1190: Fill by voice (website and app) on a rental added by hand, tolls and tickets, the general, owner and partner invoice builders and the expense form, as on the offer. Plain code (`web/src/features/dictation/extract-forms.ts`); each find is reviewed first and nothing is saved by speaking. An invoice gets only the finds, never the spoken words. Fixed: Chrome gives the words in pieces, and only the last piece was read.
- REQ-1179: `apps-native.yml` platform `wallet-cert`: the Pass Type ID certificate through the App Store Connect API, kept in the vault. Run it again to renew (it does nothing while 45 days are left).
- REQ-1179, 1191: `web-vps.sh envfile` left out any value of several lines, so the Wallet certificate and Apple's push key would never have reached the server. PEM values are now written on one line. `deploy-vps.yml` passes APNS_KEY_P8 and APNS_KEY_ID.
- REQ-1180, 613: the tracker alert and sales lead reply emails showed our phone number in the help line. Removed for every email marked noContact.
- REQ-1180, app: the tracker alerts' link opens My trackers (it said "This page has moved"), and Admin's Fleet tracking > Customers has its Free it button.
- "60 dollars a day" is a daily rate: times the days said or between the dates, never the total.
- Migration 7551: guides and one academy lesson (Fill a form by voice) in three sections.

## Guides
`renter/wallet-lock-screen-and-your-own-tracker`, `owner/your-car-on-your-iphone`, `admin/fill-a-form-by-voice-and-passes-for-your-phone`, `va/fill-a-form-by-voice-and-passes-for-your-phone`

## For Staff
- Fill by voice is now on added rentals, invoices and expenses too: say it, check what was heard, press Fill the form.

## For Admin
- Fill by voice is now on added rentals, tolls and tickets, all invoices and expenses: say it, check what was heard, press Fill the form.
