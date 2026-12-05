import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanAltNames, matchesPlace } from './alt-names.ts';

const row = (lang: string, name: string, pref = '', short = '', colloq = '', hist = '') => ['1', '9', lang, name, pref, short, colloq, hist];

test('REQ-572: other names are English, French or untagged, current, new, without codes, numbers or the main name', () => {
  const r = cleanAltNames('Etobicoke', [row('', 'Etobicoke'), row('en', 'Etobicoke Township'), row('fr', 'Étobicoke'), row('link', 'https://x.org/Etobicoke'), row('iata', 'YYZ'), row('', 'Old Etobicoke', '', '', '', '1'),
    row('de', 'Etobicoke Stadt'), row('en', 'Ward 3'), row('en', 'etobicoke township')]);
  assert.deepEqual(r, ['Etobicoke Township']);
});

test('REQ-572: preferred and colloquial names first, at most eight', () => {
  const rows = Array.from({ length: 12 }, (_, i) => row('en', `Name ${String.fromCharCode(97 + i)}x`));
  assert.equal(cleanAltNames('Main', rows).length, 8);
  const r = cleanAltNames('Main', [row('en', 'Plain Name'), row('en', 'Loved Name', '1'), row('en', 'Street Name', '', '', '1')]);
  assert.deepEqual(r, ['Loved Name', 'Street Name', 'Plain Name']);
});

test('REQ-572: a search matches the main name or any other name, ignoring case and accents', () => {
  assert.equal(matchesPlace('scarboro', 'Scarborough', ['Scarboro']), true);
  assert.equal(matchesPlace('ETOBICOKE twp', 'Etobicoke', ['Etobicoke Twp']), true);
  assert.equal(matchesPlace('montreal', 'Montréal', []), true);
  assert.equal(matchesPlace('x', 'Scarborough', []), false);
  assert.equal(matchesPlace('', 'Scarborough', []), false);
});
