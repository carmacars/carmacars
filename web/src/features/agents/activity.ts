// REQ-1341 (7560): the words of the agents' activity list. Pure: the page, the undo box, the app and the unit test share it.
export type Changes = Record<string, { before: unknown; after: unknown }>;
export type ActivityKind = 'did' | 'person' | 'failed';
export interface ActivityRow {
  key: string; at: string; kind: ActivityKind; role: string | null; agent: string; what: string;
  /** a connector call */ call?: number; tool?: string; error?: string | null; record?: { label: string; path: string } | null; changes?: Changes;
  undone?: { by: string; at: string } | null; undo?: { why?: string } | null;
  /** a finished item, or a WhatsApp message */ number?: string; title?: string; text?: string | null; todo?: string | null; to?: string;
}
export interface Activity { rows: ActivityRow[]; next: string | null; roles: Array<[string, string]> }

export const KINDS: Array<[string, string]> = [['', 'Everything'], ['did', 'Did'], ['person', 'Handed to a person'], ['failed', 'Failed']];

// the tools' titles start with a verb ("Change a car's status"): its past tense, so a new tool needs no words of its own
const PAST: Record<string, string> = Object.fromEntries(('Make Made|Put Put|Set Set|Send Sent|Resend Resent|Read Read|Take Took|Undo Undid|Withdraw Withdrew|Rebuild Rebuilt|Drop Dropped|Submit Submitted|Tie Tied|Verify Verified|'
  + 'Add Added|Answer Answered|Assign Assigned|Attach Attached|Cancel Cancelled|Change Changed|Check Checked|Combine Combined|Complete Completed|Correct Corrected|Edit Edited|Extend Extended|Import Imported|Issue Issued|'
  + 'Mark Marked|Match Matched|Move Moved|Open Opened|Prepare Prepared|Record Recorded|Remind Reminded|Remove Removed|Reopen Reopened|Request Requested|Revise Revised|Sort Sorted|Switch Switched|Turn Turned|Update Updated|Upload Uploaded|Work Worked')
  .split('|').map((x) => x.split(' ') as [string, string]));

/** What a row says happened: "Changed a car's status", "Could not change a car's status", "Finished AG-12". */
export function activityWords(r: Pick<ActivityRow, 'kind' | 'tool' | 'number' | 'to'>, titleOf: (tool: string) => string | undefined): string {
  if (r.tool) {
    const title = titleOf(r.tool) ?? r.tool.replace(/_/g, ' ');
    if (r.kind === 'failed') return `Could not ${title.charAt(0).toLowerCase()}${title.slice(1)}`;
    const [verb = '', ...rest] = title.split(' ');
    return [PAST[verb] ?? verb, ...rest].join(' ');
  }
  if (r.to) return `${r.kind === 'failed' ? 'Could not send a WhatsApp message to' : 'Sent a WhatsApp message to'} ${r.to}`;
  return `${r.kind === 'did' ? 'Finished' : r.kind === 'person' ? 'Handed over' : 'Could not finish'} ${r.number ?? 'a request'}`;
}

/** The badge: its admin colour key and its words. */
export function activityBadge(r: ActivityRow): [string, string] {
  if (r.undone) return ['cancelled', 'Undone'];
  if (r.kind === 'failed') return ['failed', 'Failed'];
  if (r.kind === 'person') return r.todo === 'done' || r.todo === 'cancelled' ? ['approved', 'Handled'] : ['needs_review', 'Needs a person'];
  return ['approved', 'Done'];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function value(k: string, v: unknown, when: (iso: string) => string): string {
  if (v === null || v === undefined || v === '') return 'empty';
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  if (typeof v === 'number') return /_cents$/.test(k) ? `$${(v / 100).toFixed(2)}` : String(v);
  if (typeof v !== 'string') return 'changed';
  if (/^\d{4}-\d{2}-\d{2}T/.test(v)) return when(v);
  const s = /^[a-z]+(_[a-z]+)+$/.test(v) ? v.replace(/_/g, ' ') : v;
  return s.length > 160 ? `${s.slice(0, 160)}...` : s;
}
/** Each changed field in one line, "Status: closed to contacted". Ids are left out: their names stand beside them. */
export function changeLines(c: Changes | undefined, when: (iso: string) => string): string[] {
  return Object.entries(c ?? {}).filter(([k, x]) => k !== 'admin_path' && ![x.before, x.after].some((v) => typeof v === 'string' && UUID.test(v))).map(([k, x]) => {
    const name = k.replace(/_cents$/, '').replace(/_/g, ' ');
    return `${name.charAt(0).toUpperCase()}${name.slice(1)}: ${value(k, x.before, when)} to ${value(k, x.after, when)}`;
  });
}
