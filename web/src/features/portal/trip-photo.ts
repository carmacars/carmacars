import type { Photo } from '@/lib/types';

/** The car's photo for a booking: the photo of the car booked (0152; its sample photo when it has none), else the
 *  listing's cover, else none (the page then shows the car outline of lib/car-placeholder.ts, REQ-011). */
export const tripPhoto = (photos: Record<string, Photo> | null, b: { vehicle_id: string }, cover?: Photo | null): Photo | null =>
  photos?.[b.vehicle_id] ?? cover ?? null;
