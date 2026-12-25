import { SortBar, SortedItems } from '@/components/portal-ui/SortedList';
import { StaffLine, type LineRow } from '@/features/phone/StaffLine';

// REQ-543, REQ-729 (5961): the Admin list of voicemails left on staff extensions, and the phone lines of people who left
// (their extension is free, their bought number still costs money until Released).
export interface VoicemailRow { id: string; at: string; seconds: number | null; has_audio: boolean; extension: string | null; name: string | null; from: string | null }
export interface LeaverLine { user_id: string; name: string | null; line: LineRow }
export interface VoicemailData { voicemails: VoicemailRow[]; leavers: LeaverLine[] }

const when = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));

export function StaffVoicemails({ data }: { data: VoicemailData }) {
  return (
    <div className="stack" data-testid="staff-voicemails">
      <h3 className="h4">Voicemails left on extensions</h3>
      {data.voicemails.length === 0 ? <p className="small muted">None yet.</p> : (
        <><SortBar list="staff-voicemails" rows={data.voicemails} /><ul className="stack" data-testid="staff-voicemail-list">
          <SortedItems list="staff-voicemails" rows={data.voicemails}>{(v) => (
            <li key={v.id} className="stack" data-testid={`vm-${v.id}`}>
              <span className="small">{when(v.at)}: for {v.name ?? 'unknown'}{v.extension ? `, extension ${v.extension}` : ''}{v.from ? `, from ${v.from}` : ''}{v.seconds ? `, ${v.seconds} s` : ''}</span>
              {v.has_audio ? <audio controls preload="none" src={`/api/staff/phone/recording?vm=${v.id}`} /> : <span className="small muted">No recording kept.</span>}
            </li>)}</SortedItems>
        </ul></>)}
      {data.leavers.length > 0 && (
        <>
          <h3 className="h4">Lines of people who left</h3>
          <ul className="stack" data-testid="staff-leaver-lines">
            {data.leavers.map((l) => (
              <li key={l.user_id}><strong>{l.name ?? 'Former staff member'}</strong>{' '}<StaffLine user={l.user_id} name={l.name ?? 'this person'} line={l.line} testId={`leaver-${l.user_id}`} /></li>))}
          </ul>
        </>)}
    </div>
  );
}
