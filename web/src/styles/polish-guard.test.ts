// Guards for the polish items (REQ-274, 324, 454, 455, 453): read the sources, no browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const SRC = join(import.meta.dirname, '..');
const read = (p: string) => readFileSync(join(SRC, p), 'utf8');

test('REQ-324: the car card shows the vehicle name over its photo', () => {
  assert.match(read('components/CarCard.tsx'), /car-card__name/);
});
test('REQ-454: the logo mark is drawn in the corner of card photos and the gallery', () => {
  const css = read('styles/car-card.css');
  assert.match(css, /\.car-card__media::before[^}]*carma-mark-white\.svg/);
  assert.match(css, /\.gallery__mark i[^}]*carma-mark-white\.svg/);
  assert.match(read('features/car/Gallery.tsx'), /gallery__mark/);
});
test('REQ-274: every public sheet reads the shared tokens file through the root layout', () => {
  const layout = read('app/layout.tsx');
  for (const s of ['tokens', 'core', 'pages', 'car-card']) assert.match(layout, new RegExp(`styles/${s}\\.css`), s);
});
test('REQ-453: no More filters panel is left (the shared component is gone, the calendar shows its filters with counts)', () => {
  assert.doesNotMatch(read('features/admin/ui.tsx'), /MoreFilters/);
  assert.doesNotMatch(read('features/admin/MasterCalendar.tsx'), /More filters/);
});
test('REQ-455: the agreement card folds its editing tools', () => {
  assert.match(read('features/agreements/AgreementPanel.tsx'), /agreement-tools/);
});

// Queue 235, 238, 241, 242, 243 (REQ-589, 590 and the remaining polish).
test('queue 235: every checkout pay button is a full-width button pinned in the thumb zone, 48px or taller', () => {
  for (const f of ['money/PayLinkForm', 'addons/AddonPayForm', 'portal/PayForm', 'owner/OwnerPayForm', 'gift-cards/GiftPay', 'gift-cards/GiftBuy', 'money/EtransferPay']) {
    assert.match(read(`features/${f}.tsx`), /btn--primary[^"]*btn--block[^"]*pay-thumb|btn--primary btn--lg btn--block etp__go pay-thumb/, f);
  }
  assert.match(read('styles/ui-kit.css'), /\.btn\.pay-thumb \{ position: sticky; bottom:/);
  assert.match(read('styles/core.css'), /\.btn \{[^}]*min-height: 48px/);
  assert.match(read('styles/core.css'), /\.btn--lg \{ min-height: 56px/);
});
test('queue 238: the phone filters are a bottom sheet with a grip and the live count on the button', () => {
  assert.match(read('styles/pages.css'), /\.filters \{ inset: auto 0 0 0; max-height: 88dvh/);
  assert.match(read('features/fleet/FleetBrowser.tsx'), /filters__grip/);
  assert.match(read('features/fleet/FleetBrowser.tsx'), /`Show \$\{plural\(shown\.length, 'car'\)\}`/);
  assert.match(read('styles/tokens.css'), /--shadow-1:[\s\S]*--shadow-4:/);
});
test('queue 241: three moments (receipt, route, vault) under 1.5 s, played once on their screen', async () => {
  const m = await import('../features/motion/moment.ts');
  for (const k of ['receipt', 'route', 'vault'] as const) assert.ok(m.MOMENT_MS[k] <= 1500, k);
  assert.match(read('app/pay/[token]/page.tsx'), /<Moment kind="receipt"/);
  assert.match(read('app/account/bookings/[number]/page.tsx'), /<Moment kind="receipt"/);
  assert.match(read('app/account/bookings/[number]/page.tsx'), /DepositReleasedOnce/);
  assert.match(read('features/loyalty/TripDoneOnce.tsx'), /playMoment\('route'\)/);
});
test('queue 242: the launch screen lasts 1.2 s or less and turns the mark like a key', () => {
  const s = read('features/app-shell/LaunchScreen.tsx');
  const t = [...s.matchAll(/setTimeout\(\(\) => setPhase\('off'\), (\d+)\)/g)].map((x) => Number(x[1]));
  assert.ok(t.length === 1 && t[0]! <= 1200);
  assert.match(s, /launch__key/);
});
test('queue 243: every text field in a form gets the keyboard Next key, the last one Done', () => {
  const r = read('portable/motion/runtime.ts');
  assert.match(r, /lastText \? 'done' : 'next'/);
});
test('queue 242: the installed app opens on the search (the home page), for everyone', () => {
  const r = read('app/app/route.ts');
  assert.match(r, /localRedirect\('\/', 302\)/);
  assert.doesNotMatch(r, /choose-portal/);
});
test('queue 240: the stamp card pass is built, signed with the Wallet values and off until they exist', () => {
  assert.match(read('server/wallet.ts'), /export async function buildLoyaltyPass/);
  assert.match(read('app/account/rewards/wallet/route.ts'), /!walletReady\(\)\) return new NextResponse\('Not found', \{ status: 404 \}\)/);
  assert.match(read('features/loyalty/LoyaltyCard.tsx'), /walletReady\(\) && /);
});
