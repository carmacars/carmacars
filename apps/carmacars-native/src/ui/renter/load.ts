import { forgetLoaded, useApp, useLoad } from '@/app-state';
import type { ResponseOf, RouteId } from '@/shared';

// One page of a booking from the mobile API (routes-renter.ts reads), kept on screen while a reload runs.
type Read = Extract<RouteId, `renter.${string}`>;
export function useView<I extends Read>(id: I, number: string) {
  const { api } = useApp();
  return useLoad<ResponseOf<I>>(`${id}:${number}`, () => api.call(id, { params: { number } } as never) as never);
}
/** After a write: every view of the booking and the trips read again. */
export const forgetTrip = () => { forgetLoaded('renter.'); forgetLoaded('trip'); };
