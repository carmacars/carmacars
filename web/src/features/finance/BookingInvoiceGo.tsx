'use client';
import { useRouter } from 'next/navigation';
import { WhyDisabled } from '@/components/WhyDisabled';
import { useState } from 'react';

// REQ-586: open one booking's invoice (its lines, fees and payments sit on the booking page) from the Invoices tab.
export function BookingInvoiceGo({ bookingBase }: { bookingBase: string }) {
  const r = useRouter();
  const [n, setN] = useState('');
  const go = (e: React.FormEvent) => { e.preventDefault(); const v = n.trim().toUpperCase(); if (v) r.push(`${bookingBase}/${encodeURIComponent(v)}`); };
  return (
    <form className="row" style={{ gap: 'var(--s-2)', flexWrap: 'wrap', alignItems: 'center' }} onSubmit={go} aria-label="Open a booking invoice">
      <input className="input" value={n} onChange={(e) => setN(e.target.value)} placeholder="Booking number, e.g. CC-10819" aria-label="Booking number" data-testid="invoice-booking-number" />
      <button className="btn btn--primary btn--sm" type="submit" aria-describedby="inv-why" disabled={!n.trim()} data-testid="invoice-booking-open">Open booking invoice</button><WhyDisabled id="inv-why" why={!n.trim() && 'Type the booking number first.'} />
    </form>
  );
}
