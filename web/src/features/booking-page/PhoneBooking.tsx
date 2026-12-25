'use client';
import type { ReactNode } from 'react';
import type { CarPic, PhonePill } from '../phone/Phone';

export interface PhoneBookingProps {
  number: string; status: string; pills: PhonePill[]; pic: CarPic | null; car: { name: string; sub: string | null; href: string | null } | null;
  renter: { name: string; href: string | null } | null; /** Call and Text */ contact?: ReactNode;
  /** the way from request to closed: the step it is at (-1: off the way) */ at: number; steps: string[];
  from: { day: string; time: string; place: string }; to: { day: string; time: string; place: string };
  facts: Array<{ icon: string; value: string; label: string }>;
  step: { text: string; who: string; essentials?: Array<{ key: string; label: string; done: boolean }> | null; action?: { label: string; href: string; testId?: string } | null } | null;
  /** the button that comes before the step's own (Returned, Verify licence) */ main?: ReactNode;
  acts: Array<{ label: string; say: string; href: string; icon: string; testId?: string }>;
}
/** REQ-1323: the top of one booking in the app (apps/carmacars-native/src/ui/screen/c/features/booking-page): the car on its
 *  stage with the next step and the screen's one red button, who has it, from when to when, and round buttons for the rest.
 *  The website shows its own head and summary, the children, unchanged. */
export function PhoneBooking({ children }: PhoneBookingProps & { children?: ReactNode }) { return <>{children}</>; }
