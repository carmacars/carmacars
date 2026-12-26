import { Card, t } from '@/features/admin/ui';
import { DRIVE_ACCOUNT, sizeWords, type DriveState } from './drive';

// REQ-1410 (7780): the second copy of the backups, on the company's Google Drive: connected or not, the last copy, one button.
const FLASH: Record<string, string> = {
  connected: 'Google Drive is connected. The first copy is made tonight.',
  'no-keys': 'The site has no Google app keys yet.',
  'no-refresh': 'Google sent no lasting access. Connect again and press Allow.',
  'no-scope': 'The Google Drive box was not ticked on Google. Connect again and tick it.',
  'wrong-account': `That was another Google account. Connect again and choose ${DRIVE_ACCOUNT}.`,
  'no-vault': 'The database has no vault to keep the connection in.',
  declined: 'The connection was not allowed on Google.',
  state: 'The connection took too long or was started in another browser. Connect again.',
  failed: 'Google refused the connection. Connect again.'
};

export function DriveCard({ s, flash }: { s: DriveState; flash?: string }) {
  const f = flash ? FLASH[flash] : undefined;
  const last = s.last;
  return (
    <Card title="Backup copy on Google Drive" id="drive" testId="drive-backup" tone={s.error ? 'warn' : undefined}>
      {f && <p className={`alert ${flash === 'connected' ? 'alert--ok' : 'alert--error'}`} role={flash === 'connected' ? 'status' : 'alert'}><span>{f}</span></p>}
      <p className="small" data-testid="drive-backup-state">{!s.connected ? 'Not connected.'
        : last ? `Connected. Last copy ${t(last.at)}: database ${sizeWords(last.database_bytes ?? 0)}, ${(last.files ?? 0).toLocaleString('en-CA')} files (${sizeWords(last.file_bytes ?? 0)}).`
        : 'Connected. No copy yet.'}</p>
      {s.error && <p className="small error" data-testid="drive-backup-error">The last try failed: {s.error}</p>}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- an API route (an OAuth redirect), not a page */}
      <a className={`btn btn--sm ${s.connected ? 'btn--ghost' : 'btn--primary'}`} href="/api/google/drive/connect" data-testid="drive-connect">{s.connected ? 'Connect again' : 'Connect Google Drive'}</a>
    </Card>
  );
}
