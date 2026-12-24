# Owner setup guide: one paste and one click per step (REQ-112)

For the owner. Each step has the same shape: **Open** (where), **Copy** (what), **Paste** (where), **Click** (the one
button), **Check** (what proves it worked). No step needs code. Never paste a value into a chat, an email or a document
(`docs/setup.md`): paste it only into the box named in the step.

Two ways to paste a GitHub secret. Pick one and use it for every secret below:

- **Page:** GitHub > the repository > **Settings** > **Secrets and variables** > **Actions** > **New repository secret**
  (or **Variables** > **New repository variable** for a variable). Paste the name, paste the value, click **Add secret**.
- **Terminal:** `gh secret set NAME` (or `gh variable set NAME`) asks for the value: paste it, press Enter.

The deploy then lists what is still waiting: every production deploy ends with the note "owner steps (N waiting)"
(`scripts/deploy/owner-steps.sh`); Admin > Settings also shows the same list.

## A. Once, at the start

### A1. The secrets key (SOPS), optional: without it each secret is pasted on its own
- Open: a terminal on your computer. Run `brew install sops age`.
- Copy: nothing. Make a plain file `~/deploy-secrets.yaml` with one `NAME: value` line per deploy secret (names in
  `docs/runbooks/sops-secrets.md`).
- Paste: nothing more. Click: run `scripts/secrets/sops-init.sh ~/deploy-secrets.yaml` (one command).
- Check: it prints that `.sops.yaml` names your key and sets `SOPS_AGE_KEY` for you. Commit the two files it names.
  Keep the copy of `~/.config/sops/age/keys.txt` in your password manager.

### A2. CI on our own server
- Open: GitHub > the repository > **Settings** > **Actions** > **Runners** > **New self-hosted runner** (Linux).
- Copy: the token shown (it lasts one hour).
- Paste: on the CI machine, `sudo infra/vps/scripts/install-ci-runner.sh <token>`. Click: **Enter**, then add the variables
  `CI_RUNNER` and `OPS_RUNNER`, both `carma-ci` (**New repository variable**).
- Check: the next run's jobs start on `carma-ci-1` (`docs/runbooks/ci-runner.md`).

### A3. AI review of red runs
- Open: a terminal on your computer. Run `claude setup-token`.
- Copy: the token it prints.
- Paste: GitHub secret `CLAUDE_CODE_OAUTH_TOKEN`. Click: **Add secret**.
- Check: the next release run shows the AI review job running, not skipped.

### A4. The site's AI
- Open: Cloudflare dashboard > My Profile > API Tokens > **Create Token** (Workers AI template).
- Copy: the token.
- Paste: GitHub secret `AI_API_KEY`. Click: **Add secret**.
- Check: after the next deploy, the vps-ops `ai-check` run says the key is set and a test call answers.

### A5. The role agents
- Open: the Anthropic Console organisation linked to the Claude plan > API keys > **Create Key**.
- Copy: the key.
- Paste: GitHub secret `CARMA_ANTHROPIC_KEY`. Click: **Add secret**.
- Check: after the next deploy, the agents workflow action `status` says the key is set.

## B. Sign-in and search

### B1. Google sign-in client secret
- Open: Google Cloud console > APIs and Services > Credentials > the OAuth client used for sign-in.
- Copy: **Client secret**.
- Paste: GitHub secret `AUTH_GOOGLE_CLIENT_SECRET`. Click: **Add secret**.
- Check: after the next deploy, sign in with Google on the live site.

### B2. Google reviews and Search Console client
- Open: Google Cloud console > Credentials > the Web application OAuth client.
- Copy: **Client ID** and **Client secret**. In the same client add the two redirect addresses
  `https://carmacars.ca/api/google/reviews/callback` and `https://carmacars.ca/api/google/search-console/callback`, then
  enable "Google Search Console API" in the project.
- Paste: GitHub secrets `GOOGLE_REVIEWS_CLIENT_ID` and `GOOGLE_REVIEWS_CLIENT_SECRET`. Click: **Add secret** twice.
- Then: Admin > Marketing > SEO > **Connect Google Search Console** (one click, with the Google account that owns the site).
- Check: the SEO page shows "Connected".

### B3. After a release that changes the programmatic pages: Validate fix
- Open: Search Console > Indexing > Pages > "Crawled - currently not indexed". Click: **Validate fix**. (Google has no
  button API: this one click cannot be done by a workflow. See `docs/runbooks/release.md`, step 6.)

## C. Money and messages

### C1. Card payments (Airwallex)
- Follow `docs/ops/airwallex-setup.md` (keys, webhook and the connector check `airwallex_account`).

### C2. Quo (calls and texts)
- Open: Quo > Settings > API. Copy: the API key. Paste: GitHub secret `QUO_API_KEY` (the CarmaCars workspace only).
  Click: **Add secret**. Then Quo > Settings > Billing > **Add credits** and turn on auto-recharge (texts are refused until
  credits exist).
- Check: the next deploy creates the webhook by itself; Admin > Settings > **Calls** > **Run test call**.

### C3. Twilio (browser phone and staff lines)
- Open: Twilio console. Copy: Account SID, Auth Token, an API Key SID and its secret, the caller ID, and the TwiML App SID
  if you have one (optional).
- Paste: GitHub secrets `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_API_KEY`, `TWILIO_API_SECRET`,
  `TWILIO_CALLER_ID`, and `TWILIO_TWIML_APP_SID`. Click: **Add secret** each.
- Check: Admin > Settings > **Calls** > **Run test call**.

### C4. Email through Cloudflare, and Amazon SES
- Cloudflare (set once): Cloudflare > Compute (Workers) > Email Service > enable, add `carmacars.ca` and the DNS records
  it shows. Paste: GitHub variable `CF_EMAIL_BINDING` = `1`. Click: **Add variable**, then deploy.
- SES: AWS console > Amazon SES (Canada Central) > Account dashboard > **Request production access** (one click). Copy the
  access key id and secret of the sending user. Paste: GitHub secrets `AWS_SES_ACCESS_KEY_ID`, `AWS_SES_SECRET_ACCESS_KEY`.
  After AWS says yes: Admin > Settings > Program settings: raise `email_ses_daily_max`, turn `email_production_ready` on.
- Check: Admin > Settings > Usage shows the emails counting up.

## D. Optional features that wait for a value

| Feature | Open | Copy | Paste | Click |
| --- | --- | --- | --- | --- |
| Post ads to Facebook and Instagram | Meta Business Suite > Settings > System users | The Page access token, the Page id and Instagram account id | Admin > Settings > **Meta publishing** | Turn on |
| RentalCover quotes | RentalCover partner dashboard | The API key; the production URL when given | GitHub secret `RENTALCOVER_API_KEY`; variable `RENTALCOVER_API_BASE` | Add |
| RentalCover affiliate link | The affiliate dashboard | The tracking link (and ID if it has `{id}`) | Admin > Settings > **Coverage affiliate** | Turn on |
| Partner CRM (GoHighLevel) | GoHighLevel > Private Integrations | The Private Integration token (renew every 90 days) | Admin > Partners > the partner > **CRM** | Save |
| Add to Apple Wallet | Apple Developer > Identifiers | Pass certificate, key, WWDR certificate, Pass Type ID, Team ID | The server's vault (the step text in the deploy note names each entry) | Save |
| WhatsApp | Meta developer > WhatsApp | The access token | GitHub secret `WHATSAPP_TOKEN` | Add |
| Meta webhooks | Meta developer > App settings | The app secret | GitHub secret `META_APP_SECRET` | Add |
| Maps and address autofill | Google Cloud > Credentials | The Maps API key | GitHub secret `GOOGLE_MAPS_API_KEY` | Add |
| Turo bounce reader | Google Apps Script of the rent mailbox | The updated `scripts/turo-gmail.gs` | The script editor | **Run** `setup` once |

## E. Publishing the app (each is one paste and one click inside `docs/apps/native-publish.md`)

| Step | Open | Copy | Paste | Click |
| --- | --- | --- | --- | --- |
| Apple team | developer.apple.com > Membership | Team ID | GitHub variable `APP_APPLE_TEAM_ID` | Add |
| Apple build key | App Store Connect > Users and Access > Integrations > Team Keys | Key ID, Issuer ID, the `.p8` text | Secrets `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8` | Add |
| Firebase iOS and Android | Firebase > Project settings | The two config files as base64 (`base64 -i file | pbcopy`) | Secrets `FIREBASE_IOS_PLIST_B64`, `FIREBASE_ANDROID_JSON_B64` | Add |
| Android upload key | Terminal: the `keytool` line in step 5 | The base64 of the file and its password | Secrets `ANDROID_UPLOAD_KEYSTORE_B64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` | Add |
| Android certificate | Play Console > App integrity | The two SHA-256 fingerprints | GitHub variable `APP_ANDROID_CERT_SHA256` | Add |
| Store links | The live store pages | The two store addresses | Admin > Settings > The CarmaCars app: `app_store_url`, `play_store_url` | Save |

## F. Not a paste: a decision the owner takes

- The shareholder agreement blanks (`docs/source/shareholder_agreement_draft.md`).
- Whether to move to Twilio only (`docs/finance/phone-cost-comparison.md`).

## Rule for the next owner step

Any feature that needs a value from you ships with its row in this guide and in `public.server_owner_steps()`, in the
form above. If a step needs more than one paste and one click, the step is not finished: fix the step, not the guide.
