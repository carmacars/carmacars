// A Google Wallet pass for a confirmed booking (the stamp card is google.ts) (REQ-351, 5845), beside the Apple pass (pkpass.ts). No imports: Worker
// and `node --test`. The "Add to Google Wallet" link is https://pay.google.com/gp/v/save/<JWT>: a JWT signed (RS256)
// with the issuer's service account that carries the event ticket class and object. After a booking change the wallet
// job updates the object with the Wallet API (PATCH), so the pass on the phone follows the booking. The signing is in
// src/server/wallet.ts (WebCrypto); this file builds every claim.

import type { PassFacts } from './pkpass';

export interface GoogleIds { issuerId: string; serviceEmail: string }

/** One class for every booking pass; one object per booking (the serial is the booking number). */
export const googleClassId = (issuerId: string) => `${issuerId}.carmacars_booking`;
export const googleObjectId = (issuerId: string, serial: string) => `${issuerId}.booking_${serial.replace(/[^A-Za-z0-9._-]/g, '_')}`;

const text = (value: string) => ({ defaultValue: { language: 'en-CA', value } });

export function googleClass(issuerId: string): Record<string, unknown> {
  return { id: googleClassId(issuerId), issuerName: 'CarmaCars', reviewStatus: 'UNDER_REVIEW', eventName: text('CarmaCars booking'), hexBackgroundColor: '#0a0a0a' };
}

export function googleObject(f: PassFacts, issuerId: string, state: 'ACTIVE' | 'INACTIVE' = 'ACTIVE'): Record<string, unknown> {
  const modules = [
    { id: 'car', header: 'Car', body: f.car },
    { id: 'pickup', header: 'Pickup', body: f.place },
    ...(f.returnPlace && f.returnPlace !== f.place ? [{ id: 'return', header: 'Return', body: f.returnPlace }] : [])
  ];
  return {
    id: googleObjectId(issuerId, f.number), classId: googleClassId(issuerId), state,
    ticketNumber: f.number,
    barcode: { type: 'QR_CODE', value: f.number, alternateText: f.number },
    validTimeInterval: { start: { date: f.pickup }, end: { date: f.ret } },
    textModulesData: modules,
    linksModuleData: { uris: [{ id: 'manage', uri: `${f.site.replace(/\/$/, '')}/account/bookings/${encodeURIComponent(f.number)}`, description: 'Your booking' }] }
  };
}

/** The claims of the "Add to Google Wallet" link (typ savetowallet). */
export function saveClaims(f: PassFacts, ids: GoogleIds, nowSec: number): Record<string, unknown> {
  return {
    iss: ids.serviceEmail, aud: 'google', typ: 'savetowallet', iat: nowSec,
    origins: [new URL(f.site).origin],
    payload: { eventTicketClasses: [googleClass(ids.issuerId)], eventTicketObjects: [googleObject(f, ids.issuerId)] }
  };
}

/** The claims of the service account's OAuth grant (the Wallet API, for the update after a change). */
export function tokenClaims(serviceEmail: string, nowSec: number): Record<string, unknown> {
  return { iss: serviceEmail, scope: 'https://www.googleapis.com/auth/wallet_object.issuer', aud: 'https://oauth2.googleapis.com/token', iat: nowSec, exp: nowSec + 3600 };
}

export function b64url(b: Uint8Array | string): string {
  const bytes = typeof b === 'string' ? new TextEncoder().encode(b) : b;
  let s = ''; for (const x of bytes) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** header.payload of an RS256 JWT: what the key signs. */
export const jwtSigningInput = (claims: Record<string, unknown>) => `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(JSON.stringify(claims))}`;
