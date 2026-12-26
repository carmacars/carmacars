# Brand setup matrix (REQ-1183)

Date: Dec 18 2026. Rule: a cell is filled only from a check. "UNCHECKED" means the check needs Chrome or the live host, which this session could not reach (Claude in Chrome offline; carmacars.ca blocked by the session proxy). "n/a" means the task does not apply. No cell is guessed.

Known from repo and memory (not rechecked live today):
| Brand | GSC + sitemap | Bing | IndexNow | ChatGPT hub | Google profile | Email, SES, DKIM/SPF/DMARC | Notifications | Social + auto-post | WhatsApp | llms.txt | Status, backups |
|---|---|---|---|---|---|---|---|---|---|---|---|
| CarmaCars | GSC owner step; settings google_site_verification empty | bing_site_verification empty: NOT DONE | indexnow_key set in settings; submit job unchecked | claimed and verified, no photos (Dec 26) | verified (Dec 26), fields unchecked | live (SES, aliases) | built | Instagram, TikTok set; auto-post after approval | on contact page | exists (web/src/app/llms.txt) | backups via GitHub, R2 |
| CleanGuys, BuyBack, Boook, Ajar, Zillions, AdRunners, TokenRocket, PiggyBank | UNCHECKED | UNCHECKED | UNCHECKED | NOT DONE (REQ-1170) | CleanGuys yes; others n/a unless a place | SES prod approved, desk forwarding live for boook, zillions, cleanguys, ajar (memory, Dec 7); rest UNCHECKED | UNCHECKED | UNCHECKED | UNCHECKED | UNCHECKED | crawler watch ported (REQ-074) |

Next: when Chrome is online, run the UNCHECKED cells per brand in the Almash profile, then fill this table from what each page shows. adrunners.ca was lost (memory Dec 7), so its row waits on the new domain.

Seen Dec 26: Zillions has a verified Google Business Profile.
