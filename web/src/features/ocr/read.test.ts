import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ontarioLicenceFromOcr, plateFromOcr, vinFromOcr } from './read.ts';

// REQ-835: OCR text is accepted only when its own check holds (identity documents: a wrong accept is worse than a model call).
test('a VIN counts only when its check digit adds up', () => {
  assert.equal(vinFromOcr('VIN: 1HGCM82633A004352\nMFD 06/03')?.vin, '1HGCM82633A004352');
  assert.equal(vinFromOcr('VIN: 1HGCM82634A004352'), null);
  assert.equal(vinFromOcr('nothing here'), null);
});

test('a plate counts when exactly one Ontario-shaped plate is in the text', () => {
  assert.equal(plateFromOcr('ONTARIO\nCDFR 482\nYOURS TO DISCOVER'), 'CDFR482');
  assert.equal(plateFromOcr('ABCD 123 and WXYZ 456'), null);
  assert.equal(plateFromOcr('YOURS TO DISCOVER'), null);
});

test('an Ontario licence front counts only when the number rule holds with the name and birth date read', () => {
  const ok = ontarioLicenceFromOcr('ONTARIO\nDRIVER LICENCE\nS1234-56780-50315\nSMITH,\nJANE ANNE\n2005/03/15\nCLASS G\n2024/03/15\n2029/03/15\nHT 170');
  assert.equal(ok?.licence_number, 'S1234-56780-50315');
  assert.equal(ok?.last_name, 'Smith');
  assert.equal(ok?.date_of_birth, '2005-03-15');
  assert.equal(ok?.expires_on, '2029-03-15');
  assert.equal(ok?.licence_class, 'G');
  // the birth digits do not match the printed date: not accepted
  assert.equal(ontarioLicenceFromOcr('S1234-56780-50316\nSMITH,\nJANE\n2005/03/15\n2029/03/15'), null);
  // the letter is not the family name's first letter: not accepted
  assert.equal(ontarioLicenceFromOcr('J1234-56780-50315\nSMITH,\nJANE\n2005/03/15\n2029/03/15'), null);
});

import { permitAccepted, permitFromOcr, receiptAccepted, receiptFromOcr } from './read.ts';
test('a permit counts only with a good VIN and plate and six fields', () => {
  const t = 'VEHICLE PERMIT\nPLATE NO ABCD 123\nVIN 1HGCM82633A004352\nMAKE HOND\nMODEL ACCRD\nBODY 4DR\nCOLOUR BLK\nPERMIT NO 12345678\nEXPIRY 270615';
  const raw = permitFromOcr(t);
  assert.equal(raw?.vin, '1HGCM82633A004352');
  assert.equal(permitAccepted(raw, '2026-12-07'), true);
  assert.equal(permitAccepted(permitFromOcr('VIN 1HGCM82633A004352'), '2026-12-07'), false);
  assert.equal(permitFromOcr('no vin here'), null);
});
test('a receipt counts only when its amounts add up and a date and vendor were read', () => {
  const ctx = { cars: [], categories: ['field_fuel'], today: '2026-12-07' };
  const ok = receiptFromOcr('ESSO STATION 4412\n2026-12-05 10:14\nREGULAR 41.2 LITRES\nSUBTOTAL 60.00\nHST 7.80\nTOTAL 67.80');
  assert.equal(ok.total, 67.8);
  assert.equal(receiptAccepted(ok, ctx), true);
  assert.equal(receiptAccepted(receiptFromOcr('ESSO\n2026-12-05\nSUBTOTAL 60.00\nHST 7.80\nTOTAL 99.80'), ctx), false);
  assert.equal(receiptAccepted(receiptFromOcr('blurry'), ctx), false);
});

test('OCR look-alikes: a $ for the S of a licence number is mapped, a total that does not match its lines is refused', () => {
  assert.equal(ontarioLicenceFromOcr('$1234-56780-50315\nSMITH,\nJANE ANNE\n2005/03/15\n2024/03/15\n2029/03/15')?.licence_number, 'S1234-56780-50315');
  const ctx = { cars: [], categories: [], today: '2026-12-07' };
  assert.equal(receiptAccepted(receiptFromOcr('ESSO\n2026-12-05\nSUBTOTA 60 00\nHST 7.80\nTOTAL 99.80'), ctx), false);
});

test('licence expiry: one stray date, a wrong birthday month or an address line goes to the model', () => {
  assert.equal(ontarioLicenceFromOcr('S1234-56780-50315\nSMITH,\nJANE\n2005/03/15\n2029/03/15'), null);
  assert.equal(ontarioLicenceFromOcr('S1234-56780-50315\nSMITH,\nJANE\n2005/03/15\n2024/03/15\n2037/03/16'), null);
  assert.equal(ontarioLicenceFromOcr('S1234-56780-50315\nSMITH,\nJANE\nOAKVILLE\n2005/03/15\n2024/03/15\n2029/03/15'), null);
});
