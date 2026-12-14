// REQ-1149 (Dec 13): the moment an owner request was asked, from its "Asked:" line in docs/owner/requirements.md, so the
// daily live audit can tell how long it has waited. The lines vary: "Nov 25", "Nov 25 20:13", "Dec 13 2026 21:18 UTC (...)",
// "Oct 31 (chat turns ...)", "early Nov (...)", "about Oct 20", "Oct 2026 (T2)". The first month named counts; a missing
// day is the 1st, a missing year is 2026, a missing time is 00:00, every time is read as UTC ("3:31 PM" is 15:31).
// Returns a Date, or null when the line names no month (scripts/check-requirements.mjs fails such a line).
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const RE = /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b\.?(?:\s+(\d{1,2})\b(?!:))?(?:,?\s+(\d{4})\b)?(?:,?\s+(\d{1,2}):(\d{2})(?:\s*([ap]m)\b)?)?/i

export function askedAt(text) {
  const m = RE.exec(String(text ?? ''))
  if (!m) return null
  const month = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase())
  const day = m[2] ? Number(m[2]) : 1
  const year = m[3] ? Number(m[3]) : 2026
  const h = m[4] ? Number(m[4]) : 0
  const hour = m[6] ? h % 12 + (m[6].toLowerCase() === 'pm' ? 12 : 0) : h
  const d = new Date(Date.UTC(year, month, day, hour, m[5] ? Number(m[5]) : 0))
  return d.getUTCMonth() === month && day >= 1 ? d : null
}

/** The stale requests (REQ-1149): not started more than a day after they were asked, or in progress with no change to
 *  their entry for a day (lastChange: id -> Date of the newest commit that touched the entry, from git blame). An item
 *  in progress that waits on the owner's own step ("Live check: owner ...") is not stale: nothing is left for us to do. */
export function staleReqs(items, now = new Date(), lastChange = new Map()) {
  const DAY = 86_400_000
  const out = []
  for (const it of items) {
    const asked = askedAt(it.asked)
    if (!asked || now - asked <= DAY) continue
    const age = Math.floor((now - asked) / DAY)
    if (it.status === 'not started') out.push({ id: it.id, title: it.title, status: it.status, age_days: age, idle_days: null })
    else if (it.status === 'in progress' && !(it.live_checks ?? []).some((l) => /^owner /.test(l))) {
      const changed = lastChange.get(it.id)
      if (!changed || now - changed <= DAY) continue
      out.push({ id: it.id, title: it.title, status: it.status, age_days: age, idle_days: Math.floor((now - changed) / DAY) })
    }
  }
  return out.sort((a, b) => b.age_days - a.age_days || Number(a.id.slice(4)) - Number(b.id.slice(4)))
}

/** One fixed line per stale request, for the job log (grep '^STALE '): "STALE REQ-123 not started 3d" or
 *  "STALE REQ-123 in progress 9d unchanged 2d". */
export const staleLine = (s) => `STALE ${s.id} ${s.status} ${s.age_days}d${s.idle_days == null ? '' : ` unchanged ${s.idle_days}d`}`
