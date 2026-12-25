import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// REQ-181 (Nov 29): the owners' names never appear anywhere public. The legal pages are public, so their values never
// read a person's name from settings (privacy_officer_name and signing_officer_name stay in Admin and signed agreements).
test('the public legal values read no person name from settings', () => {
  const src = readFileSync(new URL('./render.ts', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  for (const k of ['privacy_officer_name', 'signing_officer_name', 'second_signing_officer_name']) assert.equal(src.includes(k), false, k);
});

// REQ-181: no email to a renter, owner, investor, applicant, lead or insurer names an owner: its sender, subject,
// preheader, sample values and both rendered templates (HTML and text). The texts are checked in the database
// (supabase/tests/99_req181_no_owner_names.sql, sms_templates and the live payloads).
test('no email sent to non-staff names an owner', async () => {
  const { privateName } = await import('../../../tests/lint/private-names.mjs');
  const root = new URL('../../../../emails/', import.meta.url);
  const cat = JSON.parse(readFileSync(new URL('catalogue.json', root), 'utf8')) as { emails: Array<{ code: string; audience: string; from: string; subject: string; preheader?: string; sample_subject?: string; variables: Array<{ name: string; sample?: unknown }> }> };
  const outside = cat.emails.filter((e) => !e.audience.startsWith('staff'));
  assert.ok(outside.length > 100, `only ${outside.length} emails to non-staff`);
  const hits: string[] = [];
  for (const e of outside) {
    const files = ['html', 'txt'].map((x) => { try { return readFileSync(new URL(`templates/${e.code}.${x}`, root), 'utf8'); } catch { return ''; } });
    const hit = privateName([e.from, e.subject, e.preheader, e.sample_subject, ...e.variables.map((v) => JSON.stringify(v.sample ?? '')), ...files].join('\n'));
    if (hit) hits.push(`${e.code}: ${hit}`);
  }
  assert.deepEqual(hits, []);
});

test('the name check finds a name and passes plain copy', async () => {
  const { privateName } = await import('../../../tests/lint/private-names.mjs');
  assert.equal(privateName('Signed by the CarmaCars team, Toronto'), null);
  assert.equal(privateName('Our team at CarmaCars wrote to you'), null);
  // the signing officer the first settings migration wrote (so no name is typed here) is found, whole and first name alone
  const officer = /set signing_officer_name = '([^']+)'/.exec(readFileSync(new URL('../../../../supabase/migrations/0052_owner_settings.sql', import.meta.url), 'utf8'))?.[1] ?? '';
  assert.ok(officer.includes(' '), 'the officer name is in 0052');
  assert.ok(privateName(`Signed by ${officer}, Director`));
  assert.ok(privateName(`${officer.split(' ')[0]} at CarmaCars wrote to you`));
});

test('REQ-1126: a class or id name an ad blocker hides is found, and the old admin prefix is renamed', async () => {
  const { isBait, names, fixed } = await import('../../../tests/lint/filter-safe.mjs');
  const a = 'ad'; // apart from its dash, so --fix leaves this test alone
  for (const n of [a, `${a}-field`, `${a}__main`, 'ads-chart', 'banner', 'sponsored-row']) assert.equal(isBait(n), true, n);
  for (const n of ['adm', 'adm-field', 'adm__main', 'addon', 'admin', 'ph-banner']) assert.equal(isBait(n), false, n);
  assert.deepEqual(names(`.adm-a .${a}-b:hover { background: url(x.${a}-c.png) }`, 'a.css').map((x: { name: string }) => x.name), ['adm-a', `${a}-b`]);
  assert.equal(fixed(`<p className="lead-x ${a}-field"><a href="/x/${a}-c.png">`), `<p className="lead-x adm-field"><a href="/x/${a}-c.png">`);
});
