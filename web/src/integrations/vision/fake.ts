import type { VisionModel, VisionRequest, VisionResult } from './types';

// For local work and tests: a fixed answer that looks like the model's, so the whole review runs without a
// model. The toll answer is a parking notice for a plate that is not in the fleet (staff correct it on the
// review screen); the plate answer is a box in the lower middle of the photo. Never used on the live site.
export const FAKE_MODEL = 'fake-vision-v1';
export function fakeVision(): VisionModel {
  return {
    name: 'fake',
    async read(req: VisionRequest): Promise<VisionResult> {
      if (process.env.FAKE_VISION_FAIL === '1') return { ok: false, reason: 'unavailable', message: 'The fake vision model is set to fail', tried: [FAKE_MODEL] };
      const usage = { inputTokens: 1200, outputTokens: 180, neurons: 0 };
      if (req.purpose === 'guide_review') {
        // the text between the markers of the prompt, with one sentence added: enough to check the review flow
        const m = /<<<GUIDE\n([\s\S]*?)\nGUIDE>>>/.exec(req.prompt);
        return { ok: true, model: FAKE_MODEL, usage, tried: [FAKE_MODEL], data: { body_md: `${m?.[1] ?? ''}\n\n> Good to know: the screen now matches the steps above.`, summary: 'Added a note that the screen matches the steps.' } };
      }
      if (req.purpose === 'colour_read') return { ok: true, model: FAKE_MODEL, usage, tried: [FAKE_MODEL], data: { colour: process.env.FAKE_VISION_COLOUR || 'Silver', confidence: 88 } };
      // an ownership permit (0290): a synthetic car, its VIN with a valid check digit; no real plate or permit
      if (req.purpose === 'permit_read') return { ok: true, model: FAKE_MODEL, usage, tried: [FAKE_MODEL], data: {
        plate: 'ZZZZ 123', vin: '3FAKEPRM5RT000042', year: 2024, make: 'TOYOT', model: 'CRL', body: '4DR', colour: 'GRY', permit_number: 'X0000001', sticker_expiry: '271130', confidence: 86 } };
      // REQ-1340: a supplier's quote (asked under receipt_read): a made-up lamp price
      if (req.purpose === 'receipt_read' && req.prompt.includes('"unit_prices"')) return { ok: true, model: FAKE_MODEL, usage, tried: [FAKE_MODEL], data: {
        supplier: 'Example Lamp Co., Ltd', date: '2026-12-10', currency: 'USD', unit_prices: [2.4], terms: 'EXW', moq: 200, shipping: null, lead_time: '15 to 20 days', samples: null, alipay: true, credit_card: null, other_payment: 'T/T' } };
      // a receipt (5143): an oil change on the synthetic car's plate, dated today; amounts that add up
      if (req.purpose === 'receipt_read') return { ok: true, model: FAKE_MODEL, usage, tried: [FAKE_MODEL], data: {
        vendor: 'Example Quick Lube', date: new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Toronto' }).format(new Date()), subtotal: 85, tax: 11.05, total: 96.05,
        what: 'Synthetic oil change', plate: 'ZZZZ 123', vin: null, confidence: 90 } };
      // a scanned partner agreement (5280, REQ-157): one signature line low on the page
      if (req.purpose === 'agreement_fields') return { ok: true, model: FAKE_MODEL, usage, tried: [FAKE_MODEL], data: { fields: [{ kind: 'signature', label: 'Renter signature', x: 0.1, y: 0.8, w: 0.4, h: 0.05 }] } };
      // REQ-1371: a check-in photo sorted, and no new damage between two
      if (req.purpose === 'handover_sort') return { ok: true, model: FAKE_MODEL, usage, tried: [FAKE_MODEL], data: req.prompt.includes('"new"') ? { new: [] } : { angle: 'front' } };
      // a VIN photo (release 28): the same synthetic VIN, read with an O for the 0 the reader corrects
      if (req.purpose === 'vin_read') return { ok: true, model: FAKE_MODEL, usage, tried: [FAKE_MODEL], data: { vin: '3FAKEPRM5RTOOOO42', other: [] } };
      // a licence photo (release 31): the front, sharp and whole, nothing printed read (the back's barcode carries the
      // details in tests); FAKE_VISION_LICENCE=blurry for a photo to take again
      // the pickup identity check (r48 ops, 3293): the two faces side by side. Unsure unless FAKE_VISION_FACE=same | different
      if (req.purpose === 'licence_read' && req.prompt.includes('"same_person"')) return { ok: true, model: FAKE_MODEL, usage, tried: [FAKE_MODEL], data: { same_person: process.env.FAKE_VISION_FACE || 'unsure', confidence: 90 } };
      // REQ-186 (5420): the drawn signature against the ID's. A match unless FAKE_VISION_SIGNATURE=mismatch | unsure
      if (req.purpose === 'licence_read' && req.prompt.includes('drawn on a screen')) return { ok: true, model: FAKE_MODEL, usage, tried: [FAKE_MODEL], data: { result: process.env.FAKE_VISION_SIGNATURE || 'match', reason: 'The fake model compares nothing' } };
      if (req.purpose === 'licence_read') return { ok: true, model: FAKE_MODEL, usage, tried: [FAKE_MODEL], data: { side: 'front', quality: process.env.FAKE_VISION_LICENCE || 'ok' } };
      // a listing photo sorted (release 28): another outside view, no watermark
      // 0567: where the marks are on a photo: none
      if (req.purpose === 'photo_sort' && req.prompt.includes('"marks"')) return { ok: true, model: FAKE_MODEL, usage, tried: [FAKE_MODEL], data: { marks: [] } };
      if (req.purpose === 'photo_sort') return { ok: true, model: FAKE_MODEL, usage, tried: [FAKE_MODEL], data: { shot: 'exterior_other', watermark: false } };
      // a dashboard photo (release 35): a reading the person confirms or corrects; FAKE_VISION_DASH=none for one it cannot read
      if (req.purpose === 'dash_read') return { ok: true, model: FAKE_MODEL, usage, tried: [FAKE_MODEL], data: process.env.FAKE_VISION_DASH === 'none'
        ? { odometer: null, fuel_eighths: null, readable: false } : { odometer: 45210, unit: 'km', fuel_eighths: 6, readable: true } };
      // r41 (2530): the automatic plate check: unsure (the photo stays for a person, as before), or FAKE_VISION_PLATE=plate | none
      if (req.purpose === 'plate_detect' && req.prompt.includes('"plate_visible"')) return { ok: true, model: FAKE_MODEL, usage, tried: [FAKE_MODEL], data:
        process.env.FAKE_VISION_PLATE === 'plate' ? { plates: [{ x1: 420, y1: 450, x2: 580, y2: 492, confidence: 88 }], plate_visible: 'yes', confidence: 90 }
          : process.env.FAKE_VISION_PLATE === 'none' ? { plates: [], plate_visible: 'no', confidence: 95 } : { plates: [], plate_visible: 'unsure', confidence: 40 } };
      if (req.purpose === 'plate_detect') return { ok: true, model: FAKE_MODEL, usage, tried: [FAKE_MODEL], data: { plates: [{ x: 0.42, y: 0.66, w: 0.16, h: 0.06, confidence: 72 }] } };
      return { ok: true, model: FAKE_MODEL, usage, tried: [FAKE_MODEL], data: {
        issuer: 'City of Toronto', kind: 'parking', notice_number: 'PN 7710-0042', due_date: '2026-11-01', total: 50,
        lines: [{ notice_number: 'PN 7710-0042', plate: 'FAKE123', date: '2026-10-02', time: '14:32', location: '100 Queen St W', amount: 50, fees: null, confidence: 74 }]
      } };
    }
  };
}

/** No vision model connected (r48 security audit): on the live site the answer is "unavailable", never the fake's
 *  invented toll notice, VIN or licence; locally and in the tests the fake, as before. */
export function fallbackVision(live: boolean): VisionModel {
  if (!live) return fakeVision();
  return { name: 'fake', async read(): Promise<VisionResult> {
    return { ok: false, reason: 'unavailable', message: 'No vision model is connected on this server (no Workers AI, the local model is not ready, and no Gemini key)', tried: [] };
  } };
}
