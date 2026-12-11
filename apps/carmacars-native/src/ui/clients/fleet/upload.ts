// The file steps of the fleet counterparts (the website posts them to its own /api routes with the browser's cookie).
// They go to portal.upload as a form with the step name (web/src/server/mobile/portal/upload.ts runs fleet.<target>).
import * as ImagePicker from 'expo-image-picker';
import * as Crypto from 'expo-crypto';
import { useApp } from '@/app-state';

export interface Picked { uri: string; name: string; type: string; takenAt: string | null; size: number }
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
      return { uri: a.uri, name: a.fileName ?? `photo-${Date.now()}.jpg`, type: a.mimeType ?? 'image/jpeg', takenAt: m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}` : null, size: a.fileSize ?? 0 };
    }) };
  } catch { return { ok: false, message: 'The photo could not be read. Try again.' }; }
}

/** The key of an upload: a hash of the photo's first bytes written as a UUID (the same photo picked again is attached once). */
export async function uploadKey(uri: string): Promise<string> {
  try {
    const bytes = new Uint8Array(await (await (await fetch(uri)).blob()).arrayBuffer());
    const h = (await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${bytes.length}:${Array.from(bytes.subarray(0, 65536)).join(',')}`)).slice(0, 32);
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
  } catch { return Crypto.randomUUID(); }
}

/** Sends one file to a website upload step by name ('checkin_photo', 'old_photo', 'onboarding_photo_add', ...). */
export function useFleetUpload() {
  const { api } = useApp();
  return async <T = Record<string, unknown>>(target: string, file: Picked, fields: Record<string, string> = {}): Promise<Sent<T>> => {
    const r = await api.upload('portal.upload', {}, { uri: file.uri, name: file.name, type: file.type }, { target, ...fields }) as unknown as { ok: boolean; data?: T; error?: { message?: string }; message?: string };
    return r.ok ? { ok: true, data: (r.data ?? {}) as T } : { ok: false, message: r.error?.message ?? r.message ?? 'The upload did not finish. Try again.' };
  };
}
