import type { StorageAdapter } from './types';
import { embedMeta } from '@/features/photos-meta/image-meta';
import { metaFor, type FileFacts } from '@/features/photos-meta/build-meta';

// REQ (photo metadata, Abbas Dec 12): the one place every image written to the public bucket passes. A JPEG, PNG or WebP gets
// its own title, description and keywords (XMP, and EXIF in a JPEG) from what the database knows about that file. The facts
// come from `lookup`; when there are none, or the lookup fails, the file is stored as it is (a photo is never lost for its
// metadata): the backfill (server/photo-meta.ts) stamps it later, when the photo's row exists.
export function withMeta(a: StorageAdapter, lookup: (path: string) => Promise<FileFacts | null>): StorageAdapter {
  return {
    ...a,
    async put(bucket, key, body, contentType) {
      let out = body;
      if (bucket === 'vehicle-public' && /^image\/(jpeg|png|webp)$/.test(contentType)) {
        try { const f = await lookup(key); if (f) out = embedMeta(body, contentType, metaFor(f)); } catch { /* stored as it is */ }
      }
      return a.put(bucket, key, out, contentType);
    }
  };
}
