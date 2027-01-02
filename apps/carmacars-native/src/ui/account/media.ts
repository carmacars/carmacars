import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import type { UploadFile } from '@/api/client';

// Photos and videos from the camera roll for the accident report (the site's file input with image/* and video/*, several
// at once). A photo becomes a JPEG no wider than 2,000 px, like takePhoto in src/native.ts; a video is sent as it is.
// Kept here, not in src/native.ts, so this slice's worker does not edit a shared file: move it there when slices merge.
export type Picked = { ok: true; files: UploadFile[] } | { ok: false; message: string | null };

export async function pickMedia(max = 20, videos = true): Promise<Picked> {
  try {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: videos ? ['images', 'videos'] : ['images'], allowsMultipleSelection: true, selectionLimit: max, quality: 0.9, exif: false });
    if (r.canceled) return { ok: false, message: null };
    const files: UploadFile[] = [];
    for (const [i, a] of r.assets.slice(0, max).entries()) {
      if (a.type === 'video') {
        const ext = (a.fileName?.split('.').pop() ?? 'mp4').toLowerCase();
        files.push({ uri: a.uri, name: a.fileName ?? `video-${Date.now()}-${i}.${ext}`, type: a.mimeType ?? (ext === 'mov' ? 'video/quicktime' : 'video/mp4') });
        continue;
      }
      const ctx = ImageManipulator.manipulate(a.uri);
      if (Math.max(a.width, a.height) > 2000) ctx.resize(a.width >= a.height ? { width: 2000 } : { height: 2000 });
      const out = await (await ctx.renderAsync()).saveAsync({ compress: 0.82, format: SaveFormat.JPEG });
      files.push({ uri: out.uri, name: `photo-${Date.now()}-${i}.jpg`, type: 'image/jpeg' });
    }
    return { ok: true, files };
  } catch { return { ok: false, message: 'A file could not be read. Try again.' }; }
}
/** One short video, filmed now (the cleanliness evidence of a check-out). */
export async function pickVideo(): Promise<{ ok: true; file: UploadFile } | { ok: false; message: string | null }> {
  try {
    if (!(await ImagePicker.requestCameraPermissionsAsync()).granted) return { ok: false, message: 'CarmaCars cannot use the camera. Allow it in the phone\'s Settings, then try again.' };
    const r = await ImagePicker.launchCameraAsync({ mediaTypes: ['videos'], videoMaxDuration: 30, videoQuality: ImagePicker.UIImagePickerControllerQualityType.Medium });
    const a = r.canceled ? null : r.assets[0];
    return a ? { ok: true, file: { uri: a.uri, name: a.fileName ?? `video-${Date.now()}.mp4`, type: a.mimeType ?? 'video/mp4' } } : { ok: false, message: null };
  } catch { return { ok: false, message: 'The video could not be read. Try again.' }; }
}
