import 'server-only';
import { compareVersions } from '@/features/mobile-api/contract';
import { mobileApp } from './context';
import { PUBLIC_HOST, sitePathOf } from '@/features/signing/site-path';

// REQ-1438: the store app up to 1.0.38 cannot sign. In person it starts no signing session, and a renter's initials go as
// typed text, which the database refuses (both are right to be refused). Until those phones update, the server leads them to
// the website's own signing page in the app's browser. The first app that signs by itself:
const SIGNS_FROM = '1.0.39';
/** True while a call of an app that cannot sign is running. 1.0.0 is a build without a version (the previews and tests). */
export function signsOnSite(): boolean {
  const v = mobileApp();
  return !!v && /^\d+\.\d+\.\d+$/.test(v) && v !== '1.0.0' && compareVersions(v, SIGNS_FROM) < 0;
}
/** A view of the app with the links of one booking's Sign and pay going to the website while that booking waits for a signature. */
export function signOnSite<T>(view: T, number: string, waits: boolean): T {
  if (!waits || !signsOnSite()) return view;
  const page = `/account/bookings/${number}/checkout`;
  return JSON.parse(JSON.stringify(view).replaceAll(`"${page}"`, `"${sitePathOf(page)}"`)) as T;
}
export const signOnSiteWords = (number?: string): string =>
  `Please sign on our website for now: open ${PUBLIC_HOST} in Safari or Chrome, sign in and open ${number ? `booking ${number}` : 'your booking'}. Signing in the app comes with its next update.`;
