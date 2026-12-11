import { API_URL } from '@/native';

/** A picture address the server gave: the site's own paths (/sample-photos/..., /studio/..., the local photo bucket) are
 *  read from the site the app talks to; a full address is kept. */
export const img = (url: string) => (url.startsWith('/') ? `${API_URL}${url}` : url);
