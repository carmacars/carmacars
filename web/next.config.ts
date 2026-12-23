import path from 'node:path';
import type { NextConfig } from 'next';
import { initOpenNextCloudflareForDev } from '@opennextjs/cloudflare';

const EMAIL_PATHS: Array<[string, string]> = [
  ['/account/bookings/:n/request', '/account/bookings/:n#questions'], ['/account/bookings/:n/agreement', '/account/bookings/:n/sign'],
  // (condition-report is a page since 0130: the renter's photo report; pickup is the renter's own check-in since 0545, so it
  // is never redirected: src/lib/redirects.test.ts fails if a redirect hides a page)
  ['/account/bookings/:n/return', '/account/bookings/:n'], ['/account/bookings/:n/statement', '/account/bookings/:n'],
  ['/account/bookings/:n/incident', '/account/bookings/:n'],
  ['/owner/application', '/owner'], ['/owner/agreements', '/owner/documents'], ['/owner/billing', '/owner/invoices'],
  ['/owner/vehicles/:id/onboarding', '/owner/vehicles/:id'], ['/owner/vehicles/:id/calendar', '/owner/bookings'], ['/owner/vehicles/:id/exit', '/owner/vehicles/:id'],
  ['/owner/bookings/:n', '/owner/bookings'], ['/owner/claims/:n', '/owner/notifications'],
  ['/admin/approvals', '/admin/tasks'], ['/admin/disputes/:id', '/admin/money?tab=disputes'], ['/admin/fleet', '/admin/vehicles'], ['/admin/jobs', '/admin'],
  ['/admin/reports/weekly', '/admin/reports'],
  ['/va/cs/bookings/:n/identity', '/staff/verify/:n'], ['/va/:fn(cs|finance|fleet|sales)/bookings/:n', '/staff/bookings/:n'],
  ['/va/finance/tolls-tickets/:id', '/staff/tolls'], ['/va/finance/owner-invoices/:n', '/staff/money'], ['/va/finance/insurer-invoices/:n', '/staff/money'],
  ['/va/finance/turo', '/staff/turo'], ['/va/finance/reconciliation', '/staff/reconciliation'],
  ['/va/fleet/listings/:id', '/staff/listings/:id'], ['/va/fleet/expiries', '/staff/fleet#expiry'], ['/va/fleet/vehicles/:id', '/staff/vehicles/:id'], ['/va/fleet/checks', '/staff/checks'],
  ['/va/sales/applications/:id', '/staff/leads'], ['/va/sales/quotes/new', '/staff/quotes/new'], ['/va/cs/reviews', '/staff'],
  ['/va/:fn(cs|finance|sales)', '/staff'],
  // one staff portal since 0197 (the owner, October 30, 2026): the assistants' and the field portals' addresses open the same
  // page under /staff, so older links, bookmarks and home-screen icons keep working
  ['/field/no-access', '/staff/no-access'], ['/va', '/staff'], ['/va/:path*', '/staff/:path*'], ['/field', '/staff/field'], ['/field/:path*', '/staff/field/:path*']
];

// Release 42 (docs/hosting/off-cloudflare.md): HOSTING_TARGET=node builds the self-contained Node server
// (.next/standalone, run by scripts/vps-server.mjs on the company's server). Without it the build is what it was:
// `next build` for the local server and OpenNext for the Worker (cf:build).
const nodeTarget = (process.env.HOSTING_TARGET ?? '').trim().toLowerCase() === 'node';

const config: NextConfig = {
  // Dec 18 (Worker over 58 MiB): Next splits server chunks only above 20 KB, so small modules every route uses (env,
  // the link signer, db helpers) were copied into each of ~200 route files. The Worker build (webpack) puts every src
  // module used by 25 or more server chunks into one shared chunk instead. Turbopack (the Node build) is unchanged.
  turbopack: {},
  webpack(cfg, { isServer, dev, nextRuntime }) {
    const sc = cfg.optimization?.splitChunks;
    if (isServer && !dev && nextRuntime === 'nodejs' && sc && typeof sc === 'object') {
      sc.cacheGroups = { ...(sc.cacheGroups ?? {}), sharedSrc: { test: /[\\/]src[\\/](lib|server|features)[\\/]/, chunks: 'all', minChunks: 25, minSize: 0, priority: 30, reuseExistingChunk: true, enforce: true } };
    }
    return cfg;
  },
  ...(nodeTarget ? { output: 'standalone' as const, cacheHandler: path.join(process.cwd(), 'src/lib/platform/next-cache.mjs') } : {}),
  // r48 SEO: for crawlers, link previews and SEO tools the metadata (title, description, canonical, Open Graph) is in the
  // first <head>. Next 15.2+ streams it into the body for any agent not on its own short list, which leaves out the AI and
  // answer crawlers and most SEO tools. People keep streaming metadata (with /.*/ for every agent, CI 44879129576
  // saw React #418 hydration errors on most portal pages). tests/lint/seo-audit.mjs checks the head as a crawler.
  htmlLimitedBots: /bot\b|bot\/|crawler|spider|slurp|Google-|-Google|GPTBot|ChatGPT-User|OAI-SearchBot|Claude-|ClaudeBot|anthropic-ai|Perplexity|CCBot|Amazonbot|Amzn-|meta-external|facebookexternalhit|facebookcatalog|Twitterbot|LinkedInBot|Slackbot|Discordbot|WhatsApp|TelegramBot|SkypeUriPreview|redditbot|Pinterest|BingPreview|DuckAssistBot|Applebot|Bytespider|MistralAI|cohere-ai|YouBot|Yeti|ia_archiver|quora link preview|vkShare|bitlybot|tumblr|Embedly|Iframely|Screaming Frog|Chrome-Lighthouse|Google Page Speed/i,
  reactStrictMode: true,
  poweredByHeader: false,
  typedRoutes: false,
  // Images come pre-sized from the photo pipeline (docs/blueprint/09-listing-pipeline.md); no runtime
  // resizing in the Worker.
  images: { unoptimized: true },
  // The styles go inside the page instead of a separate file the browser must fetch before it paints (0095 speed: the
  // render-blocking stylesheet request was the longest chain before the hero image on a phone).
  // Server actions take uploads up to 15 MB (the default is 1 MB): the Blind Spot blank agreement and the official
  // ServiceOntario forms are 2 to 3 MB PDFs, and an upload above the limit failed the whole page.
  experimental: { inlineCss: true, serverActions: { bodySizeLimit: '15mb' } },
  // r48: `SKIP_BUILD_TYPECHECK=1 npm run build` leaves the type check to `npm run typecheck` (CI always runs both): on a
  // small machine the check inside the build is what runs out of memory, after the compile has already succeeded
  // The server image is built from web/ alone: unit tests that import ../supabase are type-checked by CI, not here.
  typescript: { ...(nodeTarget ? { tsconfigPath: 'tsconfig.node-build.json' } : {}), ignoreBuildErrors: process.env.SKIP_BUILD_TYPECHECK === '1' },
  env: {
    // Dec 12: each build's own id; a page of an older build sees a newer one at /api/build (lib/new-version.ts)
    NEXT_PUBLIC_BUILD: (process.env.GITHUB_SHA ?? '').slice(0, 12) || `b${Date.now().toString(36)}`,
    NEXT_PUBLIC_DATA_BACKEND: process.env.DATA_BACKEND ?? 'local',
    NEXT_PUBLIC_TURNSTILE_PROVIDER: process.env.TURNSTILE_PROVIDER ?? 'fake'
  },
  // Server-only packages resolved from node_modules instead of being compiled into every route layer's
  // chunks: the Worker bundle (OpenNext, then wrangler) then holds one copy of each instead of two or three
  // (pdf-lib, zod and supabase-js were each bundled per layer; web/README.md, Worker size).
  serverExternalPackages: ['postgres', 'pdf-lib', 'pdfjs-dist', 'zod', '@supabase/supabase-js', '@supabase/ssr', 'jose', 'aws4fetch'],
  async headers() {
    const noindex = [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }];
    return [
      { source: '/account/:path*', headers: noindex },
      { source: '/book/:path*', headers: noindex },
      { source: '/api/:path*', headers: noindex },
      ...['/admin', '/owner', '/va', '/field', '/staff', '/investor', '/two-step', '/files', '/d', '/sign', '/unsubscribe'].flatMap((p) => [{ source: p, headers: noindex }, { source: `${p}/:path*`, headers: noindex }]),
      ...(process.env.APP_ENV === 'staging' ? [{ source: '/:path*', headers: noindex }] : []),
      // r48 speed: the files of public/ (logos, icons, sample and add-on photos, vendored libraries) were sent with max-age=0, so
      // every page asked the server for each of them again and Cloudflare's proxy never kept them. They have no hash in their
      // names, so a day in the browser and at the edge, then served stale while the next copy is fetched; the versioned
      // libraries under /vendor (the folder names carry the version) a year. Not the service worker or the manifest.
      ...['/brand/:path*', '/icons/:path*', '/addon-photos/:path*', '/site-plates/:path*', '/plates/:path*', '/og/:path*', '/guides/:path*', '/live-map/:path*',
        '/favicon.ico', '/favicon.svg', '/favicon-:size(\\d+).png', '/vendor/pdfjs/:path*']
        .map((source) => ({ source, headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=2592000' }] })),
      { source: '/vendor/:lib(maplibre-gl-[\\d.]+|pmtiles-[\\d.]+|twilio-voice-sdk-[\\d.]+|zxing-wasm-[\\d.]+)/:path*', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] }
    ];
  },
  // the files search engines ask for at the root (0061): the IndexNow key file and the Google verification file
  // 0124: every sitemap at the site's root (a sitemap index may list only files in its own directory or below; a sitemap
  // outside Search Console covers only its own directory): /sitemap-index-<n>.xml, /sitemap-priority-<n>.xml,
  // /sitemap-vehicles-<file>.xml and /sitemap-places-<file>.xml, answered by the handlers under /sitemap-files/.
  async rewrites() {
    return {
      beforeFiles: [
        { source: '/:name(sitemap-index-\\d{1,5}\\.xml)', destination: '/sitemap-files/index/:name' },
        { source: '/:name(sitemap-priority-\\d{1,3}\\.xml)', destination: '/sitemap-files/priority/:name' },
        { source: '/:name(sitemap-vehicles-[a-z0-9-]{1,120}\\.xml)', destination: '/sitemap-files/vehicles/:name' },
        { source: '/:name(sitemap-places-[a-z0-9.-]{1,160}\\.xml)', destination: '/sitemap-files/places/:name' },
        { source: '/:name(sitemap-partners-\\d{1,4}\\.xml)', destination: '/sitemap-files/partners/:name' },
        // the store app's universal links and app links (0390)
        { source: '/.well-known/apple-app-site-association', destination: '/api/app-links/apple' },
        { source: '/apple-app-site-association', destination: '/api/app-links/apple' },
        { source: '/.well-known/assetlinks.json', destination: '/api/app-links/android' },
        // release 28: the Claude connector's OAuth discovery (RFC 9728 and RFC 8414), with and without the resource's path
        { source: '/.well-known/oauth-protected-resource', destination: '/api/oauth/protected-resource' },
        { source: '/.well-known/oauth-protected-resource/:path*', destination: '/api/oauth/protected-resource' },
        { source: '/.well-known/oauth-authorization-server', destination: '/api/oauth/metadata' },
        { source: '/.well-known/oauth-authorization-server/:path*', destination: '/api/oauth/metadata' },
        { source: '/.well-known/openid-configuration', destination: '/api/oauth/metadata' }
      ],
      afterFiles: [
        { source: '/:name([a-f0-9]{32}\\.txt)', destination: '/api/site-file/:name' },
        { source: '/:name(google[a-z0-9]{6,40}\\.html)', destination: '/api/site-file/:name' }
      ],
      fallback: []
    };
  },
  async redirects() {
    // The prototype's file names, in case one was shared.
    return [
      { source: '/fleet.html', destination: '/cars', permanent: true },
      { source: '/owners.html', destination: '/list-your-car', permanent: true },
      { source: '/signin.html', destination: '/sign-in', permanent: true },
      { source: '/sign-up', destination: '/create-account', permanent: true },
      // the live FAQ links here (6551); the program's page is the rental companies one
      { source: '/partners', destination: '/partners/rental-companies', permanent: true },
      // REQ-935: the live map's public address answered 404; its page is Admin > Today > Visitors (sign-in first)
      { source: '/live-map', destination: '/admin/visitors', permanent: false },
      // r48 (3231): the GPS tracker page of release 36 moved to /trackers, one address for the product
      { source: '/gps-tracker', destination: '/trackers', permanent: true },
      // the unsubscribe link's first path (0018); marketing links now go to /unsubscribe (0034)
      { source: '/email/unsubscribe', destination: '/unsubscribe', permanent: true },
      // Paths the emails link to (emails/src/links.mjs) that are sections of a page here, or the blueprint's
      // longer names for the assistants' screens: each goes to the page that holds it (sign-in first where needed).
      ...EMAIL_PATHS.map(([source, destination]) => ({ source, destination, permanent: false }))
    ];
  }
};

if (process.env.NODE_ENV === 'development' && process.env.DATA_BACKEND === 'supabase') initOpenNextCloudflareForDev();

export default config;
