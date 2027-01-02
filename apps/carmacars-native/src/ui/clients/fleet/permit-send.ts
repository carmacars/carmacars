import type { Client, UploadFile } from '@/api/client';
import type { Sent } from '@/logic/photo-queue';
import { File, Paths } from 'expo-file-system';
import { prepareFile } from './upload';

// REQ-1370: one registration of the pile, sent by the photo queue: its VIN and plate are read, then it is filed with them
// (the website's features/vehicles/PermitBulk.tsx). A lost connection at any point sends it again from the start.
type Read = { vin?: string | null; plate?: string | null; year?: number | null; make?: string | null; model?: string | null; confidence?: unknown; problems?: unknown };
type Answer<T> = { ok: true; data: T } | { ok: false; code?: string; message: string };
export interface Filing { status: string; already?: boolean; vehicle_name?: string | null; matched_by?: string | null; note?: string | null; suggested_vehicle_id?: string | null; read?: boolean }

export async function sendPermit(c: Client, file: UploadFile, fields: Record<string, string>): Promise<Sent> {
  const step = (f: UploadFile, x: Record<string, string>) => c.upload('portal.upload', {}, f, x) as Promise<unknown>;
  // a reader that is down ('busy') does not hold the paper back: it is filed unread and its car is picked by hand
  const lost = (r: Answer<unknown>) => !r.ok && !!r.code && !['refused', 'invalid', 'busy'].includes(r.code);
  const failed = (r: Answer<unknown>): Sent => (r.ok ? { ok: true, key: '' } : { ok: false, code: r.code ?? 'refused', message: r.message || 'The upload did not finish. Try again.' });
  // a PDF is filed as it is; its first page (a scan's JPEG, from the server) is what is read
  let shot: UploadFile | null = file;
  let page: File | null = null;
  if (file.type === 'application/pdf') {
    const r = await step(file, { action: 'claims.pdfRead', maxPages: '1' }) as Answer<{ scans?: Array<string | null> }>;
    if (lost(r)) return failed(r);
    const jpeg = r.ok ? r.data.scans?.[0] : null;
    shot = null;
    if (jpeg) {
      page = new File(Paths.cache, `permit-page-${Date.now()}.jpg`);
      page.write(Uint8Array.from(atob(jpeg), (x) => x.charCodeAt(0)));
      shot = { uri: page.uri, name: 'permit-page.jpg', type: 'image/jpeg' };
    }
  }
  let read: Read | null = null;
  if (shot) {
    const small = await prepareFile({ ...shot, takenAt: null, size: 0 }, 1600, 0.85).catch(() => shot!);
    const r = await step({ uri: small.uri, name: small.name, type: small.type }, { target: 'permit_read' }) as Answer<{ read?: Read }>;
    try { page?.delete(); } catch { /* the phone clears it */ }
    if (lost(r)) return failed(r);
    read = (r.ok && r.data.read) || null;
  }
  const r = await step(file, { target: 'permit_file', ...fields, ...(read?.vin ? { vin: read.vin } : {}), ...(read?.plate ? { plate: read.plate } : {}),
    read: JSON.stringify(read ? { vin: read.vin, plate: read.plate, year: read.year, make: read.make, model: read.model, confidence: read.confidence, problems: read.problems } : {}) }) as Answer<Filing>;
  return r.ok ? { ok: true, key: 'filed', data: { ...r.data, read: !!(read?.vin || read?.plate) } } : failed(r);
}
