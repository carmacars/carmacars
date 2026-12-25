import { Platform } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import { widgetsDirectory } from 'expo-widgets';
import type { GlanceFace } from '@/shared';
import { fitPics, PIC_MAX, picsOf } from './props';

// REQ-1369: the cutouts a widget shows, ready before it draws (a widget reads nothing from the web). Each address is read once and
// kept as a file named by it. iPhone: handed over as text with the figures (the widget shares no folder with the app). Android:
// the file itself, in the widgets' own folder. A picture that cannot be read is left out: the widget draws its icon.
const dir = () => (Platform.OS === 'android' && widgetsDirectory ? new Directory(widgetsDirectory) : new Directory(Paths.cache, 'widget'));
const nameOf = (url: string) => { let h = 5381; for (let i = 0; i < url.length; i++) h = ((h * 33) ^ url.charCodeAt(i)) >>> 0; return `car-${h.toString(36)}-${url.length}.webp`; };

export async function widgetPictures(faces: GlanceFace[]): Promise<Record<string, string>> {
  try {
    const urls = picsOf(faces).slice(0, 8);
    const d = dir();
    if (!d.exists) d.create({ intermediates: true, idempotent: true });
    const got = await Promise.all(urls.map(async (url) => {
      const f = new File(d, nameOf(url));
      try {
        if (!f.exists) await File.downloadFileAsync(url, f);
        // base64 is a third longer than the file
        if (!f.size || f.size * 4 / 3 > PIC_MAX) return null;
        return { url, src: Platform.OS === 'android' ? f.uri : `data:image/webp;base64,${await f.base64()}` };
      } catch { return null; }
    }));
    // the cars that are gone from the widget
    const keep = new Set(urls.map(nameOf));
    for (const x of d.list()) if (x instanceof File && x.name.startsWith('car-') && !keep.has(x.name)) x.delete();
    return fitPics(got.filter((x) => x !== null));
  } catch { return {}; }
}

export function forgetPictures(): void {
  try { const d = dir(); if (d.exists) for (const x of d.list()) if (x instanceof File && x.name.startsWith('car-')) x.delete(); } catch { /* none kept */ }
}
