'use client';
import { useEffect } from 'react';
import { installSearchableSelects } from './searchable-select';

/** REQ-1444: every drop-down of the site and the portals is searchable (searchable-select.ts). Mounted once, in the root layout. */
export function SearchableSelects() {
  useEffect(() => installSearchableSelects(), []);
  return null;
}
