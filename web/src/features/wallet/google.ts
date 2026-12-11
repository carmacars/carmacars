// The stamp card as a Google Wallet loyalty object (queue 240). No imports: Worker and `node --test`. The server signs
// the "Save to Google Wallet" JWT and updates the object (src/server/google-wallet.ts).
import type { LoyaltyFacts } from './pkpass';

export const GOOGLE_WALLET_CLASS = 'carmacars_stamp_card';
const clean = (s: string) => s.replace(/[^A-Za-z0-9._-]/g, '_');
export const googleClassId = (issuer: string) => `${issuer}.${GOOGLE_WALLET_CLASS}`;
export const googleObjectId = (issuer: string, userId: string) => `${issuer}.${clean(userId)}`;

export function googleClass(issuer: string, site: string): Record<string, unknown> {
  return {
    id: googleClassId(issuer), issuerName: 'CarmaCars', programName: 'CarmaCars stamp card', reviewStatus: 'UNDER_REVIEW',
    hexBackgroundColor: '#0a0a0a', programLogo: { sourceUri: { uri: `${site.replace(/\/$/, '')}/icons/icon-192.png` }, contentDescription: { defaultValue: { language: 'en-CA', value: 'CarmaCars' } } }
  };
}

/** The object's changing parts (what a stamp changes); used whole for the save link and alone for the update. */
export function googleObjectFields(f: LoyaltyFacts): Record<string, unknown> {
  return {
    state: 'ACTIVE',
    accountName: f.tier,
    loyaltyPoints: { label: 'Stamps', balance: { string: `${f.stamps} of ${f.of}` } },
    secondaryLoyaltyPoints: { label: 'Points', balance: { int: Math.max(0, Math.round(f.points)) } },
    barcode: { type: 'QR_CODE', value: f.referralUrl, alternateText: 'Share to refer a friend' },
    textModulesData: [{ id: 'stamps', header: 'Your card', body: f.row }, { id: 'how', header: 'How it works', body: `Every finished trip booked direct adds a stamp. ${f.of} stamps fill a card. Points come off your next rental.` }]
  };
}

export function googleObject(issuer: string, userId: string, f: LoyaltyFacts): Record<string, unknown> {
  return { id: googleObjectId(issuer, userId), classId: googleClassId(issuer), ...googleObjectFields(f) };
}

export const b64url = (b: Uint8Array | string): string => {
  const u = typeof b === 'string' ? new TextEncoder().encode(b) : b;
  let s = ''; for (const x of u) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

/** The claims of the save link: the class and the object travel inside the signed token. */
export function saveClaims(email: string, origin: string, cls: Record<string, unknown>, obj: Record<string, unknown>, now: number): Record<string, unknown> {
  return { iss: email, aud: 'google', typ: 'savetowallet', iat: Math.floor(now / 1000), origins: [origin], payload: { loyaltyClasses: [cls], loyaltyObjects: [obj] } };
}
