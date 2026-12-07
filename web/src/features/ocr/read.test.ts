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
