import 'server-only';
import type { PortalFn } from './fns';
import { fileOf as file, formOf as form } from './form';

// REQ-842 slice 2: named portal buttons of this area (see ./fns.ts). One line each: the app's name, the website's action.
// A file from the app comes as { name, type, b64 } and is made a File again; a website route the web component fetches is
// called as the web component calls it (the same handler, as the signed-in person of the mobile call).
type Route = { POST: (r: Request) => Promise<Response> };
const post = async (m: Promise<Route>, body: FormData | string) => {
  const r = await (await m).POST(new Request('https://app.local/api', { method: 'POST', body, ...(typeof body === 'string' ? { headers: { 'content-type': 'application/json' } } : {}) }));
  return { status: r.status, ...((await r.json().catch(() => ({ ok: false, message: 'The server did not answer.' }))) as Record<string, unknown>) };
};
const refresh = (p: Record<string, unknown>) => (p.refresh as string[] | undefined) ?? [];

export const FNS: Record<string, PortalFn> = {
  // REQ-1131: a car's tire size and season (TiresForm)
  'cars.setTires': async (p) => (await import('@/server/actions/self-handover')).setVehicleTires(p as never),
  // REQ-1180: a tracker a customer claimed by mistake goes back to stock (ReleaseButton)
  'cars.trackerRelease': async (p) => (await import('@/server/actions/tracker-customer-admin')).releaseCustomerTracker(String(p.id ?? '')),
  // listings
  'cars.listingProgress': async (p) => (await import('@/server/actions/listing')).listingProgress(p.intakes as never),
  'cars.listingSteps': async (p) => (await import('@/server/actions/listing')).listingSteps(p.intake as never),
  'cars.listingRetryJob': async (p) => (await import('@/server/actions/listing')).listingRetryJob(p.job as never, refresh(p)),
  'cars.listingFromHandover': async (p) => (await import('@/server/actions/listing')).listingFromHandover(p.vehicle as never, refresh(p)),
  'cars.listingCapture': async (p) => (await import('@/server/actions/listing')).listingCapture(p.intake as never),
  'cars.listingPhotoRemove': async (p) => (await import('@/server/actions/listing')).listingPhotoRemove(p.photo as never, refresh(p)),
  'cars.listingSubmit': async (p) => (await import('@/server/actions/listing')).listingSubmit(p.intake as never, refresh(p)),
  'cars.listingUpload': async (p) => post(import('@/app/api/listing/upload/route'), form({ intake: p.intake, shot: p.shot, width: p.width, height: p.height, file: file(p.file) })),
  'cars.listingPlateUndo': async (p) => post(import('@/app/api/listing/plate/route'), form({ photo: p.photo, undo: p.undo })),
  // REQ-844: the plate and cut-out editors: the app sends what was drawn, the server makes the pixels
  'cars.plateSuggest': async (p) => (await import('@/server/mobile/listing-photo')).plateSuggest(p),
  'cars.plateCover': async (p) => (await import('@/server/mobile/listing-photo')).plateCover(p),
  'cars.cutoutInfo': async (p) => (await import('@/server/mobile/listing-photo')).cutoutInfo(p),
  'cars.cutoutMask': async (p) => (await import('@/server/mobile/listing-photo')).cutoutMask(p),
  'cars.cutoutPart': async (p) => (await import('@/server/mobile/listing-photo')).cutoutPart(p),
  'cars.cutoutStudio': async (p) => (await import('@/server/mobile/listing-photo')).cutoutStudio(p),
  'cars.cutoutSave': async (p) => (await import('@/server/mobile/listing-photo')).cutoutSave(p),
  'cars.listingRecompose': async (p) => post(import('@/app/api/listing/recompose/route'), JSON.stringify(p)),
  'cars.staffDo': async (p) => (await import('@/server/actions/staff-tools')).staffDo(p.action as never, (p.p ?? {}) as never, refresh(p)),
  'cars.ownerHandoffOnce': async (p) => (await import('@/server/actions/self-handover')).ownerHandoffOnce((p.p ?? {}) as never, refresh(p), String(p.key ?? '')),
  'cars.staffRead': async (p) => (await import('@/server/actions/staff-tools')).staffRead(p.what as never, (p.p ?? {}) as never),
  'cars.photoUrls': async (p) => ({ ok: true, data: ((p.paths ?? []) as string[]).map((await import('@/lib/photo')).photoUrl) }),
  'cars.driveImportStart': async (p) => (await import('@/server/actions/drive-import')).driveImportStart(p.link as never, (p.vehicle ?? null) as never, p.submit as never),
  'cars.driveImportGet': async (p) => (await import('@/server/actions/drive-import')).driveImportGet(p.id as never),
  'cars.driveImportList': async (p) => (await import('@/server/actions/drive-import')).driveImportList((p.vehicle ?? null) as never),
  'cars.driveImportCars': async () => (await import('@/server/actions/drive-import')).driveImportCars(),
  'cars.driveImportConfirm': async (p) => (await import('@/server/actions/drive-import')).driveImportConfirm(p.id as never, p.rows as never, p.submit as never),
  'cars.driveImportCancel': async (p) => (await import('@/server/actions/drive-import')).driveImportCancel(p.id as never),
  'cars.driveImportRetry': async (p) => (await import('@/server/actions/drive-import')).driveImportRetry(p.id as never, refresh(p)),
  // a vehicle
  'cars.seoAct': async (p) => (await import('@/server/actions/seo')).seoAct(p.action as never, (p.p ?? {}) as never, refresh(p)),
  'cars.saveRegistration': async (p) => (await import('@/server/actions/vehicle-registration')).saveRegistration(p as never),
  'cars.uploadVehicleDocument': async (p) => (await import('@/server/actions/vehicle-registration')).uploadVehicleDocument(form({ vehicle: p.vehicle, kind: p.kind, number: p.number, issued_on: p.issued_on, expires_on: p.expires_on, file: file(p.file) })),
  'cars.deleteVehicle': async (p) => (await import('@/server/actions/supply')).deleteVehicle(p.vehicle as never, p.confirm as never),
  'cars.deleteSampleCars': async (p) => (await import('@/server/actions/supply')).deleteSampleCars(p.confirm as never),
  'cars.rateCheck': async (p) => (await import('@/server/actions/rates')).rateCheck(p as never),
  'cars.rateSave': async (p) => (await import('@/server/actions/rates')).rateSave((p.p ?? {}) as never, refresh(p)),
  'cars.saveOwnerPriceLimits': async (p) => (await import('@/server/actions/owner')).saveOwnerPriceLimits(p as never),
  'cars.carTermsChange': async (p) => (await import('@/server/actions/owner-billing')).carTermsChange(p.t as never, refresh(p)),
  'cars.carPaySet': async (p) => (await import('@/server/actions/owner-billing')).carPaySet(p.t as never, refresh(p)),
  'cars.carModeChange': async (p) => (await import('@/server/actions/owner-billing')).carModeChange(p.t as never, refresh(p)),
  'cars.carTermsCancel': async (p) => (await import('@/server/actions/owner-billing')).carTermsCancel(p.t as never, refresh(p)),
  'cars.governmentFormsMakeAgain': async (p) => (await import('@/server/actions/onboarding')).governmentFormsMakeAgain(p.vehicle as never, refresh(p), p.discard as never),
  'cars.receiptUpload': async (p) => post(import('@/app/api/staff/profit-extras/route'), form({ vehicle: p.vehicle, file: file(p.file) })),
  'cars.handoverPhoto': async (p) => post(import('@/app/api/handover-photo/route'), form({ scope: p.scope, id: p.id, file: file(p.file) })),
  'cars.maintCar': async (p) => (await import('@/server/actions/maintenance')).maintCar(p.vehicle as never),
  'cars.recordService': async (p) => (await import('@/server/actions/maintenance')).recordService(form({ p: JSON.stringify(p.p), receipt: p.receipt ? file(p.receipt) : undefined })),
  // others
  'cars.supplyDo': async (p) => (await import('@/server/actions/supply')).supplyDo(p.action as never, (p.p ?? {}) as never, refresh(p)),
  'cars.sampleCars': async (p) => (await import('@/server/actions/supply')).sampleCars(p.action as never),
  'cars.vinFacts': async (p) => (await import('@/server/actions/vin')).vinFacts(p.vin as never),
  'cars.vinClassHint': async (p) => (await import('@/server/actions/vin')).vinClassHint(p as never),
  'cars.vinClassOptions': async () => (await import('@/server/actions/vin')).vinClassOptions(),
  'cars.vinModels': async (p) => (await import('@/server/actions/vin')).vinModels(p.make as never, p.year as never),
  'cars.findPoundPins': async (p) => (await import('@/server/actions/pound')).findPoundPins(refresh(p))
};
