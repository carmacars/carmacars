import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// REQ-192: the supplied CarmaCars logo on every surface where a logo belongs. One row a surface: the file that draws it
// and the brand file or route it must use. A surface that drops the logo fails here.
//   node --test --experimental-strip-types src/features/brand/logo-surfaces.test.ts   (npm run test:unit)
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const read = (p: string) => readFileSync(path.join(ROOT, p), 'utf8');

const SURFACES: { surface: string; file: string; uses: RegExp }[] = [
  { surface: 'site pages: header', file: 'web/src/components/Header.tsx', uses: /<Wordmark\b/ },
  { surface: 'site pages: footer', file: 'web/src/components/Footer.tsx', uses: /<Wordmark\b/ },
  { surface: 'logo slot default (brand kit SVGs)', file: 'web/src/components/Wordmark.tsx', uses: /\/brand\/carma-logo-white\.svg[\s\S]*\/brand\/carma-logo-black\.svg/ },
  { surface: 'portals: Admin', file: 'web/src/app/admin/layout.tsx', uses: /Wordmark|BrandMark/ },
  { surface: 'portals: staff', file: 'web/src/app/staff/layout.tsx', uses: /Wordmark|BrandMark/ },
  { surface: 'portals: renter and owner app shell', file: 'web/src/features/app-shell/AppShell.tsx', uses: /Wordmark|BrandMark/ },
  { surface: 'portal chooser', file: 'web/src/features/access/PortalChooser.tsx', uses: /Wordmark|BrandMark/ },
  { surface: 'brand mark (menus, loaders)', file: 'web/src/components/BrandMark.tsx', uses: /src="\/favicon\.svg"/ },
  { surface: 'emails: every template', file: 'emails/src/layout.mjs', uses: /\/brand\/email\/\$\{surface\}\.png/ },
  { surface: 'emails: sign-in emails', file: 'scripts/deploy/auth-templates.mjs', uses: /\/brand\/email\/on-dark\.png/ },
  { surface: 'email logo route (brand kit PNGs)', file: 'web/src/app/brand/email/[surface]/route.ts', uses: /carma-logo-white-1000w\.png[\s\S]*carma-logo-black-1000w\.png/ },
  { surface: 'PDFs (agreements, invoices)', file: 'web/src/features/agreement/render.ts', uses: /from '\.\.\/brand\/logo-paths\.ts'/ },
  { surface: 'favicons', file: 'web/src/app/layout.tsx', uses: /\/favicon\.svg/ },
  { surface: 'home screen app icons', file: 'web/src/app/manifest.webmanifest/route.ts', uses: /\/icons\/icon-512\.png/ },
  { surface: 'push alert icon', file: 'web/public/push-sw.js', uses: /\/icons\/icon-192\.png/ },
  { surface: 'profile picture: chat widget', file: 'web/src/features/live/ChatWidget.tsx', uses: /className="ccw-avatar" src="\/favicon\.svg"/ },
  { surface: 'profile picture: staff messages', file: 'web/src/app/staff/messages/page.tsx', uses: /className="va-msg__avatar" src="\/favicon\.svg"/ },
  { surface: 'store app icon and graphics', file: 'apps/carmacars/scripts/gen-assets.mjs', uses: /public\/brand\// },
  { surface: 'share image (default)', file: 'web/scripts/og-image.mjs', uses: /public\/brand\/carma-logo-white\.svg/ }
];

for (const s of SURFACES) {
  test(`logo on ${s.surface} (${s.file})`, () => {
    assert.match(read(s.file), s.uses);
  });
}

test('the supplied logo files and the icons drawn from them are in the repo', () => {
  for (const f of ['web/public/brand/carma-logo-white.svg', 'web/public/brand/carma-logo-black.svg', 'web/public/brand/carma-logo-white-1000w.png',
    'web/public/brand/carma-logo-black-1000w.png', 'web/public/brand/carma-avatar-1024.png', 'web/public/favicon.svg', 'web/public/favicon.ico',
    'web/public/icons/icon-192.png', 'web/public/icons/icon-512.png', 'web/public/icons/icon-maskable-512.png', 'web/public/icons/apple-touch-icon.png',
    'web/public/og/default.png']) {
    assert.ok(existsSync(path.join(ROOT, f)), f);
  }
});
