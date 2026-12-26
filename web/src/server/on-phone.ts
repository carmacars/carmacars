import 'server-only';
import { headers } from 'next/headers';

/** Whether the request comes from a phone's browser, so the server draws the phone's layout at once instead of the page
 *  changing after it loads (REQ-1307: the calendar jumped). A guess for the first picture only: the browser still decides. */
export async function onPhone(): Promise<boolean> {
  try { return /iPhone|Android.+Mobile/.test((await headers()).get('user-agent') ?? ''); } catch { return false; }
}
