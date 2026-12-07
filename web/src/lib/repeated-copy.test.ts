import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { repeatedSentences } from './repeated-copy.ts';

describe('repeatedSentences (REQ-840)', () => {
  it('finds a sentence said twice, ignoring case and punctuation', () => {
    const t = 'Nothing is booked and nothing is charged yet.\nOther text here.\nnothing is booked and nothing is charged yet!';
    assert.deepEqual(repeatedSentences(t), ['nothing is booked and nothing is charged yet']);
  });
  it('ignores short labels and allowed lines', () => {
    assert.deepEqual(repeatedSentences('Request to book\nRequest to book\nSee all cars\nSee all cars'), []);
    assert.deepEqual(repeatedSentences('We reply within two hours. We reply within two hours.', ['reply within two hours']), []);
  });
  it('passes the one-line request copy', async () => {
    const { REQUEST_SHORT, REQUEST_POINTS } = await import('../features/booking/request-copy.ts');
    assert.deepEqual(repeatedSentences([REQUEST_SHORT, ...REQUEST_POINTS].join('\n')), []);
  });
});
