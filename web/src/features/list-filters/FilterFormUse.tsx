'use client';
import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { formFilters } from './use-counts';

// REQ-453 ("each remaining filter has a count of uses"): the filter forms that are not the shared filter bar (a date range,
// a visitor history form, a timesheet) count too. One listener in the portal frame: a GET form sent on this page counts the
// names of its filled fields (never their values) under the page's address. The shared bar (.lf) counts itself
// (RememberFilters), so it is left out here.
export function FilterFormUse() {
  const path = usePathname();
  useEffect(() => {
    const on = (e: SubmitEvent) => {
      const f = e.target;
      if (!(f instanceof HTMLFormElement) || f.method !== 'get' || f.closest('.lf')) return;
      try {
        const names = formFilters(f.elements);
        if (!names.length) return;
        const list = (path ?? '/').toLowerCase().replace(/^\/+/, '').replace(/[^a-z0-9_.:-]/g, '-').slice(0, 60) || 'home';
        void fetch('/api/filter-use', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ list, filters: names }), keepalive: true }).catch(() => undefined);
      } catch { /* a count never blocks a search */ }
    };
    document.addEventListener('submit', on, true);
    return () => document.removeEventListener('submit', on, true);
  }, [path]);
  return null;
}
