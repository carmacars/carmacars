'use client';
import { useId, useState } from 'react';
import { bagsFit, BAG_PRESETS, type Bag } from './luggage';

// REQ-678 ("luggage with a fit tool"): add your bags and see whether their volume fits the car's luggage space. The preset
// sizes are Air Canada's published limits (luggage.ts); a bag of your own is typed in centimetres. Volume only: the page says
// that shape matters too.
export function LuggageFit({ litres, name }: { litres: number; name: string }) {
  const id = useId();
  const [bags, setBags] = useState<Bag[]>([{ ...BAG_PRESETS[1]!, n: 2 }, { ...BAG_PRESETS[0]!, n: 1 }]);
  const [own, setOwn] = useState({ l: '', w: '', h: '' });
  const r = bagsFit(bags, litres);
  const set = (i: number, n: number) => setBags((xs) => xs.map((b, k) => (k === i ? { ...b, n: Math.max(0, Math.min(20, n)) } : b)));
  const addOwn = () => {
    const [l, w, h] = [Number(own.l), Number(own.w), Number(own.h)];
    if (![l, w, h].every((v) => Number.isFinite(v) && v > 0 && v <= 200)) return;
    setBags((xs) => [...xs, { label: `Your bag, ${l} x ${w} x ${h} cm`, l, w, h, n: 1, source: null }]);
    setOwn({ l: '', w: '', h: '' });
  };
  return (
    <div className="sk-fit" data-testid="luggage-fit">
      <ul className="sk-fit__list">
        {bags.map((b, i) => (
          <li key={`${b.label}-${i}`} className="sk-fit__row">
            <span className="sk-fit__label">{b.label}<span className="xs muted"> ({b.l} x {b.w} x {b.h} cm)</span></span>
            <span className="sk-fit__qty">
              <button type="button" className="btn btn--ghost btn--sm" aria-label={`One less: ${b.label}`} onClick={() => set(i, b.n - 1)}>-</button>
              <output aria-live="polite">{b.n}</output>
              <button type="button" className="btn btn--ghost btn--sm" aria-label={`One more: ${b.label}`} onClick={() => set(i, b.n + 1)}>+</button>
            </span>
          </li>
        ))}
      </ul>
      <fieldset className="sk-fit__own">
        <legend className="small">Your own bag, in cm</legend>
        {(['l', 'w', 'h'] as const).map((k) => (
          <label key={k} htmlFor={`${id}-${k}`} className="small">{k === 'l' ? 'Length' : k === 'w' ? 'Width' : 'Height'}
            <input id={`${id}-${k}`} className="input" inputMode="numeric" value={own[k]} onChange={(e) => setOwn((o) => ({ ...o, [k]: e.target.value.replace(/[^\d.]/g, '') }))} />
          </label>
        ))}
        <button type="button" className="btn btn--sm" onClick={addOwn}>Add the bag</button>
      </fieldset>
      <p className="sk-fit__result" role="status" data-fits={r.fits ? 'yes' : 'no'}>
        <b>{r.fits ? 'Fits by volume.' : 'Too much by volume.'}</b> Your bags take about {r.litres} L of the {name}&apos;s {litres} L ({r.share}%).
        {r.fits ? ' Soft bags fill corners best; hard cases may not use every litre.' : ' Try fewer bags or a bigger car.'}
      </p>
      <p className="xs muted">Preset sizes: Air Canada&apos;s published size limits ({BAG_PRESETS.map((b) => b.label.toLowerCase()).join(', ')}). The luggage space is the measure on this page.</p>
    </div>
  );
}
