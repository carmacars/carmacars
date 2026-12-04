'use client';
import { useSearchParams } from 'next/navigation';

// REQ-574: the customer tablet's "Request sent" page hides the site header and footer (?kiosk=1). Read on the client so the
// page itself stays static.
export function KioskHide() {
  const on = useSearchParams().get('kiosk') === '1';
  return on ? <style>{'.site-header, .site-footer { display: none !important; }'}</style> : null;
}
