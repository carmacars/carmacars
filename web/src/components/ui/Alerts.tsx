/** The one inline result message (REQ-1234): ResultMsg shows an ok or error result, ProblemMsg only a failed action. */
export function ResultMsg({ res, small }: { res: { ok: boolean; text: string } | null; small?: boolean }) {
  return res ? <p className={`alert ${res.ok ? 'alert--ok' : 'alert--error'}${small ? ' small' : ''}`} role={res.ok ? 'status' : 'alert'}><span>{res.text}</span></p> : null;
}

/** hideWithFieldErrors: the form shows each field's own error, so the general line stays away. */
export function ProblemMsg({ res, hideWithFieldErrors }: { res?: { ok: boolean; message?: string; fieldErrors?: unknown } | null; hideWithFieldErrors?: boolean }) {
  return res && !res.ok && !(hideWithFieldErrors && res.fieldErrors) ? <p className="alert alert--error" role="alert"><span>{res.message}</span></p> : null;
}
