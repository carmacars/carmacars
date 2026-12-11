import { describe, expect, it } from 'vitest';
import { demandOf, rankCarTypes, rankClasses, type CarTypeRow } from './model';

const row = (o: Partial<CarTypeRow>): CarTypeRow => ({ make: 'Toyota', model: 'RAV4', class: 'suv', cars: 1, views: 0, requests: 0, offers: 0, bookings: 0, calls: 0, messages: 0, emails: 0, leads: 0, days: 0, ...o });

describe('cars to buy (REQ-848)', () => {
  it('weights every signal', () => {
    expect(demandOf(row({ views: 10, requests: 1, offers: 1, bookings: 1, calls: 1, messages: 1, emails: 1, leads: 1 }))).toBe(10 + 8 + 10 + 15 + 6 + 4 + 4 + 8);
  });
  it('ranks by demand per car and advises buy, hold, pass', () => {
    const r = rankCarTypes([
      row({ model: 'RAV4', cars: 2, bookings: 10, requests: 10, days: 150 }),
      row({ model: 'Corolla', class: 'economy', cars: 2, bookings: 3, requests: 3, views: 20 }),
      row({ model: 'Civic', class: 'economy', cars: 2, views: 25, days: 5 }),
      row({ model: 'Fiat', class: 'economy', cars: 1, views: 3 })
    ], 90);
    expect(r.map((x) => x.model)).toEqual(['RAV4', 'Corolla', 'Civic', 'Fiat']);
    expect(r.map((x) => x.verdict)).toEqual(['buy', 'hold', 'pass', 'few']);
  });
  it('adds a class up from its types', () => {
    const c = rankClasses([row({ cars: 1, views: 5 }), row({ model: 'CR-V', cars: 2, views: 7 })], 30);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ make: 'suv', cars: 3, views: 12 });
  });
});
