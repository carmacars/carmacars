import 'server-only';
import { env, required } from '@/lib/env';
import { linkSecret } from '@/server/links';
import { storageProviderFor } from '@/lib/platform/runtime';
import type { StorageAdapter } from './types';
import { siteOriginFor } from './browser-url';

let cached: StorageAdapter | undefined;
export async function storage(): Promise<StorageAdapter> {
  if (cached) return cached;
  cached = await build();
  return cached;
}

async function build(): Promise<StorageAdapter> {
  let cached: StorageAdapter;
  const e = env();
  // r42: on the company's server the Worker's R2 bindings do not exist (src/lib/platform/runtime.ts)
  const provider = storageProviderFor(e.STORAGE_PROVIDER);
  if (provider === 'supabase') {
    const { supabaseStorage } = await import('./supabase');
    cached = supabaseStorage({ url: required('NEXT_PUBLIC_SUPABASE_URL'), serviceKey: required('SUPABASE_SERVICE_ROLE_KEY'), publicBase: e.NEXT_PUBLIC_VEHICLE_PHOTOS_URL, siteOrigin: siteOriginFor(e.NEXT_PUBLIC_APP_URL) });
  } else if (provider === 'r2-binding') {
    const { r2BindingStorage } = await import('./r2-binding');
    cached = r2BindingStorage(e.NEXT_PUBLIC_VEHICLE_PHOTOS_URL, linkSecret());
  } else if (provider === 'r2') {
    const { r2Storage } = await import('./r2');
    cached = r2Storage({ accountId: required('R2_ACCOUNT_ID'), accessKeyId: required('R2_ACCESS_KEY_ID'), secretAccessKey: required('R2_SECRET_ACCESS_KEY'), bucketPrefix: e.R2_BUCKET_PREFIX, publicBase: e.NEXT_PUBLIC_VEHICLE_PHOTOS_URL });
  } else {
    const { localStorageAdapter } = await import('./local');
    cached = localStorageAdapter(e.NEXT_PUBLIC_VEHICLE_PHOTOS_URL, linkSecret());
  }
  // REQ (photo metadata): every image written to the public bucket carries its own metadata
  const { withMeta } = await import('./with-meta');
  return withMeta(cached, async (path) => { const { fileFacts } = await import('@/server/photo-meta'); return fileFacts(path); });
}
export type * from './types';
