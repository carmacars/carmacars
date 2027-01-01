// Security headers and the content security policy, shared by the Worker entry
// (custom-worker.ts) and the local production server (scripts/serve.mjs).
// Script files load only from this origin (and Turnstile's), and an inline script runs only with
// the per-response nonce. No inline script runs without the nonce.

export function newNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

// Browser uploads straight to R2.
const R2_UPLOADS = 'https://*.r2.cloudflarestorage.com';
// REQ-689 (Dec 2026): the old card processors are off every live payment path, so their scripts and
// frames are no longer allowed.
// REQ-741: Airwallex (the card processor since Dec 2026). Airwallex.js loads from static.airwallex.com and runs its Drop-in
// (card, Apple Pay, Google Pay) in frames from checkout.airwallex.com; the sandbox hosts for a demo key. The browser never
// calls api.airwallex.com with our key (our server does).
const AIRWALLEX = 'https://static.airwallex.com https://checkout.airwallex.com https://static-demo.airwallex.com https://checkout-demo.airwallex.com';
// Dec 22 2026: Airwallex.js (v3.0.0, read from the live bundle) also posts its logs to o11y.airwallex.com and its device
// risk check to bluewhale.airwallex.com from our page; both were blocked (a local Chromium run under this policy showed
// each as a violation). The Apple Pay script (SRI-pinned by Airwallex.js) loads from applepay.cdn-apple.com; blocked, the
// Drop-in turns Apple Pay off. On Chrome and Edge that script shows its scan-with-your-iPhone window in a frame of the same host
// (REQ-1514, Dec 31 2026: a renter's Apple Pay was blocked by frame-src).
const AIRWALLEX_PAGE_CONNECT = 'https://o11y.airwallex.com https://bluewhale.airwallex.com';
const APPLE_PAY_JS = 'https://applepay.cdn-apple.com';

export interface CspOptions {
  turnstile?: boolean;
  /** Extra origins images may come from (the vehicle photo bucket). */
  imgOrigins?: string[];
  /** Extra origins the browser may call (Supabase). */
  connectOrigins?: string[];
  /** Add upgrade-insecure-requests (on for https; off for the local http server). */
  upgrade?: boolean;
  /** Who may frame the page: 'none' unless the page is embeddable (the partner widget, 0147). */
  frameAncestors?: string;
  /** r44 (2790): calls in the browser on the staff and Admin portals (Twilio's Voice SDK, self-hosted): its signalling
   *  (wss), its call quality reports and its ring sounds. The pages in voicePage only. */
  voice?: boolean;
  /** r50 (5010): the company's media server for the calls in the site (LiveKit: its signalling wss and its API), on the
   *  staff, Admin and candidate call pages only (callPage). The audio and video are WebRTC, which the policy does not cover. */
  calls?: string[];
}

/** The pages with a call in the site (r50, 5010): the staff and Admin portals (and the sign-in page, see voicePage), a
 *  candidate's interview call, and an owner lead's call page (REQ-787, 6040: /meet/<token>). */
export function callPage(path: string): boolean {
  return voicePage(path) || /^\/call\//.test(path) || /^\/meet\//.test(path);
}

/** The origins of the media server's URL (wss://meet.example.ca -> wss and https of that host); none when unset or not secure. */
export function mediaOrigins(url: string | undefined | null): string[] {
  const m = /^(wss|https):\/\/([a-z0-9.-]+(?::\d+)?)(\/|$)/i.exec(url ?? '');
  return m ? [`wss://${m[2]!.toLowerCase()}`, `https://${m[2]!.toLowerCase()}`] : [];
}

// Twilio's Voice SDK: signalling on wss://*.twilio.com (voice-js and the regional chunderw hosts), call insights on
// eventgw, the ringing and dial tones on sdk.twilio.com. The audio itself is WebRTC media, which the policy does not cover.
/** 5680 (REQ-676): the Live map's street tiles (OpenFreeMap, OpenStreetMap data). */
const OSM_TILES = 'https://tiles.openfreemap.org';
// 5521: the SDK posts its call reports to the region's gateway (eventgw.us1.twilio.com); blocked, every call filled the bug
// reports with "Failed to fetch" (BR-446)
const TWILIO_VOICE_CONNECT = ['wss://*.twilio.com', 'https://eventgw.twilio.com', 'https://eventgw.us1.twilio.com', 'https://sdk.twilio.com'];
const TWILIO_VOICE_MEDIA = 'https://sdk.twilio.com';

/** The pages with the browser's phone (r44): the staff and Admin portals, and the sign-in page. A policy belongs to the
 *  document: signing in moves on to the portal without a new one, so the phone runs under the sign-in page's policy
 *  (REQ-1172, Dec 24: every call failed with "The operation is insecure" until the person reloaded the page). */
export function voicePage(path: string): boolean {
  return /^\/(staff|admin|sign-in)(\/|$)/.test(path);
}

/** The pages other sites may put in an iframe: the partner inventory widget only (migration 0147). */
export function embeddable(path: string): boolean {
  return /^\/partner-widget\/[0-9a-f-]{36}$/.test(path);
}

export function cspHeader(nonce: string, o: CspOptions = {}): string {
  const turnstile = o.turnstile ? ' https://challenges.cloudflare.com' : '';
  const img = ['\'self\'', 'data:', 'blob:', ...(o.imgOrigins ?? [])].join(' ');
  const connect = ['\'self\'', ...(o.connectOrigins ?? []), 'https://*.supabase.co', 'wss://*.supabase.co', AIRWALLEX, AIRWALLEX_PAGE_CONNECT, R2_UPLOADS, OSM_TILES, ...(o.voice ? TWILIO_VOICE_CONNECT : []), ...(o.calls ?? [])].join(' ');
  return [
    `default-src 'self'`,
    // 'wasm-unsafe-eval': WebAssembly only (release 28: the VIN barcode reader, self-hosted zxing-wasm), never eval of strings
    `script-src 'self' 'nonce-${nonce}' 'wasm-unsafe-eval'${turnstile} ${AIRWALLEX} ${APPLE_PAY_JS}`,
    `style-src 'self' 'unsafe-inline'`,
    `img-src ${img} https:`,
    `font-src 'self'`,
    // the investor deck's narrated video, its poster and captions: short-lived signed links to Supabase Storage
    `media-src 'self' blob: ${['https://*.supabase.co', ...(o.connectOrigins ?? []), ...(o.voice ? [TWILIO_VOICE_MEDIA] : [])].join(' ')}`,
    `connect-src ${connect}${turnstile}`,
    `frame-src blob:${turnstile} ${AIRWALLEX} ${APPLE_PAY_JS}`,
    `frame-ancestors ${o.frameAncestors ?? "'none'"}`,
    // phone alerts (migration 0300): the alerts service worker (/push-sw.js) and the web app manifest come from this
    // origin only. Both were already allowed (worker-src falls back to script-src, manifest-src to default-src); naming
    // them keeps a future script-src origin (a card processor, Turnstile) from ever running a worker here.
    `worker-src 'self'`,
    `manifest-src 'self'`,
    `form-action 'self'`,
    `base-uri 'none'`,
    `object-src 'none'`,
    ...(o.upgrade === false ? [] : ['upgrade-insecure-requests'])
  ].join('; ');
}

export function securityHeaders(): Record<string, string> {
  return {
    'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=(self), payment=(self "https://checkout.airwallex.com"), usb=(), interest-cohort=()',
    'Cross-Origin-Opener-Policy': 'same-origin'
  };
}
