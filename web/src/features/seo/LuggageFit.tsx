'use client';
import { useId, useState } from 'react';
import { bagsFit, BAG_PRESETS, LUGGAGE_WORDS as L, type Bag } from './luggage';

// REQ-678 ("luggage with a fit tool"): add your bags and see whether their volume fits the car's luggage space. The preset
// sizes are Air Canada's published limits (luggage.ts); a bag of your own is typed in centimetres. Volume only: the page says
// that shape matters too.
export function LuggageFit({ litres, name }: { litres: number; name: string }) {
  const id = useId();
  const [bags, setBags] = useState<Bag[]>([{ ...BAG_PRESETS[1]!, n: 2 }, { ...BAG_PRESETS[0]!, n: 1 }]);
  const [own, setOwn] = useState({ l: '', w: '', h: '' });
  const [ask, setAsk] = useState(false);
  const r = bagsFit(bags, litres);
  const set = (i: number, n: number) => setBags((xs) => xs.map((b, k) => (k === i ? { ...b, n: Math.max(0, Math.min(20, n)) } : b)));
  const addOwn = () => {
    const [l, w, h] = [Number(own.l), Number(own.w), Number(own.h)];
    if (![l, w, h].every((v) => Number.isFinite(v) && v > 0 && v <= 200)) { setAsk(true); return; }
    setAsk(false);
    setBags((xs) => [...xs, { label: L.ownLabel(l, w, h), l, w, h, n: 1, source: null }]);
    setOwn({ l: '', w: '', h: '' });
  };
  return (
    <div className="sk-fit" data-testid="luggage-fit">
      <ul className="sk-fit__list">
        {bags.map((b, i) => (
          <li key={`${b.label}-${i}`} className="sk-fit__row">
            <span className="sk-fit__label">{b.label}<span className="xs muted"> ({b.l} x {b.w} x {b.h} cm)</span></span>
            <span className="sk-fit__qty">
              <button type="button" className="btn btn--ghost btn--sm" aria-label={L.less(b.label)} onClick={() => set(i, b.n - 1)}>-</button>
              <output aria-live="polite">{b.n}</output>
              <button type="button" className="btn btn--ghost btn--sm" aria-label={L.more(b.label)} onClick={() => set(i, b.n + 1)}>+</button>
            </span>
          </li>
        ))}
      </ul>
      <fieldset className="sk-fit__own">
        <legend className="small">{L.own}</legend>
        {(['l', 'w', 'h'] as const).map((k) => (
          <label key={k} htmlFor={`${id}-${k}`} className="small">{L.dims[k]}
            <input id={`${id}-${k}`} className="input" inputMode="numeric" value={own[k]} onChange={(e) => setOwn((o) => ({ ...o, [k]: e.target.value.replace(/[^\d.]/g, '') }))} />
          </label>
        ))}
        <button type="button" className="btn btn--sm" onClick={addOwn} aria-describedby={ask ? `${id}-ask` : undefined}>{L.add}</button>
        {ask && <p className="error" id={`${id}-ask`} role="alert">{L.ask}</p>}
      </fieldset>
      <p className="sk-fit__result" role="status" data-fits={r.fits ? 'yes' : 'no'}>
        <b>{L.fits(r.fits)}</b>{L.takes(r.litres, name, litres, r.share)}{L.tip(r.fits)}
      </p>
      <p className="xs muted">{L.presets()}</p>
    </div>
  );
}
