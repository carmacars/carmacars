'use client';
import { useEffect, useState } from 'react';
import { browserRpc } from '@/lib/browser-rpc';
import { torontoInstant } from '@/lib/dates';
import { pickAsk, type TypePrice } from './category';

/** REQ-1515: the car we pick for a type, asked again when the dates, the drivers or the delivery change, and when the one
 *  picked was just taken (again goes up). */
export function useTypePick(x: { category: string; from: string; to: string; tf: string; tt: string; options: object }, again: number) {
  const key = x.category ? JSON.stringify([again, pickAsk(x)]) : '';
  const [got, setGot] = useState<{ key: string; t: TypePrice | null } | null>(null);
  useEffect(() => {
    if (!key) return;
    let live = true;
    const ask = pickAsk(x);
    const args = { p_options: ask.options, p_type: ask.type, ...(ask.dates ? { p_pickup: torontoInstant(x.from, x.tf), p_return: torontoInstant(x.to, x.tt) } : {}) };
    const t = setTimeout(() => {
      browserRpc<TypePrice[] | null>('car_type_prices', args)
        .then((r) => { if (live) setGot({ key, t: r?.[0] ?? null }); }).catch(() => { if (live) setGot({ key, t: null }); });
    }, 150);
    return () => { live = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const mine = key && got?.key === key ? got : null;
  return { pick: mine?.t ?? null, finding: !!key && !mine, failed: !!mine && !mine.t };
}
