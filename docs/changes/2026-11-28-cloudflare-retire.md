# 2026-11-28: retire the Cloudflare Worker and the Workers Paid plan (REQ-164)

Owner, Nov 28: "If the server switch is complete to our own server, then make sure the previous server with Cloudflare
has been deassembled and that the subscription has been terminated."

The site has run on the company server since Nov 27 (deploy-vps.yml, `WEB_LIVE_ON=vps`, Cloudflare DNS and free proxy in
front). Until this change the CI deploy (ci.yml, job deploy) still built the main Worker `carmacars-prod` and deployed it as
a standby (no custom domains, no cron) with its secrets, and created its KV, R2 and D1 resources. Admin > Settings > Usage
shows this month's Worker CPU at about 1000% of the Workers Paid allowance (about US$102 over): that CPU was spent while the
Worker served the site (Nov 1 to Nov 27); a standby with no domain, no route, no cron and `workers_dev: false` gets no
traffic.

## 1. What changed in the repo

- `.github/workflows/ci.yml`, job deploy: when `WEB_LIVE_ON=vps` (read by the step "Where the site is live"), these steps
  are skipped: "Cloudflare token, page cache and file storage..." (`cloudflare.sh token resources subdomain turnstile dns
  images`), "Build the Worker" and "Deploy the Worker (with its secrets)". A new step "The Worker is retired
  (WEB_LIVE_ON=vps)" sets `STORAGE_PROVIDER=supabase` and the photos address (the same values deploy-vps.yml gives the
  server), so the photos step uses Supabase Storage and never writes to R2. Migrations, seed, Quo, owner steps, the self
  check of the live site and the staff alert run as before. With the Worker still live (`WEB_LIVE_ON=worker`, staging)
  nothing changes.
- deploy-vps.yml is unchanged: it still deploys the free inbound email forwarder (`infra/cloudflare/email-forwarder`).
- Test: `web/src/lib/platform/cloudflare-retire.test.ts` (in `npm run test:unit`) checks the gates and that the forwarder
  has no binding, route or cron.
- The VPS build (`HOSTING_TARGET=node`) has no runtime dependency on a Worker binding: `src/lib/platform/runtime.ts`
  `cloudflareEnv` returns null on Node and never loads the Cloudflare context (tested in `runtime.test.ts`, "never asked
  for on Node"); `storageProviderFor` refuses `r2-binding` on Node; the server runs `STORAGE_PROVIDER=supabase`.

## 2. Inventory

Keep: free and still used. Move: paid or used, with its replacement. Delete: unused once the Worker is gone. "Exists" says
whether the deploy scripts create it in production; this session has no Cloudflare token, so each is checked by name in
the deletion steps below.

| Cloudflare piece | Created or used by | Used by the live VPS site? | Cost | Decision |
|---|---|---|---|---|
| Worker `carmacars-prod` (OpenNext build, its secrets, static assets) | ci.yml deploy (until this change), `web/wrangler.jsonc` | No. Since the switch it has no custom domain, route or cron (`cf-site.sh switch`) | Workers Paid (US$5 a month plus CPU and requests) | Delete |
| Its custom domains `carmacars.ca`, `www` and zone routes | `wrangler.jsonc` routes; removed by `cf-site.sh switch` | No (A records proxied to the server) | 0 | Delete (check none is left) |
| Its cron trigger `* * * * *` | `wrangler.jsonc` triggers; removed at the switch | No: the server's own minute tick (`CRON_ENABLED=1`) | Worker CPU | Delete (already off) |
| Durable Object `DOQueueHandler` (`NEXT_CACHE_DO_QUEUE`) | `wrangler.jsonc` | No: Next.js cache on the server's disk | Workers Paid | Delete (goes with the Worker) |
| KV namespace `carmacars-prod-cache` (OpenNext page cache and tags) | `cloudflare.sh resources` (cache=kv, the production default) | No | Free tier | Delete |
| D1 database `carmacars-prod-tag-cache` | `cloudflare.sh resources`, only with `CACHE_ON_R2=yes` | No | Free tier | Delete if it exists |
| R2 buckets `carmacars-prod-opennext-cache`, `-vehicle-public`, `-vehicle-originals`, `-documents`, `-identity`, `-condition-photos`, `-agreements` | `cloudflare.sh resources`, only with `CACHE_ON_R2=yes` or `FILES_ON_R2=yes` (never set: docs/hosting/off-cloudflare.md 5.6) | No: files are in Supabase Storage on the server | Free under 10 GB | Delete if they exist and are empty or hold only the stand-in photos; any other object is copied to Supabase Storage first (move) |
| Rate limit binding `CRAWL_RL` | `wrangler.jsonc` | No: a counter in the Node entry | 0 | Delete (goes with the Worker) |
| Email Service binding `EMAIL` (sending) | `email-binding.sh`, `CF_EMAIL_BINDING` | No: on Node `emailBinding` is null and the outbox sends through Amazon SES, then Resend | 0 | Delete (goes with the Worker); leave the variable unset |
| Worker `carmacars-staging` and its `carmacars-staging-*` resources | ci.yml with environment staging (needs `STAGING_READY`) | No | Workers Paid | Delete if it exists |
| workers.dev subdomain of the account | `cloudflare.sh subdomain` | No | 0 | Keep (free; the forwarder deploy needs it) |
| Worker `carmacars-email-forwarder` | deploy-vps.yml (`web-vps.sh forwarder`) | Yes: Email Routing hands inbound mail to it, it posts to `/api/inbound/email` | Free plan (100,000 requests a day) | Keep |
| Email Routing on `in.carmacars.ca` and its rules | dashboard, `web-vps.sh email` | Yes (Turo emails, questions) | 0 | Keep; every rule must name the forwarder, not `carmacars-prod`, before the Worker is deleted |
| DNS zone and proxy (orange cloud), Origin CA certificate, SSL Full (strict) | `cf-site.sh prepare`, `switch` | Yes | 0 | Keep |
| Turnstile widget `carmacars.ca` | `cloudflare.sh turnstile`; deploy-vps reads its keys | Yes (public forms) | 0 | Keep |
| Images transformations on the zone (`/cdn-cgi/image/...`) | `cloudflare.sh images`, `src/integrations/photos/cloudflare.ts` `urlFormatFetch` | Yes: the listing cut-out and HEIC to JPEG; the rest is local (`photos/local.ts`) | Free up to 5,000 unique a month; not part of Workers Paid | Keep |
| Workers AI over its REST API (`WORKERS_AI_API_TOKEN`) | deploy-vps.yml (`workers-ai-cred.mjs`), `runtime.ts` `restAi`, the AI chain | Yes: first link of the chain, then the server's local models, then Gemini | Free: 10,000 neurons a day on the free plan; the usage guard stops at the included neurons (migration 0133, `hard_stop`), and the free plan refuses above it instead of billing | Keep (see below) |
| Account analytics (GraphQL) for the usage figures | usage.yml, `src/features/usage/cloudflare.ts` | Yes (Admin > Settings > Usage) | 0 | Keep |
| Workers Observability logs, `worker-tail.yml`, `worker-rollback.yml`, `cf-logs.yml` | GitHub workflows | No (logs of the main Worker only) | 0 | Delete the workflows after the Worker is deleted (repo change, owner yes) |
| Workers Paid subscription | Cloudflare billing | No | US$5 a month plus overage | Cancel |

Workers AI stays. It is not a Workers Paid feature: after the plan is cancelled it keeps its free 10,000 neurons a day and
refuses calls above them, which the chain already passes to the server's local model (`src/integrations/ai/chain.ts`,
reason `quota`). Moving every call to the local model now would replace the 70B and 8B Llama models with Qwen2.5 3B for
listing copy, chat and the staff assistant, at no saving. An Admin who wants the local model first can set a feature's
route to `local_first` or `local_only` in Admin > Settings > Usage (the existing setting).

## 3. Deletion steps (run only after the owner says yes)

Before any deletion:

1. Run deploy-vps.yml with action `test` and read the step "Inbound email rules and Worker cron (read)": every Email
   Routing rule and the catch-all must send to `carmacars-email-forwarder`, and the cron of `carmacars-prod` must be `[]`.
   If a rule still names `carmacars-prod`, run deploy-vps.yml with `email: forwarder` first.
2. Check the live site, sign-in, a booking form, an inbound test email and a listing photo upload once more.

Note: once `carmacars-prod` is deleted, deploy-vps.yml action `rollback` (DNS back to the Worker) no longer works; the way
back is `rollback-image` (the server's previous image).

With wrangler (an API token with Workers Scripts Edit, Workers KV Edit, D1 Edit, R2 Edit; `CLOUDFLARE_ACCOUNT_ID` set):

```
npx wrangler deployments list --name carmacars-prod          # last check: the Worker exists
npx wrangler delete carmacars-prod                            # the Worker, its Durable Object, secrets and assets
npx wrangler delete carmacars-staging                         # only if it exists
npx wrangler kv namespace list                                # find carmacars-prod-cache (and carmacars-staging-cache)
npx wrangler kv namespace delete --namespace-id <id of carmacars-prod-cache>
npx wrangler d1 list                                          # carmacars-prod-tag-cache, only if listed
npx wrangler d1 delete carmacars-prod-tag-cache
npx wrangler r2 bucket list                                   # only the carmacars-prod-* and carmacars-staging-* buckets
npx wrangler r2 bucket info carmacars-prod-<name>             # per bucket: object count and size (contents: dashboard, Objects)
npx wrangler r2 bucket delete carmacars-prod-<name>           # per bucket, once it is empty (empty it in the dashboard)
```

A bucket that holds anything other than the stand-in photos is not deleted: its files are copied to the matching Supabase
Storage bucket first. Any R2 bucket with another name (the server's backups) is never touched.

Or in the dashboard (dash.cloudflare.com, the CarmaCars account):

1. Workers & Pages > `carmacars-prod` > Settings > Domains & Routes: confirm empty. Then Settings > Delete (type the name).
2. Same for `carmacars-staging` if listed. Leave `carmacars-email-forwarder`.
3. Storage & Databases > KV: `carmacars-prod-cache` > Delete. D1: `carmacars-prod-tag-cache` > Delete (if listed).
4. R2 Object Storage: each `carmacars-prod-*` bucket > Objects (check as above) > Settings > Delete bucket.

Then the repo (one hotfix): remove `worker-rollback.yml`, `worker-tail.yml`, `cf-logs.yml` and `web/scripts/cf-errors.mjs`.

## 4. Cancel Workers Paid (the owner's click)

After the deletions: dash.cloudflare.com > the CarmaCars account > Manage Account > Billing > Subscriptions > Workers
Paid > Cancel subscription (or Workers & Pages > Plans > Workers Paid > Downgrade to Free). The plan ends at the end of the
billing period; this month's overage is still billed. The forwarder, Email Routing, Turnstile, DNS, Images and Workers AI
keep working on the free plan.

Done when (REQ-164): the next Cloudflare bill has no Workers line and no overage.

## Guides

No guide change: no portal screen changes; this is the deploy pipeline and a hosting clean-up.

## 4. Done (Nov 28, owner yes at 16:15)
- deploy-vps.yml action test (run 46191269774): Email Routing on the zone is off and has no rule naming `carmacars-prod`; its cron and custom domains were empty.
- Deleted in the dashboard: Worker `carmacars-prod` (its only dependent was its own service binding), KV `carmacars-prod-cache`. No D1 database existed. No `carmacars-prod-*` R2 bucket existed; the one bucket, `carmacars-backups`, holds the server's backups and stays (R2 Paid, storage only).
- Billing > Subscriptions: Workers Paid cancelled; it runs to Dec 21, 2026, then the account is on Workers Free (the email forwarder and Workers AI's free neurons keep working).
- Removed from the repo: worker-rollback.yml, worker-tail.yml, cf-logs.yml, web/scripts/cf-errors.mjs, and the two Worker steps of verify.yml. deploy-vps.yml action `rollback` no longer has a Worker to go back to; use `rollback-image`.
