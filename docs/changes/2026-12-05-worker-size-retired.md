# Worker size gate loosened (Dec 5)

The site runs on the company's server (Node entry, REQ-164); no Cloudflare Worker is deployed. The Worker bundle budget in web/scripts/worker-size.mjs goes from 58 to 70 MiB (train 2 measured 64.4, Cloudflare's own limit is 64) and the workerd smoke step in ci.yml is off. The owner chose this on a decision card on Dec 5. The size check stays to catch runaway growth.

## Guides
No guide change: CI configuration only, no screen changes.
