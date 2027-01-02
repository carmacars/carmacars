import 'server-only';
import { z } from 'zod';

// Typed server environment, matching web/.env.example. Read once, on first use, so a build
// without a value it does not need still works; a value that is needed and missing names itself.
const schema = z.object({
  APP_ENV: z.enum(['local', 'staging', 'production']).default('local'),
  DATA_BACKEND: z.enum(['local', 'supabase']).default('local'),
  NEXT_PUBLIC_APP_URL: z.string().url().default('http://localhost:3000'),
  DATABASE_URL: z.string().optional(),
  LOCAL_AUTH_SECRET: z.string().min(32).optional(),
  NEXT_PUBLIC_SUPABASE_URL: z.string().optional(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
  /** The project's JWT secret (legacy HS256 key, still accepted by the database API): Admin "view as" reads a renter's
   *  or owner's portal with a 5-minute token for that person, made on the server (src/server/view-as.ts). */
  SUPABASE_JWT_SECRET: z.string().optional(),
  NEXT_PUBLIC_VEHICLE_PHOTOS_URL: z.string().default('/_local/vehicle-public'),
  /** off: no widget, no check (only until the Turnstile widget exists; the database rate limits still apply) */
  TURNSTILE_PROVIDER: z.enum(['cloudflare', 'fake', 'off']).default('fake'),
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: z.string().default('1x00000000000000000000AA'),
  TURNSTILE_SECRET_KEY: z.string().default('1x0000000000000000000000000000000AA'),
  /** The card processor (src/integrations/payments/provider.ts). REQ-689: Airwallex only (the old processors are removed);
   *  off: no card payments (e-Transfer only); fake: local and tests. */
  PAYMENTS_PROVIDER: z.enum(['airwallex', 'off', 'fake']).default('fake'),
  /** REQ-741: Airwallex > Settings > Developer > API keys: the client id and the API key (docs/ops/airwallex-setup.md). Never in
   *  code. airwallex without both counts as off. */
  AIRWALLEX_CLIENT_ID: z.string().optional(),
  AIRWALLEX_API_KEY: z.string().optional(),
  /** REQ-741: Airwallex > Settings > Developer > Webhooks: the secret of the notification URL /api/webhooks/airwallex. */
  AIRWALLEX_WEBHOOK_SECRET: z.string().optional(),
  /** REQ-741: prod (live) or demo (the sandbox). */
  AIRWALLEX_ENV: z.enum(['prod', 'demo']).default('prod'),
  /** REQ-1552: PostGrid (postgrid.com > Print & Mail > Settings > API keys), which prints and mails the cheques for city tickets.
   *  The live key; unset: no cheque is ever sent. */
  POSTGRID_API_KEY: z.string().optional(),
  /** Signs links that act without a session (additional drivers' signing links, upload tickets, local storage links). */
  LINK_SIGNING_KEY: z.string().min(32).optional(),
  /** r2: S3 API with R2_* keys; r2-binding: the Worker's R2 bindings (signed links through /api/storage);
   *  supabase: Supabase Storage (for a Cloudflare account without R2) */
  STORAGE_PROVIDER: z.enum(['r2', 'r2-binding', 'supabase', 'local']).default('local'),
  R2_ACCOUNT_ID: z.string().optional(),
  R2_ACCESS_KEY_ID: z.string().optional(),
  R2_SECRET_ACCESS_KEY: z.string().optional(),
  R2_BUCKET_PREFIX: z.string().default('carmacars-local-'),
  MAPS_PROVIDER: z.enum(['google', 'fake']).default('fake'),
  GOOGLE_MAPS_API_KEY: z.string().optional(),
  // r48 O (3080): the local background remover (rembg's server, `rembg s`, in a container on the company server) for the
  // cutouts of the decorative sections; unset: no cutout is made and the sections keep their photos
  REMBG_URL: z.string().url().optional(),
  /** REQ-836 (Dec 7): the paid AI API (src/integrations/ai/api.ts): the site's only AI, for text, images and speech. Any provider with
   *  the OpenAI Chat Completions shape; without AI_API_BASE it is Cloudflare Workers AI on CLOUDFLARE_ACCOUNT_ID. Unset key: no API. */
  AI_API_KEY: z.string().optional(),
  /** REQ-931 (Dec 12): the Workers AI base is built from this account id. It was missing here, so env() dropped it, the
   *  API had no base on the live site and every AI feature quietly fell back to "not connected" from Dec 11 (train 4l). */
  CLOUDFLARE_ACCOUNT_ID: z.string().optional(),
  AI_API_BASE: z.string().optional(),
  AI_TEXT_MODEL: z.string().optional(),
  AI_VISION_MODEL: z.string().optional(),
  AI_STT_MODEL: z.string().optional(),
  /** another model's prices for the spend guard: "in,out" US$ per million tokens; speech US$ per minute */
  AI_TEXT_PRICE: z.string().optional(),
  AI_VISION_PRICE: z.string().optional(),
  AI_STT_PRICE: z.string().optional(),
  /** REQ-835: the server's own OCR (carmacars-ocr, tesseract): licence fronts, VINs and plates are read here before any model. */
  LOCAL_OCR_URL: z.string().optional(),
  /** r36 (2110): the Meta app's secret (checks the webhook's signature: Messenger, Instagram); unset: the Meta
   *  webhook answers nothing. REQ-1536: WhatsApp goes through Telnyx, its API key and the public key its webhooks are signed with */
  META_APP_SECRET: z.string().optional(),
  TELNYX_API_KEY: z.string().optional(),
  TELNYX_PUBLIC_KEY: z.string().optional(),
  /** r50 (5010): the calls in the site (townhall, interviews). livekit: the company's own LiveKit server (LIVEKIT_URL, the
   *  wss address of its media host; LIVEKIT_API_KEY and LIVEKIT_API_SECRET sign each person's short token and check its
   *  webhook); fake: no media, tiles and the data channel inside the browser (local and CI); off: the outside link only. */
  CALLS_PROVIDER: z.enum(['livekit', 'fake', 'off']).default('fake'),
  LIVEKIT_URL: z.string().optional(),
  LIVEKIT_API_KEY: z.string().optional(),
  LIVEKIT_API_SECRET: z.string().optional(),
  VIN_DECODER: z.enum(['vpic', 'fake']).default('fake'),
  /** REQ-836: AI is the paid API (AI_API_KEY); `fake` turns it off (tests, local work). Any other value means the API. */
  LLM_PROVIDER: z.string().default('fake'),
  PHOTO_PROVIDER: z.enum(['cloudflare', 'fake']).default('fake'),
  PHOTO_FAKE_MODE: z.enum(['ok', 'not_enabled']).default('ok'),
  PAYOUT_ENCRYPTION_KEY: z.string().min(32).optional(),
  /** The business phone line (migration 0085): quo sends texts through Quo's API with QUO_API_KEY (CarmaCars' own Quo
   *  account only); fake records them without sending (local work and tests). */
  /** RentalCover (Cover Genius) partner API (migration 1202): the Protection Plan's quote for a renter. The key is a Worker
   *  secret (GitHub secret RENTALCOVER_API_KEY); unset: no quote is asked and the plan keeps its table price. The base URL
   *  defaults to RentalCover's staging API; set RENTALCOVER_API_BASE to the production URL RentalCover gives. */
  RENTALCOVER_API_KEY: z.string().optional(),
  RENTALCOVER_API_BASE: z.string().url().default('https://api-staging.rentalcover.com'),
  /** REQ-1527 (8028): Verifik, which says whether an Ontario driver's licence is valid (GitHub secret VERIFIK_TOKEN). Unset: no licence
   *  is asked about and nothing waits for it. */
  VERIFIK_TOKEN: z.string().optional(),
  QUO_PROVIDER: z.enum(['quo', 'fake']).default('fake'),
  QUO_API_KEY: z.string().optional(),
  QUO_API_BASE: z.string().url().optional(),
  /** The signing secret of our Quo webhook (whsec_...), made by the deploy (scripts/deploy/quo.mjs) and kept in the vault. */
  QUO_WEBHOOK_SECRET: z.string().optional(),
  /** The site's outbound Call button (migration 0970): Twilio rings the staff member's own cell, then the customer, with the
   *  CarmaCars number as caller ID (a Twilio verified caller ID). The account SID and an API key (SID and secret) from the
   *  owner's Twilio account, saved as GitHub secrets; unset: the Call button opens Quo as before and says why.
   *  TWILIO_CALLER_ID: the number shown to the customer (unset: the CarmaCars number of Site settings). TWILIO_AUTH_TOKEN
   *  (required since r44): checks Twilio's request signature on every call webhook, fail closed. */
  TWILIO_ACCOUNT_SID: z.string().optional(),
  TWILIO_API_KEY: z.string().optional(),
  TWILIO_API_SECRET: z.string().optional(),
  TWILIO_CALLER_ID: z.string().optional(),
  TWILIO_AUTH_TOKEN: z.string().optional(),
  /** r44 (2790): calls in the browser. The TwiML App whose Voice URL is /api/webhooks/twilio/client. Optional: unset, the
   *  server finds or makes the app "CarmaCars browser calls" in the account itself (src/server/twilio-call.ts). */
  TWILIO_TWIML_APP_SID: z.string().optional(),
  /** REQ-844: Twilio push credentials (CR...) for the phone app: incoming calls ring the app (iOS VoIP push, Android
   *  FCM). Unset: the app places calls but incoming calls ring only the browsers. */
  TWILIO_PUSH_CREDENTIAL_IOS: z.string().optional(),
  TWILIO_PUSH_CREDENTIAL_ANDROID: z.string().optional(),
  /** The partner CRM link (migration 0147): gohighlevel calls GoHighLevel's API with each partner's own token (kept in the
   *  vault, pasted in Admin); fake answers from an in-memory stand-in (local work and tests). Unset: gohighlevel in
   *  production, fake elsewhere. */
  CRM_PROVIDER: z.enum(['gohighlevel', 'fake']).optional(),
  /** Sign-in by phone (migration 0091): the Standard Webhooks secret ("v1,whsec_...") of Supabase Auth's Send SMS hook,
   *  made by the deploy (scripts/deploy/supabase.sh smshook) and kept in the vault. Locally the stand-in's fixed secret. */
  AUTH_SMS_HOOK_SECRET: z.string().optional(),
  /** Sign-in with a provider (src/lib/auth/oauth.ts): a comma list of google, microsoft, apple, facebook. Unset: none
   *  (no buttons). Each needs its provider switched on in Supabase Auth first; locally the stand-in fakes them. */
  AUTH_OAUTH_PROVIDERS: z.string().default(''),
  /** The Google reviews sync (migration 0146): the OAuth client of the Google Cloud project that has the Business Profile
   *  APIs (a Web application client, redirect URI <site>/api/google/reviews/callback; also Search Console and the backups' Google Drive). Unset: Admin > Settings > Reviews
   *  says so and the rest of the review program works. The refresh token itself is in the vault, never here. */
  GOOGLE_REVIEWS_CLIENT_ID: z.string().optional(),
  GOOGLE_REVIEWS_CLIENT_SECRET: z.string().optional(),
  /** Interview calls on Google Meet (release 37, 2303): a Google Web application client for the Calendar API (redirect URI
   *  <site>/api/google/calendar/callback). Unset: the reviews client above is used. The refresh token is in the vault. */
  GOOGLE_CALENDAR_CLIENT_ID: z.string().optional(),
  GOOGLE_CALENDAR_CLIENT_SECRET: z.string().optional(),
  /** Apple Wallet passes for a confirmed booking (Release 22): the Pass Type ID certificate (PEM), its private key (PKCS#8 PEM,
   *  RSA), Apple's WWDR intermediate certificate (PEM), the Pass Type ID (pass.ca.carmacars.booking) and the Team ID. All five
   *  set: "Add to Apple Wallet" shows on the booking page; any missing: hidden, and Admin > Settings lists it under setup. */
  WALLET_PASS_CERT: z.string().optional(),
  WALLET_PASS_KEY: z.string().optional(),
  WALLET_WWDR_CERT: z.string().optional(),
  WALLET_PASS_TYPE_ID: z.string().optional(),
  WALLET_TEAM_ID: z.string().optional(),
  /** Google Wallet stamp card (queue 240): the issuer ID of the Google Wallet console, and a service account (its email and
   *  its RSA private key, PKCS#8 PEM) that is a user of that issuer. All three set: "Add to Google Wallet" shows on the
   *  loyalty card and the card updates when a trip is stamped; any missing: hidden. */
  /** REQ-1122: Apple Pay and Google Pay in the app's Airwallex card sheet. APPLE_PAY_MERCHANT_ID: the Apple Pay merchant ID
   *  (merchant.ca.carmacars, registered in the Apple Developer account, its processing certificate uploaded to Airwallex);
   *  the app build carries the same ID (APP_APPLE_PAY_MERCHANT). GOOGLE_PAY_IN_APP=on once Google approved the app for
   *  Google Pay with Airwallex as the gateway. Unset: the sheet offers the card only. */
  APPLE_PAY_MERCHANT_ID: z.string().optional(),
  GOOGLE_PAY_IN_APP: z.enum(['on', 'off']).optional(),
  GOOGLE_WALLET_ISSUER_ID: z.string().optional(),
  GOOGLE_WALLET_SA_EMAIL: z.string().optional(),
  GOOGLE_WALLET_SA_KEY: z.string().optional(),
  /** Phone and browser alerts (migration 0300): the VAPID key pair, URL-safe base64 (the public key the 65-byte P-256
   *  point, the private key its 32-byte d), from the vault secrets deploy_vapid_public_key and deploy_vapid_private_key.
   *  Both set and well formed: the alerts cards show and the push job sends. Otherwise alerts are off and hidden. */
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  /** Who the push services may contact about our pushes (a mailto: or https: URL). Unset: the site's address. */
  VAPID_SUBJECT: z.string().optional(),
  /** fake: alerts on without keys, with a key pair made in memory and pushes recorded as sent (local work and tests;
   *  never in production). Unset: alerts only with the VAPID keys. */
  PUSH_PROVIDER: z.enum(['fake']).optional(),
  /** The store app's alerts (migration 0390): the Firebase project's service account, its JSON as downloaded (or that
   *  JSON in base64), from the vault secret deploy_fcm_service_account. Unset: the app's alerts card is hidden and app
   *  devices are not sent to (browser alerts are unaffected). */
  FCM_SERVICE_ACCOUNT: z.string().optional(),
  /** The universal links file (/.well-known/apple-app-site-association, 0390): the Apple Developer Team ID (10
   *  characters), the GitHub repository variable APP_APPLE_TEAM_ID. Unset: the file answers 404. */
  APP_APPLE_TEAM_ID: z.string().optional(),
  /** The app links file (/.well-known/assetlinks.json, 0390): the SHA-256 fingerprints of the app's signing keys (Play
   *  Console, App integrity: the app signing key, and the upload key), comma separated; the repository variable
   *  APP_ANDROID_CERT_SHA256. Unset: the file answers 404. */
  APP_ANDROID_CERT_SHA256: z.string().optional()
});

export type ServerEnv = z.infer<typeof schema>;
let cached: ServerEnv | undefined;

export function env(): ServerEnv {
  if (cached) return cached;
  // an empty value (KEY= in an env file) counts as not set
  const e = schema.parse(Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== '')));
  if (e.APP_ENV === 'production') {
    if (e.DATA_BACKEND !== 'supabase') throw new Error('Production runs on Supabase (DATA_BACKEND=supabase).');
    if (e.TURNSTILE_PROVIDER === 'fake') throw new Error('Production checks public forms with Cloudflare Turnstile (or has it off), never the fake.');
    if (e.PAYMENTS_PROVIDER !== 'airwallex' && e.PAYMENTS_PROVIDER !== 'off') throw new Error('Production takes card payments through Airwallex, or has cards off (PAYMENTS_PROVIDER=airwallex|off), never the fake.');
    if (!e.LINK_SIGNING_KEY) throw new Error('Production needs LINK_SIGNING_KEY.');
  }
  cached = e;
  return e;
}

export function required<K extends keyof ServerEnv>(key: K): NonNullable<ServerEnv[K]> {
  const v = env()[key];
  if (v === undefined || v === null || v === '') throw new Error(`Missing environment variable ${String(key)} (see web/.env.example)`);
  return v as NonNullable<ServerEnv[K]>;
}
