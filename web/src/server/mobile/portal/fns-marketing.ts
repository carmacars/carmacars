import 'server-only';
import type { PortalFn } from './fns';
import { staffDo, staffRead, uploadR48Plate, uploadSceneReference } from '@/server/actions/staff-tools';
import { deleteSamplePhoto, saveAdminAccess, setSamplePhotoActive, uploadSamplePhoto } from '@/server/actions/samples-access';
import { regenerateCalendarPost, writeCalendarMonth } from '@/server/actions/social-calendar';
import { connectPartnerCrm, syncPartnerCrmNow, testPartnerCrmAction } from '@/server/actions/partner-crm';
import { outsideReviewAdd } from '@/server/actions/outside-reviews';
import { vaAct } from '@/server/actions/va';
import { photoUrl } from '@/lib/photo';
import { NextRequest } from 'next/server';

// REQ-842 slice 5: named portal buttons of this area (see ./fns.ts). One line each: the app's name, the website's action.
// A file from the phone comes as p.file = { b64, name, type }; it is made a form with the field name the action reads.
type Pic = { b64: string; name: string; type: string };
const form = (p: Record<string, unknown>, field: string) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(p)) if (k !== 'file' && k !== 'proof' && v !== undefined && v !== null) f.set(k, String(v));
  const x = p.file as Pic | undefined;
  if (x) f.set(field, new File([Uint8Array.from(atob(x.b64), (c) => c.charCodeAt(0))], x.name, { type: x.type }));
  return f;
};
const proofForm = (p: Record<string, unknown>) => { const f = form(p, 'proof'); const x = p.proof as Pic | undefined; if (x) f.set('proof', new File([Uint8Array.from(atob(x.b64), (c) => c.charCodeAt(0))], x.name, { type: x.type })); return f; };
// the website's own route handlers, called with the form the page would send
const route = async (h: (r: Request) => Promise<Response>, f: FormData | string) => (await h(new Request('https://app.invalid/', { method: 'POST', body: f, headers: typeof f === 'string' ? { 'content-type': 'application/json' } : {} }))).json();
// a route's GET answer (an image or a ZIP) as the bytes the app saves or draws: { b64, type }
const bytesOf = async (h: (r: NextRequest, c: never) => Promise<Response>, url: string, c?: unknown) => {
  const r = await h(new NextRequest(`https://app.invalid${url}`), c as never);
  if (!r.ok) return { ok: false, code: 'not_found', message: 'The file could not be read.' };
  return { ok: true, data: { b64: Buffer.from(await r.arrayBuffer()).toString('base64'), type: r.headers.get('content-type') ?? 'application/octet-stream' } };
};
// the deck pages the website prints to PDF: each page's own markup, drawn on the server

export const FNS: Record<string, PortalFn> = {
  'marketing.staffRead': (p) => staffRead(p.what as never, (p.p as never) ?? {}),
  'marketing.staffDo': (p) => staffDo(p.action as string, (p.p as never) ?? {}, (p.refresh as never) ?? []),
  'marketing.photoBase': async () => ({ ok: true, data: { base: photoUrl('').replace(/\/$/, '') } }),
  'marketing.uploadSamplePhoto': (p) => uploadSamplePhoto(form(p, 'file')),
  'marketing.setSamplePhotoActive': (p) => setSamplePhotoActive(p.id as string, p.active as boolean),
  'marketing.deleteSamplePhoto': (p) => deleteSamplePhoto(p.id as string),
  'marketing.saveAdminAccess': (p) => saveAdminAccess(p.text as string),
  'marketing.uploadR48Plate': (p) => uploadR48Plate(form(p, 'file')),
  'marketing.uploadSceneReference': (p) => uploadSceneReference(form(p, 'file')),
  'marketing.writeCalendarMonth': (p) => writeCalendarMonth(p.month as string),
  'marketing.regenerateCalendarPost': (p) => regenerateCalendarPost(p.month as string, p.id as string),
  'marketing.connectPartnerCrm': (p) => connectPartnerCrm(p.partnerId as string, p.token as string, p.locationId as string),
  'marketing.testPartnerCrm': (p) => testPartnerCrmAction(p.partnerId as string),
  'marketing.syncPartnerCrmNow': (p) => syncPartnerCrmNow(p.partnerId as string),
  'marketing.outsideReviewAdd': (p) => outsideReviewAdd(proofForm(p)),
  'marketing.vaAct': (p) => vaAct(p.action as string, (p.p as never) ?? {}, (p.refresh as never) ?? []),
  'marketing.geminiSource': async (p) => bytesOf((await import('@/app/api/admin/gemini-studio/source/route')).GET, `/api/admin/gemini-studio/source?bucket=${encodeURIComponent(String(p.bucket))}&path=${encodeURIComponent(String(p.path))}`),
  'marketing.cutoutOriginal': async (p) => bytesOf((await import('@/app/api/listing/cutout/route')).GET as never, `/api/listing/cutout?photo=${encodeURIComponent(String(p.photo))}&part=original`),
  'marketing.marketingZip': async (p) => bytesOf((await import('@/app/api/marketing-photos/[vehicle]/route')).GET, `/api/marketing-photos/${encodeURIComponent(String(p.vehicle))}${p.pick ? `?pick=${encodeURIComponent(String(p.pick))}` : ''}`, { params: Promise.resolve({ vehicle: String(p.vehicle) }) }),
  'marketing.geminiFill': async () => route((await import('@/app/api/admin/gemini-studio/fill/route')).POST, JSON.stringify({ cars: 3 })),
  'marketing.geminiPaste': async (p) => route((await import('@/app/api/admin/gemini-studio/paste/route')).POST, form({ [p.kind === 'view' ? 'photo' : 'copy']: p.id, file: p.file }, 'image')),
  'marketing.uploadSocialImage': async (p) => route((await import('@/app/api/social/image/route')).POST, form(p, 'file')),
  'marketing.uploadSocialVideo': async (p) => route((await import('@/app/api/social/video/route')).POST, form(p, 'file'))
};
