import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalEmail, plainEmail } from './email.ts';

test('one form of an address: NFKC, trimmed, lower case', () => {
  assert.equal(normalEmail('  Bob@Example.TEST '), 'bob@example.test');
  assert.equal(normalEmail('ｂｏｂ@example.test'), 'bob@example.test', 'full-width letters');
  assert.equal(normalEmail('bob@exa\u212Aple.test'), 'bob@exakple.test', 'the Kelvin sign is a K');
});

test('a new account takes printable ASCII only, so a look-alike address is refused', () => {
  assert.equal(plainEmail('bob@example.test'), true);
  assert.equal(plainEmail('bоb@example.test'), false, 'a Cyrillic o');
  assert.equal(plainEmail(normalEmail('Бob@example.test')), false);
  assert.equal(plainEmail('bob @example.test'), false);
});

// REQ-357: every <Field> whose label names a confusing word (field-help.ts CONFUSING) carries an (i), and every info="key" is a real tip.
// A new form with a jargon label and no info= fails here; the crawl by role (field-help-crawl) was cut by REQ-789 for the test budget.
test('REQ-357: confusing field labels have an (i) tip that exists', async () => {
  const { readFileSync, readdirSync, statSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { CONFUSING } = await import('../info/field-help.ts');
  const { infoText } = await import('../info/text.ts');
  const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith('.tsx') ? [p] : []; });
  const bare: string[] = []; const missing: string[] = [];
  for (const f of walk('src')) {
    for (const m of readFileSync(f, 'utf8').matchAll(/<(?:Field|ApplyWizardField)\b([^>]*?)\/?>/gs)) {
      const label = /\blabel="([^"]+)"/.exec(m[1] ?? '')?.[1]; const info = /\binfo="([^"]+)"/.exec(m[1] ?? '')?.[1];
      if (label && CONFUSING.test(label) && !/\binfo=/.test(m[1] ?? '')) bare.push(`${f}: ${label}`);
      if (info && !infoText(info) && info.length < 40 && !info.includes(' ')) missing.push(`${f}: ${info}`);
    }
  }
  assert.deepEqual(bare, [], 'fields with a confusing label and no (i)');
  assert.deepEqual(missing, [], 'info keys with no text in features/info/text.ts');
});
