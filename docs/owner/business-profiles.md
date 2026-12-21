# Business profile data cards (REQ-1170 ChatGPT Business Hub, REQ-1199 Google Business Profile)

One card per business. The same facts go into the ChatGPT Business Hub form, the Google Business Profile and the site JSON-LD, so name, address and phone match everywhere. No plates, VINs or staff names. No personal names. Source for CarmaCars: Admin site settings read Dec 18 2026 (connector get_settings site). Fields marked UNKNOWN are not in the settings: do not invent them.

## CarmaCars (CarmaCars Chrome, account rent@carmacars.ca)
| Field | Value |
|---|---|
| Name | CarmaCars |
| Primary category | Car rental agency (settings holds only this one; add "Car rental" only if the form lists it as a separate category) |
| Phone | 289-312-5991 (+12893125991) |
| Website | https://carmacars.ca |
| Public email | contact@carmacars.ca |
| Street address | 1571 The Queensway, Unit D, Toronto, ON M8Z 1T8 (live in Admin site settings since the Dec 18 deploy, REQ-1210). Postal code from four public listings of the building; Canada Post lookup not checked. Lat/lng 43.617646, -79.540015 (a map-image centre, approximate: let Google place the pin from the address) |
| Mailing address | 1571 The Queensway, Unit D, Toronto, ON M8Z 1T8 (REQ-1210 moved it from Dundas St W; the Google verification postcard comes here; REQ-228: register with no street address if Google insists) |
| Service area | Toronto, Ontario; delivery area text "All of Ontario"; airport delivery Pearson and Billy Bishop |
| Hours | Open 24 hours |
| Reply promise | within 2 hours |
| Description | settings business_description (about 700 characters, fits the 750 limit) |
| Social | instagram.com/carmacars.ca, tiktok.com/@carmacars.ca; WhatsApp 289-312-5991 |
| Services and products | UNKNOWN in settings: read Admin > Settings > classes and coverage before filling; list car classes only |
| Photos, logo, cover | logo_light/dark and og image keys are empty in settings; use /mnt/project-files/brand-assets and cutouts; no plates |
| Review link | google_review_link is empty, google_place_id is empty: after the profile exists, paste the link in Admin > Settings |
| Verification | ChatGPT hub: TXT record in Cloudflare then a Persona ID check (his). Google: mailing-address code (his) |

Site-side gaps found in settings: google_site_verification, bing_site_verification and google_verification_file are all empty. Cross-check with REQ-1182 and 1183 before claiming Search Console is verified.

## Almash brands (Almash Chrome, account info@almash.ca)
Rule (REQ-1199 note): a Google profile only for a brand with a place or service area. Hub listing: every brand with a public site. Address, hours and phone per brand are UNKNOWN here and not in this repo. Fill from each brand's Admin settings, never from memory.
| Brand | Hub listing | Google profile |
|---|---|---|
| CleanGuys | yes | yes (service area Ontario within 100 km, no street address shown if service-area only) |
| BuyBack | yes | decide with Abbas: a buyer with a service area only if it meets customers |
| Boook, Ajar | yes | no unless it has a place |
| Zillions, AdRunners | yes | no unless it has a place |
| TokenRocket, PiggyBank | yes | no (crypto, no place) |
| Almash (the company site) | yes | no |
Two businesses must not share one address when one is service-area only.
