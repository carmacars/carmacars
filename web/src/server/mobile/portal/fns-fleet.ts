import 'server-only';
import type { PortalFn } from './fns';
import { calendarAct, calendarSyncNow } from '@/server/actions/calendar-sync';
import { prepDo } from '@/server/actions/field-work';
import { offersDo, offersRead } from '@/server/actions/offers';
import { deliveryDistance, draftClose, draftSave, supplyRead } from '@/server/actions/supply';
import { onboardingPhotoAdd, onboardingPhotoRemove, onboardingPhotoReplace, onboardingPhotoReview, vinListCreate, vinListPreview } from '@/server/actions/onboarding';
import { filePermit } from '@/server/actions/ops-uploads';
import { POST as handoverPhoto } from '@/app/api/handover-photo/route';
import { POST as oldPhoto } from '@/app/api/old-photos/route';
import { POST as oldPhotoPlate } from '@/app/api/old-photos/plate/route';
import { POST as oldPhotoSuggest } from '@/app/api/old-photos/suggest/route';
import { POST as dashRead } from '@/app/api/handover/dash-read/route';
import { handoverFieldPeople } from '@/server/actions/self-handover';
import { POST as permitRead } from '@/app/api/permit/read/route';
import { POST as vinRead } from '@/app/api/vin/read/route';
import { GET as addressSuggest } from '@/app/api/address/route';
import { codeOf } from '@/features/mobile-api/respond';
import { dataUrl, formOf } from './upload';
import { staffDo } from '@/server/actions/staff-tools';

// REQ-842 slice 5 (fleet): named portal buttons of this area (see ./fns.ts). One line each: the app's name, the website's action.
// The file steps (portal.upload, ./upload.ts): the website's own route or action with the form the browser would post.
const HOST = 'https://app.carmacars.invalid';
const route = async (h: (r: Request) => Promise<Response>, path: string, body: FormData | Record<string, unknown>) => {
  const res = await h(new Request(`${HOST}${path}`, body instanceof FormData ? { method: 'POST', body } : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));
  const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return res.ok && j.ok !== false ? { ok: true as const, data: j } : { ok: false as const, code: codeOf(res.status), message: String(j.message ?? j.error ?? 'The upload did not finish. Try again.') };
};
const groups = (v: unknown) => { try { return JSON.parse(String(v ?? '[]')) as unknown; } catch { return []; } };

export const FNS: Record<string, PortalFn> = {
  'fleet.calendarAct': (p) => calendarAct(p.action as never, p.p as never),
  'fleet.calendarSyncNow': (p) => calendarSyncNow(p.id as string),
  'fleet.prepDo': (p) => prepDo(p.action as never, p.p as never),
  'fleet.offersRead': (p) => offersRead(p.what as never, p.p as never),
  'fleet.offersDo': (p) => offersDo(p.action as never, p.p as never, p.refresh as never),
  'fleet.supplyRead': (p) => supplyRead(p.what as never, p.p as never),
  'fleet.draftSave': (p) => draftSave(p.draft as never),
  'fleet.draftClose': (p) => draftClose(p.id as string, p.status as never),
  'fleet.addressSuggest': async (p) => (await addressSuggest(new Request(`${HOST}/api/address?q=${encodeURIComponent(String(p.q ?? ''))}&s=${encodeURIComponent(String(p.session ?? ''))}`))).json(),
  'fleet.deliveryDistance': (p) => deliveryDistance(p.placeId as string, p.session as string | undefined),
  'fleet.onboardingPhotoRemove': (p) => onboardingPhotoRemove(p.id as string, p.reason as string, p.paths as never),
  'fleet.onboardingPhotoReview': (p) => onboardingPhotoReview(p.id as string, p.decision as never, p.note as string, p.paths as never),
  'fleet.vinListPreview': (p) => vinListPreview(p.ownerId as string, p.vins as never),
  'fleet.vinListCreate': (p) => vinListCreate(p.ownerId as string, p.rows as never, p.paths as never),
  'fleet.staffDo': (p) => staffDo(p.action as string, p.p as never, p.refresh as never),
  'fleet.checkin_photo': (p) => route(handoverPhoto, '/api/handover-photo', formOf(p)),
  'fleet.old_photo': (p) => route(oldPhoto, '/api/old-photos', formOf(p)),
  'fleet.old_photo_plate': (p) => route(oldPhotoPlate, '/api/old-photos/plate', { image: dataUrl(p.file) }),
  'fleet.old_photo_suggest': (p) => route(oldPhotoSuggest, '/api/old-photos/suggest', { groups: groups(p.groups) }),
  // REQ-1120: the catch-up's dashboard read of one photo, and the field people a lead may tag
  'fleet.catchup_dash': (p) => route(dashRead, '/api/handover/dash-read', { booking: String(p.booking ?? ''), image: dataUrl(p.file) }),
  'fleet.fieldPeople': async () => ({ ok: true, data: await handoverFieldPeople() }),
  'fleet.onboarding_photo_add': (p) => onboardingPhotoAdd(formOf(p)),
  'fleet.onboarding_photo_replace': (p) => onboardingPhotoReplace(formOf(p)),
  'fleet.vin_read': (p) => route(vinRead, '/api/vin/read', { image: dataUrl(p.file) }),
  'fleet.permit_read': (p) => route(permitRead, '/api/permit/read', { image: dataUrl(p.file) }),
  'fleet.permit_file': (p) => filePermit(formOf(p))
};
