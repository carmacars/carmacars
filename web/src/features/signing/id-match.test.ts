import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clearsPad, idMatchAnswer, idMatchLine, placeLine, signatureMethodLabel } from './id-match.ts';

// REQ-186 (5420): the ID comparison's answer, the audit page lines, and never "drawn" without a drawing.
test('the model answer: match, mismatch, anything else unsure', () => {
  assert.deepEqual(idMatchAnswer({ result: 'match', reason: 'Same loops' }), { result: 'match', reason: 'Same loops' });
  assert.equal(idMatchAnswer({ result: 'different' }).result, 'mismatch');
  assert.equal(idMatchAnswer({ result: 'maybe' }).result, 'unsure');
  assert.equal(idMatchAnswer(null).result, 'unsure');
  assert.equal(idMatchAnswer({ result: 'match', reason: 'x'.repeat(500) }).reason.length, 200);
});

test('the audit page says what the check found, and when there is no ID', () => {
  assert.match(idMatchLine('match', 'Same shape'), /looks similar: Same shape/);
  assert.match(idMatchLine('mismatch', 'Other letters'), /looks different.*Flagged for staff review/);
  assert.match(idMatchLine('unsure'), /could not tell.*Flagged/);
  assert.match(idMatchLine('no_id'), /no ID on file for this signer/);
  assert.match(idMatchLine(null), /not checked/);
});

test('a signature with no drawing is an electronic acceptance (click), never a drawn signature', () => {
  assert.equal(signatureMethodLabel('drawn'), 'drawn signature');
  assert.equal(signatureMethodLabel('drawn', false), 'electronic acceptance (click)');
  assert.equal(signatureMethodLabel('click'), 'electronic acceptance (click)');
  assert.equal(signatureMethodLabel(null), 'electronic acceptance (click)');
  assert.equal(signatureMethodLabel('typed'), 'typed name');
  assert.equal(signatureMethodLabel('paper'), 'signed on paper');
});

test('the place: the device when shared, else the IP city labelled as such', () => {
  assert.match(placeLine({ lat: 43.65321, lng: -79.38318, accuracy_m: 12 }, null), /device.*43\.6532, -79\.3832, within 12 m/);
  assert.match(placeLine(null, { source: 'ip', city: 'Toronto', region: 'ON', country: 'CA' }), /from the IP address, not the device.*Toronto, ON, CA/);
  assert.match(placeLine(null, { source: 'ip', ip: '203.0.113.9' }), /gave no city/);
});

test('a redraw answer empties the signature box; nothing else does', () => {
  assert.equal(clearsPad({ ok: false, code: 'redraw' }), true);
  assert.equal(clearsPad({ ok: false, code: 'refused' }), false);
  assert.equal(clearsPad({ ok: true }), false);
  assert.equal(clearsPad(null), false);
});
