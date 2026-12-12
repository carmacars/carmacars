'use client';
import { useState } from 'react';
import { useCarList } from './use-list';
import { FLEET } from '@/features/fleet/fleet-copy';
const W = FLEET.card;

// Save and Compare on a car card (REQ-658), side by side on the photo's corner: Save a heart, Compare a small pill. Both are plain buttons with a pressed state, so a screen reader hears "Save
// Honda Civic, pressed". The 5th compare says why it was refused.
export function CarListActions({ slug, name }: { slug: string; name: string }) {
  const saved = useCarList('saved');
  const cmp = useCarList('compare');
  const [full, setFull] = useState(false);
  const isSaved = saved.list.includes(slug), isCmp = cmp.list.includes(slug);
  return (
    <div className="car-actions" data-testid="car-actions">
      <button type="button" className="car-actions__btn car-actions__btn--icon" aria-pressed={isSaved} onClick={() => saved.flip(slug)} title={isSaved ? W.saved : W.save}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 16.5S3 12 3 7.5A3.5 3.5 0 0 1 10 6a3.5 3.5 0 0 1 7 1.5c0 4.5-7 9-7 9z" fill={isSaved ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.6" /></svg>
        <span className="vh">{isSaved ? W.saved : W.save} {name}</span>
      </button>
      <button type="button" className="car-actions__btn" aria-pressed={isCmp} onClick={() => setFull(!cmp.flip(slug))}>
        {isCmp ? W.inCompare : W.compare}<span className="vh"> {name}</span>
      </button>
      {full && <p className="car-actions__note small" role="status">{W.full}</p>}
    </div>
  );
}
