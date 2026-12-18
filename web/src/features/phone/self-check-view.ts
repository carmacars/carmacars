// REQ-1172: what a staff member (not an Admin) sees of the call check: which step works. The keys, account details and the fix
// text stay with the Admin; the failed steps go to the error log in full.
export type CheckRow = { step: string; ok: boolean; detail: string; fix?: string };
export const staffSteps = (steps: readonly CheckRow[]): Array<{ step: string; ok: boolean; detail: string }> =>
  steps.map((s) => ({ step: s.step, ok: s.ok, detail: s.ok ? 'Works.' : 'Not working. An Admin can see why.' }));
export const failedText = (steps: readonly CheckRow[]): string | null => {
  const bad = steps.filter((s) => !s.ok);
  return bad.length ? `Call check failed (server): ${bad.map((s) => `${s.step}: ${s.detail}`).join(' | ')}`.slice(0, 500) : null;
};
