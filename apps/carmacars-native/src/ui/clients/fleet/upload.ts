// The file steps of the fleet counterparts (the website posts them to its own /api routes with the browser's cookie).
// They go to portal.upload as a form with the step name (web/src/server/mobile/portal/upload.ts runs fleet.<target>).
import * as ImagePicker from 'expo-image-picker';
import * as Crypto from 'expo-crypto';
import * as DocumentPicker from 'expo-document-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Alert } from 'react-native';
import { useApp } from '@/app-state';
import { pickerGps as gpsOf } from './web';

export interface Picked { uri: string; name: string; type: string; takenAt: string | null; size: number; gps?: { lat: number; lng: number } | null }
export type Sent<T = Record<string, unknown>> = { ok: true; data: T } | { ok: false; message: string };

/** Photos from the camera roll (many at once) or one from the camera. exif is on so the time each was taken is kept. */
export async function pickPhotos(o: { many?: boolean; camera?: boolean } = {}): Promise<{ ok: true; files: Picked[] } | { ok: false; message: string | null }> {
  try {
    const perm = o.camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return { ok: false, message: 'CarmaCars cannot use the photos. Allow it in the phone\'s Settings, then try again.' };
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.85, exif: true, allowsMultipleSelection: !!o.many && !o.camera };
    const r = o.camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (r.canceled) return { ok: false, message: null };
    return { ok: true, files: r.assets.map((a) => {
      const x = (a.exif ?? {}) as Record<string, unknown>;
      const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(String(x.DateTimeOriginal ?? x.DateTimeDigitized ?? ''));
      return { uri: a.uri, name: a.fileName ?? `photo-${Date.now()}.jpg`, type: a.mimeType ?? 'image/jpeg', takenAt: m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}` : null, size: a.fileSize ?? 0, gps: gpsOf(x) };
    }) };
  } catch { return { ok: false, message: 'The photo could not be read. Try again.' }; }
}

/** A photo or a PDF: asks where from (the photo library, or the Files app for a PDF), as the website's one file input does. */
export async function pickPhotoOrPdf(o: { many?: boolean } = {}): Promise<{ ok: true; files: Picked[] } | { ok: false; message: string | null }> {
  const from = await new Promise<'photos' | 'files' | null>((res) => Alert.alert('Add a photo or a PDF', undefined, [
    { text: 'Photo library', onPress: () => res('photos') }, { text: 'PDF or file', onPress: () => res('files') }, { text: 'Cancel', style: 'cancel', onPress: () => res(null) }], { cancelable: true, onDismiss: () => res(null) }));
  if (!from) return { ok: false, message: null };
  if (from === 'photos') return pickPhotos({ many: o.many });
  try {
    const r = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/jpeg', 'image/png'], multiple: !!o.many, copyToCacheDirectory: true });
    if (r.canceled) return { ok: false, message: null };
    return { ok: true, files: r.assets.map((a) => ({ uri: a.uri, name: a.name, type: a.mimeType ?? (/\.pdf$/i.test(a.name) ? 'application/pdf' : 'image/jpeg'), takenAt: null, size: a.size ?? 0 })) };
  } catch { return { ok: false, message: 'The file could not be read. Try again.' }; }
}

/** A text or CSV file, read as text (the VIN list's file input): at most 500 KB, as the website says. */
export async function pickTextFile(): Promise<{ ok: true; text: string } | { ok: false; message: string | null }> {
  try {
    const r = await DocumentPicker.getDocumentAsync({ type: ['text/csv', 'text/plain', 'text/comma-separated-values'], multiple: false, copyToCacheDirectory: true });
    const a = r.canceled ? null : r.assets[0];
    if (!a) return { ok: false, message: null };
    if ((a.size ?? 0) > 512_000) return { ok: false, message: 'The file must be under 500 KB.' };
    return { ok: true, text: await (await fetch(a.uri)).text() };
  } catch { return { ok: false, message: 'The file could not be read. Try again.' }; }
}

/** The website's prepare(): a PDF as it is, a photo as a JPEG no longer than `side` px (photo.pdf or photo.jpg). */
export async function prepareFile(f: Picked, side: number, quality = 0.9): Promise<Picked> {
  if (f.type === 'application/pdf') return { ...f, name: 'photo.pdf' };
  const size = await ImageManipulator.manipulate(f.uri).renderAsync();
  const ctx = ImageManipulator.manipulate(f.uri);
  if (Math.max(size.width, size.height) > side) ctx.resize(size.width >= size.height ? { width: side } : { height: side });
  const out = await (await ctx.renderAsync()).saveAsync({ compress: quality, format: SaveFormat.JPEG });
  return { ...f, uri: out.uri, name: 'photo.jpg', type: 'image/jpeg' };
}

/** The key of an upload: the SHA-256 of the file's own bytes, written as a UUID (web/src/features/old-photos/group.ts uploadKey):
 * the same photo picked again gets the same key and is attached once. */
export async function uploadKey(uri: string): Promise<string> {
  try {
    const bytes = await (await fetch(uri)).arrayBuffer();
    const h = Array.from(new Uint8Array(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, bytes)).subarray(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
  } catch { return Crypto.randomUUID(); }
}

// the steps that hand the server a picture to read: the website sends them as a JPEG of 1600 px at most
const READS = new Set(['old_photo_plate', 'permit_read', 'vin_read', 'catchup_dash']);

/** Sends one file to a website upload step by name ('checkin_photo', 'old_photo', 'onboarding_photo_add', ...). */
export function useFleetUpload() {
  const { api } = useApp();
  return async <T = Record<string, unknown>>(target: string, picked: Picked, fields: Record<string, string> = {}): Promise<Sent<T>> => {
    let file = picked;
    if (READS.has(target) && file.type !== 'application/pdf') { try { file = await prepareFile(file, 1600, 0.85); } catch { /* sent as it is */ } }
    const r = await api.upload('portal.upload', {}, { uri: file.uri, name: file.name, type: file.type }, { target, ...fields }) as unknown as { ok: boolean; data?: T; error?: { message?: string }; message?: string };
    return r.ok ? { ok: true, data: (r.data ?? {}) as T } : { ok: false, message: r.error?.message ?? r.message ?? 'The upload did not finish. Try again.' };
  };
}
