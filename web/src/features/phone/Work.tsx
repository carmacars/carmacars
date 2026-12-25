'use client';
import type { ReactNode } from 'react';
import type { CarPic, PhonePill } from './Phone';

// REQ-1323: what the app draws for the work screens (To do, Overview, a staff home, the field day, requests and leads):
// apps/carmacars-native/src/ui/clients/phone/work.tsx. On the website each of these shows its children unchanged; the
// props carry the same words with what a phone row needs beside them (a picture, an icon, one state, the row's buttons).
export interface WorkRow {
  id: string; title: string; href?: string | null; sub?: string | null; note?: string | null;
  /** what stands before it: the car's picture; with none, the person's letters, else the icon, else a line car */ pic?: CarPic | null; name?: string; icon?: string;
  /** the row's own part of the screen, large: the car on its stage */ lead?: boolean;
  urgent?: boolean; right?: string | null; /** the figure is not what is urgent */ rightCalm?: boolean; rightSub?: string | null; pills?: PhonePill[]; act?: ReactNode; testId?: string;
  /** a person's own words, in a quiet box */ quote?: string | null;
  /** the row's other buttons, behind its "..." */ more?: ReactNode;
  /** above the row, only while it is asked for: a tick */ pick?: ReactNode;
}
export interface WorkFigure { key: string; icon: string; value: string | number; label: string; hint?: string | null; urgent?: boolean; href?: string; testId?: string }
export interface WorkLink { label: string; href: string; icon: string; testId?: string }
type Kids = { children?: ReactNode };

/** The top of a work screen: the day, what the day asks in one line, at most four figures (the rest a tap away), and the
 *  page's other places behind one "more" button. */
export function PhoneTop({ children }: { /** further down a page: a section's size */ section?: boolean; day?: string; lead?: string; figures?: WorkFigure[]; /** one button beside the words */ act?: ReactNode; /** the same figures for other periods, chosen above them */ periods?: Array<[string, WorkFigure[]]>; menu?: WorkLink[]; testId?: string } & Kids) { return <>{children}</>; }
/** A titled list of rows. `grouped`: one card with a line between the rows. `fold`: closed until it is tapped. */
export function PhoneWork({ children }: { title?: string; count?: number | null; hint?: string | null; icon?: string; urgent?: boolean; action?: { label: string; href: string } | null; rows: WorkRow[]; grouped?: boolean; fold?: boolean;
  empty?: { icon: string; title: string } | null;
  /** REQ-1356: the car of each row (carRefs of the list): the app filters its rows by the car filter; `carBar` false: the page draws the one bar itself */ cars?: Array<string | null> | null; carBar?: boolean; /** how many stand in each state, over the rows: a tap shows only those */ states?: Array<{ label: string; n: number }>; testId?: string } & Kids) { return <>{children}</>; }
/** One line of a list the page draws itself (Admin > To do's areas). */
export function PhoneLine({ children }: { row: WorkRow } & Kids) { return <>{children}</>; }
/** The parts of a page in the order a phone shows them (`at` of each PhoneSlot); the website keeps its own order. */
export function PhoneOrder({ children }: Kids) { return <>{children}</>; }
/** `side`: beside the rest on a wide screen. */
export function PhoneSlot({ children }: { at: number; side?: boolean } & Kids) { return <>{children}</>; }
