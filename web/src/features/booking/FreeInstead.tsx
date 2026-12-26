'use client';
import Link from '@/components/Link';
import { useEffect, useState } from 'react';
import { useNow } from '@/lib/use-toronto-now';
import { at, nearestFree, type Block } from '@/features/calendar/availability';
import { BOOKING as W } from '@/features/car/booking-copy';
import { browserRpc } from '@/lib/browser-rpc';
import { addDays, shortDate, torontoInstant, torontoMinutesNow, torontoToday } from '@/lib/dates';
import { money } from '@/lib/format';
import { freeCarFilters } from './request-options';

// REQ-1311: the car is taken on the dates asked for: its nearest free dates of the same length, and up to three cars that
// are free on those dates (public.search_available, with the total the database quotes), the same class and the closest
// daily rate first. On the car page and in the request form's first step.
interface Free { slug: string; vehicle_year: number | null; make: string; model: string; vehicle_class: string; daily_rate_cents: number; billable_days: number; total_cents: number }

export function FreeInstead({ slug, cls, daily, from, to, tf, tt, blocks, noticeMinutes, examples, options, onDates, onCar, noPrice = false }: {
  slug: string; cls?: string; daily: number; from: string; to: string; tf: string; tt: string; blocks: Block[]; noticeMinutes: number; examples: string[];
  /** the drivers and options the price beside is quoted for */
  options: Parameters<typeof freeCarFilters>[0];
  onDates: (v: { from: string; to: string }) => void; onCar?: (slug: string) => void; noPrice?: boolean;
}) {
  const filters = JSON.stringify(freeCarFilters(options));
  const key = `${from}|${tf}|${to}|${tt}|${filters}`;
  const [got, setGot] = useState<{ key: string; cars: Free[] } | null>(null);
  useEffect(() => {
    let live = true;
    browserRpc<Free[]>('search_available', { p_pickup: torontoInstant(from, tf), p_return: torontoInstant(to, tt), p_filters: JSON.parse(filters) })
      .then((rows) => { if (live) setGot({ key, cars: rows }); }).catch(() => undefined);
    return () => { live = false; };
  }, [key, from, to, tf, tt, filters]);
  const now = useNow();
  const today = torontoToday(new Date(now));
  const dates = !now ? [] : nearestFree({ from, tf, to, tt, blocks, earliest: at(today) + torontoMinutesNow(new Date(now)) + noticeMinutes, until: addDays(today, 182) });
  const far = (c: Free) => Math.abs(c.daily_rate_cents - daily) + (cls && c.vehicle_class !== cls ? daily : 0);
  const cars = (got?.key === key ? got.cars : []).filter((c) => c.slug !== slug && !examples.includes(c.slug)).sort((a, b) => far(a) - far(b)).slice(0, 3);
  const query = new URLSearchParams({ from, to, tf, tt }).toString();
  if (!dates.length && !cars.length) return null;
  return (
    <div className="stack free-instead" data-testid="free-instead">
      {dates.length > 0 && <div role="group" aria-label={W.nearDates}><p className="label">{W.nearDates}</p>
        <div className="row">{dates.map((x) => <button key={x.from} type="button" className="btn btn--ghost btn--sm" onClick={() => onDates(x)}>{shortDate(x.from)} to {shortDate(x.to)}</button>)}</div></div>}
      {cars.length > 0 && <div role="group" aria-label={W.nearCars}><p className="label">{W.nearCars}</p>
        <ul className="free-instead__cars">{cars.map((c) => {
          const name = [c.vehicle_year, c.make, c.model].filter(Boolean).join(' ');
          const price = noPrice ? null : <span className="small muted num">{W.nearPrice(money(c.total_cents, { cents: true }), c.billable_days)}</span>;
          return <li key={c.slug}>{onCar ? <button type="button" onClick={() => onCar(c.slug)}><b>{name}</b>{price}</button> : <Link prefetch={false} href={`/cars/${c.slug}?${query}`}><b>{name}</b>{price}</Link>}</li>;
        })}</ul>
        <Link prefetch={false} className="link small" href={`/cars?${query}`}>{W.nearAll}</Link></div>}
    </div>
  );
}
