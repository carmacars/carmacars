// Checks docs/owner/requirements.md (the owner's standing requirements).
//   node scripts/check-requirements.mjs            check (exit 1 on failure)
//   node scripts/check-requirements.mjs --export   also rewrite docs/owner/requirements.json
// Fails if the file is missing, an item lacks its ID, Status, Done when, or a done item lacks
// Proof or Test, or a Test path does not exist, or the JSON export is out of date.
// REQ-1021 (Dec 12): "done" means it works on the live site. A done item needs at least one "Live check:" line, and every
// Live check line must parse (the kinds are in LIVE below). page and sql checks run against production in the
// req-live-audit workflow (scripts/req-live-audit.mjs); ci and doc checks are proven here. An item may be headed
// "### REQ-" or "## REQ-" (until Dec 12 the "## REQ-" items were silently skipped).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { askedAt } from './req-asked.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const mdPath = path.join(root, 'docs/owner/requirements.md')
const jsonPath = path.join(root, 'docs/owner/requirements.json')
const STATUS = ['done', 'in progress', 'not started']
const errors = []
const fail = (m) => { errors.push(m) }
const stop = (m) => { console.error('REQUIREMENTS CHECK FAILED: ' + m); process.exit(1) }

if (!fs.existsSync(mdPath)) stop('docs/owner/requirements.md is missing')
const lines = fs.readFileSync(mdPath, 'utf8').split('\n')
const items = []
let area = ''
let cur = null
for (const ln of lines) {
  const a = ln.match(/^## (?!REQ-\d)(.*)/)
  if (a) { area = a[1]; cur = null; continue }
  const h = ln.match(/^### (.*)/) ?? ln.match(/^## (REQ-\d{3,} .*)/)
  if (h) {
    const m = h[1].match(/^(REQ-\d{3,}) (.+)/)
    cur = { id: m ? m[1] : '', title: m ? m[2] : h[1], area, fields: {}, live: [], heading: h[1] }
    items.push(cur)
    continue
  }
  const lc = ln.match(/^- Live check: (.*)/)
  if (lc && cur) { cur.live.push(lc[1].trim()); continue }
  const f = ln.match(/^- (Status|Asked|Owner|Rule|Done when|Proof|Test): (.*)/)
  if (f && cur) cur.fields[f[1]] = f[2].trim()
}
if (items.length === 0) stop('no items found')

// REQ-1021: the kinds of live check. Returns an error text, or null when the line is valid.
//   page PATH has "TEXT" | page PATH lacks "TEXT" | page PATH count N "TEXT" | page PATH most N "TEXT" | page PATH status CODE   (server HTML)
//   view PATH has|lacks|count N "TEXT"   the text a phone shows at 375 px after the page runs (a real browser)
//   sql SELECT ...         one boolean, true when live (run read only against production)
//   ci FILE                a check script CI runs on every train (it must be named in a workflow or check-text.sh)
//   page PATH names no owner   none of the owners' names is on it (held as hashes, web/tests/lint/private-names.mjs)
//   code FILE has "TEXT"   a screen behind sign-in: the text is in that file of the build the live website runs
//                          (scripts/live-sha.sh: the newest deploy-vps run that reached the server)
//   doc FILE has "TEXT"    a standing working rule, in force while the instructions file says it (not a code file)
//   owner REASON           waits on the owner's own step; never allowed on a done item
//   superseded REASON      replaced by a later REQ (named as REQ-###, which must exist) or dropped by the owner (say when)
const ciText = ['scripts/check-text.sh', ...fs.readdirSync(path.join(root, '.github/workflows')).map((f) => '.github/workflows/' + f)]
  .map((f) => fs.readFileSync(path.join(root, f), 'utf8')).join('\n')
export function liveError(line, status) {
  let m
  if ((m = line.match(/^(page|view) (\/\S*) (has|lacks) "(.+)"$/))) return null
  if (/^page \/\S* names no owner$/.test(line)) return null
  if ((m = line.match(/^view (\/\S*) (?:count|most) (\d+) "(.+)"$/))) return null
  if ((m = line.match(/^page (\/\S*) (?:count|most) (\d+) "(.+)"$/))) return null
  if ((m = line.match(/^page (\/\S*) status (\d{3})( \S+)?$/))) return null
  if ((m = line.match(/^sql (select .+)$/is))) return /;\s*\S/.test(m[1]) ? 'one statement only' : null
  if ((m = line.match(/^ci (\S+)$/))) {
    if (!fs.existsSync(path.join(root, m[1]))) return `ci file not found: ${m[1]}`
    return ciText.includes(path.basename(m[1])) ? null : `ci file is not run by CI: ${m[1]}`
  }
  if ((m = line.match(/^(doc|code) (\S+) has "(.+)"$/))) {
    const [, kind, file, text] = m
    if (kind === 'doc' && /^(web|apps|emails|supabase|prototype)\//.test(file)) return 'a code file: use "code", which reads the live build'
    m = [null, file, text]
    if (folded.has(path.basename(m[1]))) return null // the live server ran it; the audit reads its text from git history
    if (!fs.existsSync(path.join(root, m[1]))) return status === 'done' ? `file not found: ${m[1]}` : null
    if (status !== 'done') return null
    return fs.readFileSync(path.join(root, m[1]), 'utf8').includes(m[2]) ? null : `${m[1]} no longer says "${m[2]}"`
  }
  if ((m = line.match(/^superseded (.+)$/))) {
    const ids = m[1].match(/REQ-\d{3,}/g) ?? []
    if (!ids.length && !/\bowner\b.*\b(dropped|cancel|removed|withdrew)/i.test(m[1])) return 'name the REQ that replaced it, or say the owner dropped it'
    const missing = ids.filter((x) => !allIds.has(x))
    return missing.length ? `superseded by unknown ${missing.join(', ')}` : null
  }
  if (/^owner \S/.test(line)) return status === 'done' ? 'a done item cannot wait on the owner' : null
  return 'unknown kind (page, view, sql, ci, code, doc, owner or superseded)'
}
// the migrations folded into the baseline (REQ-1378): a Proof may still name one, its text is in git history
const folded = new Set(fs.readFileSync(path.join(root, 'supabase/migrations-folded.txt'), 'utf8').split('\n').filter(Boolean))
const allIds = new Set(items.map((x) => x.id))
const seen = new Set()
let gaps = 0
for (const it of items) {
  const where = it.heading
  if (!it.id) fail(`item without a REQ-### id: ${where}`)
  if (seen.has(it.id)) fail(`duplicate id ${it.id}`)
  seen.add(it.id)
  const f = it.fields
  for (const l of it.live) { const e = liveError(l, f['Status']); if (e) fail(`${it.id} Live check "${l.slice(0, 80)}": ${e}`) }
  if (!STATUS.includes(f['Status'])) fail(`${it.id} Status must be one of ${STATUS.join(', ')}`)
  if (!f['Done when']) fail(`${it.id} has no "Done when" line`)
  if (!f['Asked']) fail(`${it.id} has no "Asked" date`)
  // REQ-1149: the live audit flags a request still not started a day after it was asked, so its date must be readable
  else if (!askedAt(f['Asked'])) fail(`${it.id} "Asked" names no date the audit can read (start it like "Dec 13 2026 21:18 UTC" or "Nov 25")`)
  // REQ-1223 (Dec 19): a train revert (b29a8f7e8, Dec 14) removed six REQs' migrations while their Proof still named them, and
  // nobody noticed for 5 days. A Proof that names a migration file must point at one that exists, whatever the status.
  for (const q of (f['Proof'] ?? '').match(/supabase\/migrations\/[\w.-]+\.sql/g) ?? []) {
    if (!fs.existsSync(path.join(root, q)) && !folded.has(path.basename(q))) fail(`${it.id} Proof names a migration that does not exist (removed by a revert?): ${q}`)
  }
  if (f['Status'] === 'done') {
    if (!f['Proof'] || /^none/i.test(f['Proof'])) fail(`${it.id} is done but has no Proof`)
    if (!f['Test']) fail(`${it.id} is done but has no Test line (use "GAP" to record a missing test)`)
    if (it.live.length === 0) fail(`${it.id} is done but has no "Live check:" line (REQ-1021: done means it works on the live site)`)
    if (/^GAP/i.test(f['Test'])) gaps++
    else if (f['Test']) for (const p of f['Test'].split(';').map((s) => s.trim())) {
      for (const q of p.split(/[\s,]+/).filter((w) => /^(supabase|web|scripts)\/\S+\.\w+$/.test(w))) {
        if (!fs.existsSync(path.join(root, q))) fail(`${it.id} Test path not found: ${q}`)
      }
    }
  }
}
const out = items.map((it) => ({
  id: it.id, title: it.title, area: it.area, status: it.fields['Status'], asked: it.fields['Asked'],
  owner_quote: it.fields['Owner'] ?? null, rule: it.fields['Rule'] ?? null,
  done_when: it.fields['Done when'], proof: it.fields['Proof'] ?? null, test: it.fields['Test'] ?? null,
  live_checks: it.live,
}))
const json = JSON.stringify(out, null, 2) + '\n'
if (process.argv.includes('--export')) fs.writeFileSync(jsonPath, json)
else if (!fs.existsSync(jsonPath) || fs.readFileSync(jsonPath, 'utf8') !== json) fail('docs/owner/requirements.json is out of date: run node scripts/check-requirements.mjs --export')
if (errors.length) {
  const cap = process.argv.includes('--all-errors') ? Infinity : 40
  for (const e of errors.slice(0, cap)) console.error('REQUIREMENTS CHECK FAILED: ' + e)
  if (errors.length > cap) console.error(`... and ${errors.length - cap} more (--all-errors lists them)`)
  process.exit(1)
}
const c = (s) => out.filter((x) => x.status === s).length
console.log(`requirements: ${out.length} total, ${c('done')} done, ${c('in progress')} in progress, ${c('not started')} not started, ${gaps} done without a test`)
