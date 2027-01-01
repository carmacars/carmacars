// REQ-1435: a document sent for signature, with made-up answers, for the two finger tests (sim-sign.mjs on the iPhone Simulator,
// android-widgets.mjs on the Android emulator). What the app sends is kept: the drawing in it is the proof.
export const PATH = 'app:/link/sign/document/sample';
export const PAD = 'Draw your signature. Draw with a finger.';
export const AGREE = 'I agree to sign this document electronically.';
export const FIELDS = [['Street address', '1 Sample Street near the quiet lake'], ['City', 'Toronto'], ['Postal code', 'M5V 1A1'], ['Emergency contact', 'Alex Sample from the next town'], ['Your full legal name', 'Sam Sample']];
/** from and to, as parts of the box: up, down, up, and sideways (iOS 26 took that one as "go back" and closed the page) */
export const STROKES = [[0.15, 0.82, 0.2, 0.18], [0.36, 0.18, 0.42, 0.82], [0.58, 0.82, 0.63, 0.18], [0.65, 0.57, 0.91, 0.45]];
export const signed = { sent: null };
/** REQ-1370: the page of a returned car, to pick three photos at once in the phone's own picker */
export const PHOTOS = 'app:/link/returned/sample'; export const photos = []; let tries = 0;
/** the answer to a question of the app about this document, or null when it asks for something else */
export function answer(req, body) {
  if (req.url.startsWith('/api/m/v1/links/returned/')) {
    if (req.method === 'POST') { if (++tries === 2) return { ok: false, code: 'busy', message: 'The server is busy.' }; photos.push(body.length); return { ok: true, data: { bucket: 'condition-photos', path: `sample/${photos.length}.jpg` } }; }
    return { ok: true, data: { phone_display: null, claim: { number: 'CC-1', car: 'Sample Car', return_at: '2026-12-26T15:00:00Z', return_place: null, status: 'on_rent', return_state: null, can_report: true, done: false, claim: null } } };
  }
  if (!req.url.startsWith('/api/m/v1/links/sign/document/')) return null;
  if (req.method === 'POST') { signed.sent = JSON.parse(body.toString('utf8')); return { ok: true, data: { complete: true } }; }
  return { ok: true, data: { found: true, title: 'Sample agreement', sender: 'the office', name: 'Sam Sample', expires_at: '2027-02-01T15:00:00Z', consent: AGREE,
    texts: FIELDS.slice(0, -1).map(([label], i) => ({ key: `t${i}`, label })) } };
}
/** what arrived, as [good, words] */
export const verdicts = () => {
  const s = signed.sent; if (!s) return [[false, 'the signed document is sent']];
  const got = [...Object.values(s.answers ?? {}), s.typedName]; const want = FIELDS.map(([, t]) => t);
  return [[true, 'the signed document is sent'], [/^data:image\/png;base64,.{2000}/.test(s.drawn), 'a drawing is in it'], [JSON.stringify(got) === JSON.stringify(want), `every field arrives as typed (${got.join(', ')})`]];
};
export const picture = () => Buffer.from(String(signed.sent?.drawn ?? '').split(',').pop(), 'base64');
