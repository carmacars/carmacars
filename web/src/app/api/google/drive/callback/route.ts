import { driveExchange } from '@/server/drive/google';
import { googleCallback } from '@/server/google-callback';

// Google's answer to "Connect Google Drive" (REQ-1410, 7780); errors come back to Admin > Self-healing as a word.
export const dynamic = 'force-dynamic';

export function GET(req: Request) {
  return googleCallback(req, { cookie: 'cc-gdrive', path: 'drive', purpose: 'google-drive', page: '/admin/self-healing', param: 'drive', op: 'drive_backup_connect', exchange: driveExchange });
}
