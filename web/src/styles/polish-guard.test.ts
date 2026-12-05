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
