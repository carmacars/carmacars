'use client';
import type { ReactNode } from 'react';

// REQ-1323: what the app draws in place of a table, a header or a card (apps/carmacars-native/src/ui/clients/phone).
// On the website each of these shows its children unchanged; the props carry only what a phone row needs and the page's
// tree did not have (the car's picture, one state, one figure).
export interface CarPic { /** the car's side cutout, for a car with no photo */ cut: string | null; /** the photo of its card on the website (REQ-1425) */ photo: string | null; /** the cutout again, for bigPic (lib/car-pic.ts) */ big?: string | null }
export type PillTone = 'grey' | 'red' | 'ok' | 'warn' | 'ink';
export interface PhonePill { label: string; tone?: PillTone }
export interface PhoneRow {
  id: string; href: string; title: string; sub?: string | null; /** a second quiet line */ note?: string | null; pic?: CarPic | null;
  right?: string | null; rightSub?: string | null; pills?: PhonePill[]; testId?: string;
  /** what the list can be ordered by, one value for each name in `sorts` */ by?: Array<string | number | null>;
}
export interface PhoneSort { label: string; desc?: boolean }

/** A list of things as raised rows, a picture before each. */
export function PhoneRows({ children }: { rows: PhoneRow[]; sorts?: PhoneSort[]; /** REQ-1356: the car of each row (carRefs of the list), for the car filter */ cars?: Array<string | null> | null; testId?: string; children?: ReactNode }) { return <>{children}</>; }
/** A card that is not the page's first job: one row with its name, opened with a tap. `rows` are shown in place of the children. */
export function PhoneFold({ children }: { title: string; hint?: string | null; count?: number | null; icon?: string; urgent?: boolean; open?: boolean; rows?: PhoneRow[]; testId?: string; children?: ReactNode }) { return <>{children}</>; }
/** The head of one car's page: the car on its stage, its name and the few facts that name it. */
export function PhoneCar({ children }: { name: string; sub?: string | null; pic?: CarPic | null; pills?: PhonePill[]; facts?: Array<{ icon: string; value: string; label: string }>; children?: ReactNode }) { return <>{children}</>; }
/** At most four figures at the top of a page, each a raised tile that opens what it counts. */
export function PhoneFigures({ children }: { items: Array<{ key: string; icon: string; value: string | number; label: string; urgent?: boolean; href?: string; testId?: string }>; children?: ReactNode }) { return <>{children}</>; }
