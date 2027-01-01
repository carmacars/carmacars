import 'server-only';
import { cache } from 'react';
import { rpc } from '@/lib/db/repo';
import { fill, getFacts, getSettings, getTokens } from '@/lib/site';
import { affiliateName } from '@/features/coverage/Affiliate';
import { consentTexts, rules } from '@/server/booking-data';
import type { CarOption, WizardCar, WizardProps } from './RequestWizard';
import type { TypePrice } from './category';
import { toWizardCar, type BookingCarRow } from './wizard-car';

/** 0102: the car list of the form (id, slug, label, from price), one light call instead of the fleet's full rows */
export async function bookingCars(): Promise<CarOption[]> {
  const rows = ((await rpc('booking_cars', {})) ?? []) as unknown as { vehicle_id: string; slug: string; label: string; from_cents: number; year_confirmed: boolean; is_sample: boolean; instant_book?: boolean }[];
  return rows.map((r) => ({ slug: r.slug, vehicleId: r.vehicle_id, label: r.label, from: r.from_cents, yearConfirmed: r.year_confirmed, isSample: r.is_sample, instantOk: !r.is_sample && r.instant_book !== false }));
}

/** REQ-1515: the types a car can be booked by, with the lowest price of each (none: no car of it now) */
export const carTypes = async (): Promise<TypePrice[]> => ((await rpc('car_type_prices', {}).catch(() => null)) ?? []) as unknown as TypePrice[];

/** 0102: the one car the form opens on, with its prices, options and handover places; null when it is not on the site */
export const bookingCar = cache(async (slug: string): Promise<WizardCar | null> => {
  const r = (await rpc('booking_car', { p_slug: slug })) as unknown as BookingCarRow | null;
  return r ? toWizardCar(r) : null;
});

export async function wizardProps(initialSlug: string | null): Promise<WizardProps> {
  const [options, types, initialCar, f, t, s, r, c, affiliate] = await Promise.all([bookingCars(), carTypes(), initialSlug ? bookingCar(initialSlug) : Promise.resolve(null), getFacts(), getTokens(), getSettings(), rules(), consentTexts(), affiliateName()]);
  const pick = (k: string) => t[k] ?? '';
  return {
    now: Date.now(), affiliate, options, types, initialCar, initialSlug, rules: r, airports: f.airports, gate: f.phone_gate ?? null,
    tokens: Object.fromEntries(['notice', 'turnaround', 'offerHours', 'hst', 'minAge', 'licence', 'addDrvPct', 'cEarly', 'c2', 'nonRef', 'winter', 'winterCap', 'baby', 'babyCap', 'maxDays', 'brand'].map((k) => [k, pick(k)])) as unknown as WizardProps['tokens'],
    agreeLine: c.agreeLine(r.minAge), ourAddress: s.street_address ? fill(s.street_address, t) : null,
    phone: s.phone && s.phone_display ? { tel: s.phone, display: s.phone_display } : null
  };
}
