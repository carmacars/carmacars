// REQ-1410: what Google's answer to "Connect Google Drive" must hold. The backups' second copy goes to the company's own
// Drive only, with access only to the files the site itself puts there (drive.file).
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const DRIVE_ACCOUNT = 'rent@carmacars.ca';

export interface DriveState { connected: boolean; account_email: string | null; connected_at: string | null;
  last: { at: string; database_bytes: number | null; files: number | null; file_bytes: number | null } | null; error: string | null }

/** The grant in Google's token answer. No scope named, or no account whose address Google verified, is a refusal too. */
export function driveGrant(d: { refresh_token?: string; id_token?: string; scope?: string }) {
  let email: string | null = null;
  try {
    const part = d.id_token?.split('.')[1];
    const id = part ? JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))) as { email?: string; email_verified?: unknown } : null;
    if (id?.email_verified === true) email = id.email?.toLowerCase() ?? null;
  } catch { email = null; }
  return { refreshToken: d.refresh_token ?? null, email, scopeOk: (d.scope ?? '').split(/\s+/).includes(DRIVE_SCOPE), accountOk: email === DRIVE_ACCOUNT };
}

/** 1234567890 as "1.2 GB". */
export const sizeWords = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`);
