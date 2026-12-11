'use client';
import { useEffect, useState } from 'react';
import { playMoment } from '@/features/motion/moment';

// Delight on a finished rental (queue 241): the first time this device sees a closed booking, the route draws (the "route" moment) and the
// heading bursts like "Booking confirmed" does (the motion kit's data-mo-burst). Once per booking per device; nothing with reduced motion.
export function TripDoneOnce({ number }: { number: string }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const k = `cc-trip-done:${number}`;
    try { if (localStorage.getItem(k)) return; localStorage.setItem(k, '1'); } catch { return; }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- shown once per trip, decided in the browser only
    setOn(true);
    playMoment('route');
  }, [number]);
  if (!on) return null;
  return <div className="pt-ok" role="status" data-testid="trip-done"><h2 className="d3" data-mo-burst="">Trip complete</h2><p>Thank you for renting with us. Your receipt is below, and a review helps the next renter.</p></div>;
}
