#!/usr/bin/env node
// REQ-1021 (Dec 12): runs the "Live check:" lines of docs/owner/requirements.md (exported to requirements.json by
// scripts/check-requirements.mjs) against the live site and the production database.
//   node scripts/req-live-audit.mjs                       every REQ; exit 1 when a REQ marked done fails (a regression)
//   node scripts/req-live-audit.mjs --ids REQ-822,REQ-1000 only those
//   node scripts/req-live-audit.mjs --newly-done BASE     the CI gate: only REQs done here but not done in git ref BASE;
//                                                         exit 1 when one of them fails (done means it works live)
// Options: --sql (run the sql checks through scripts/deploy/sb.sh; without it they are "skipped", which fails the gate),
// --report-db (send the results to app.req_live_audit_report: one Admin To do per failing done REQ), --out FILE (JSON).
// REQ-1149 (Dec 13): a full run (no --ids, no --newly-done) also lists every stale request: "not started" more than a day
// after its Asked date, or "in progress" with no change to its entry for a day (git blame; owner steps left out). Each
// prints one line "STALE REQ-123 not started 3d" (grep '^STALE ' in the job log; --stale FILE writes the same lines), and
// --report-db sends them too: one roll-up Admin To do lists them all and the Admins get an alert (app.req_live_audit_report).
// LIVE_SHA (scripts/live-sha.sh) is the commit the live website runs; "code" checks read their file from it.
// BASE_URL defaults to https://carmacars.ca. Page text is the HTML with tags, scripts and styles removed, entities
// decoded and spaces collapsed; matching ignores case. "{car}" in a path is the first car of the fleet on /cars (scripts/req-live-car.mjs).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { privateName } from '../web/tests/lint/private-names.mjs'
import { fileURLToPath } from 'node:url'
import { staleReqs, staleLine } from './req-asked.mjs'
import { fleetCarSlug } from './req-live-car.mjs'
import { safeSqlDetail } from './req-live-safe.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BASE = (process.env.BASE_URL ?? 'https://carmacars.ca').replace(/\/$/, '')
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null }
const has = (k) => process.argv.includes(k)
const LIVE_SHA = process.env.LIVE_SHA || null
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 CarmaCarsLiveAudit/1.0'

const FOLDED = new Set(fs.readFileSync(path.join(root, 'supabase/migrations-folded.txt'), 'utf8').split('\n').filter(Boolean))
const all = JSON.parse(fs.readFileSync(path.join(root, 'docs/owner/requirements.json'), 'utf8'))
let items = all
if (arg('--ids')) { const ids = new Set(arg('--ids').split(',')); items = all.filter((r) => ids.has(r.id)) }
if (arg('--newly-done')) {
  let base = []
  try { base = JSON.parse(execFileSync('git', ['show', `${arg('--newly-done')}:docs/owner/requirements.json`], { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20 })) } catch { base = [] }
  const wasDone = new Set(base.filter((r) => r.status === 'done').map((r) => r.id))
  items = all.filter((r) => r.status === 'done' && !wasDone.has(r.id))
}

export function pageText(html) {
  return html.replace(/<script\b[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[\s\S]*?<\/style>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&#x27;|&#39;|&rsquo;|&#8217;/g, "'")
    .replace(/&quot;|&#34;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim()
}
const occurrences = (text, needle) => { const t = text.toLowerCase(), n = needle.toLowerCase().replace(/[‘’]/g, "'"); let c = 0, i = 0; while ((i = t.indexOf(n, i)) >= 0) { c++; i += n.length } return c }

const pages = new Map()
async function fetchPage(p, manual) {
  const key = (manual ? 'M ' : 'F ') + p
  if (!pages.has(key)) pages.set(key, (async () => {
    for (let i = 0; ; i++) {
      try {
        const r = await fetch(BASE + p, { redirect: manual ? 'manual' : 'follow', headers: { 'user-agent': UA }, signal: AbortSignal.timeout(30_000) })
        return { status: r.status, location: r.headers.get('location') ?? '', text: manual ? '' : pageText(await r.text()) }
      } catch (e) { if (i >= 2) return { status: 0, location: '', text: '', error: String(e?.message ?? e).slice(0, 120) } }
    }
  })())
  return pages.get(key)
}
let carSlug
async function resolvePath(p) {
  if (!p.includes('{car}')) return p
  if (carSlug === undefined) {
    const r = await fetch(BASE + '/cars', { headers: { 'user-agent': UA } }).then((x) => x.text()).catch(() => '')
    carSlug = fleetCarSlug(r)
  }
  return carSlug ? p.replace('{car}', carSlug) : null
}

// "view" checks: the page in a real browser at 375 x 812 (a phone), the text it shows after its scripts ran.
// Playwright comes from PLAYWRIGHT_DIR (a folder with node_modules/playwright) or web/node_modules.
let browserP = null
const views = new Map()
async function viewText(p) {
  if (!views.has(p)) views.set(p, (async () => {
    if (!browserP) browserP = (async () => {
      const { createRequire } = await import('node:module')
      const req = createRequire(path.join(process.env.PLAYWRIGHT_DIR ?? path.join(root, 'web'), 'package.json'))
      const { chromium } = req('playwright')
      return chromium.launch()
    })()
    const browser = await browserP
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, userAgent: UA })
    const page = await ctx.newPage()
    try {
      const r = await page.goto(BASE + p, { waitUntil: 'networkidle', timeout: 45_000 }).catch(() => page.goto(BASE + p, { waitUntil: 'load', timeout: 45_000 }))
      await page.waitForTimeout(1500)
      return { status: r?.status() ?? 0, text: (await page.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ') }
    } catch (e) { return { status: 0, text: '', error: String(e?.message ?? e).slice(0, 120) } } finally { await ctx.close() }
  })())
  return views.get(p)
}

async function runCheck(line) {
  let m
  if ((m = line.match(/^view (\/\S*) (has|lacks|(?:count|most) (\d+)) "(.+)"$/))) {
    const p = await resolvePath(m[1]); if (!p) return { ok: false, detail: 'no car on /cars' }
    let r
    try { r = await viewText(p) } catch (e) { return { ok: false, detail: 'no browser: ' + String(e?.message ?? e).slice(0, 80) } }
    if (r.status !== 200) return { ok: false, detail: `${p} answered ${r.status || r.error} at 375 px` }
    const n = occurrences(r.text, m[4])
    if (m[2] === 'has') return { ok: n > 0, detail: n > 0 ? null : 'not shown at 375 px' }
    if (m[2] === 'lacks') return { ok: n === 0, detail: n === 0 ? null : `shown ${n} time(s) at 375 px` }
    if (m[2].startsWith('most')) return { ok: n <= Number(m[3]), detail: n <= Number(m[3]) ? null : `shown ${n} time(s) at 375 px, want at most ${m[3]}` }
    return { ok: n === Number(m[3]), detail: n === Number(m[3]) ? null : `shown ${n} time(s) at 375 px, want ${m[3]}` }
  }
  if ((m = line.match(/^page (\/\S*) names no owner$/))) {
    const r = await fetchPage(m[1], false)
    if (r.status !== 200) return { ok: false, detail: `${m[1]} answered ${r.status || r.error}` }
    const ok = privateName(r.text) === null
    return { ok, detail: ok ? null : "an owner's name is on the page" }
  }
  if ((m = line.match(/^page (\/\S*) (has|lacks|(?:count|most) (\d+)) "(.+)"$/))) {
    const p = await resolvePath(m[1]); if (!p) return { ok: false, detail: 'no car on /cars' }
    const r = await fetchPage(p, false)
    if (r.status !== 200) return { ok: false, detail: `${p} answered ${r.status || r.error}` }
    const n = occurrences(r.text, m[4])
    if (m[2] === 'has') return { ok: n > 0, detail: n > 0 ? null : 'text not on the page' }
    if (m[2] === 'lacks') return { ok: n === 0, detail: n === 0 ? null : `text found ${n} time(s)` }
    if (m[2].startsWith('most')) return { ok: n <= Number(m[3]), detail: n <= Number(m[3]) ? null : `text found ${n} time(s), want at most ${m[3]}` }
    return { ok: n === Number(m[3]), detail: n === Number(m[3]) ? null : `text found ${n} time(s), want ${m[3]}` }
  }
  if ((m = line.match(/^page (\/\S*) status (\d{3})( \S+)?$/))) {
    const p = await resolvePath(m[1]); if (!p) return { ok: false, detail: 'no car on /cars' }
    const r = await fetchPage(p, true)
    const loc = m[3]?.trim()
    const ok = r.status === Number(m[2]) && (!loc || r.location.replace(BASE, '') === loc)
    return { ok, detail: ok ? null : `${p} answered ${r.status || r.error}${r.location ? ' to ' + r.location : ''}` }
  }
  if ((m = line.match(/^code (\S+) has "(.+)"$/))) {
    if (!LIVE_SHA) return { ok: false, detail: 'skipped (LIVE_SHA unknown: scripts/live-sha.sh)' }
    // a migration folded into the baseline (REQ-1378): every live server ran it, and the deploy refuses a history without it
    if (FOLDED.has(path.basename(m[1]))) return { ok: true, detail: null }
    let src
    try { src = execFileSync('git', ['show', `${LIVE_SHA}:${m[1]}`], { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] }) } catch { return { ok: false, detail: `not in the live build ${LIVE_SHA.slice(0, 9)}` } }
    return src.includes(m[2]) ? { ok: true, detail: null } : { ok: false, detail: `text not in the live build ${LIVE_SHA.slice(0, 9)}` }
  }
  if ((m = line.match(/^(ci|doc) (\S+)( has "(.+)")?$/))) {
    const f = path.join(root, m[2])
    if (!fs.existsSync(f)) return { ok: false, detail: 'file not found' }
    if (m[4] && !fs.readFileSync(f, 'utf8').includes(m[4])) return { ok: false, detail: 'the file no longer says it' }
    return { ok: true, detail: null }
  }
  if (/^superseded /.test(line)) return { ok: true, detail: null }
  if (/^owner /.test(line)) return { ok: false, owner: true, detail: 'waits on the owner' }
  if (/^sql /is.test(line)) return { sql: line.slice(4) }
  return { ok: false, detail: 'unknown kind' }
}

// REQ-1149: when each REQ entry last changed: the newest commit time of its lines (one git blame of the file)
function entryChanges() {
  const out = new Map()
  const md = path.join(root, 'docs/owner/requirements.md')
  const ids = []
  let cur = null
  for (const ln of fs.readFileSync(md, 'utf8').split('\n')) {
    const h = ln.match(/^#{2,3} (REQ-\d{3,}) /)
    if (h) cur = h[1]
    else if (/^## /.test(ln)) cur = null
    ids.push(cur)
  }
  let line = 0
  for (const l of execFileSync('git', ['blame', '--line-porcelain', '--', 'docs/owner/requirements.md'], { cwd: root, encoding: 'utf8', maxBuffer: 256 << 20 }).split('\n')) {
    const m = l.match(/^[0-9a-f]{40} \d+ (\d+)/)
    if (m) { line = Number(m[1]); continue }
    const t = l.match(/^committer-time (\d+)/)
    const id = t && ids[line - 1]
    if (id) { const d = new Date(Number(t[1]) * 1000); if (!(out.get(id) > d)) out.set(id, d) }
  }
  return out
}
let stale = null
if (!arg('--ids') && !arg('--newly-done')) {
  let changes = new Map()
  try { changes = entryChanges() } catch (e) { console.error('::warning title=req-live-audit::no git history, "in progress" REQs are not checked for staleness: ' + String(e?.message ?? e).slice(0, 160)) }
  stale = staleReqs(all, new Date(), changes)
  if (arg('--stale')) fs.writeFileSync(arg('--stale'), stale.map(staleLine).join('\n') + (stale.length ? '\n' : ''))
}

const results = []
const sqlChecks = []
const queue = [...items]
await Promise.all(Array.from({ length: 6 }, async () => {
  while (queue.length) {
    const it = queue.shift()
    const checks = []
    for (const [n, line] of (it.live_checks ?? []).entries()) {
      const r = await runCheck(line)
      if ('sql' in r) { sqlChecks.push({ id: it.id, n, sql: r.sql }); checks.push({ line, ok: false, detail: 'skipped (no --sql)', pendingSql: true }) }
      else checks.push({ line, ...r })
    }
    results.push({ id: it.id, title: it.title, status: it.status, checks })
  }
}))

if (has('--sql') && sqlChecks.length) {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'reqlive-')), 'eval.sql')
  fs.writeFileSync(f, `select app.req_live_eval($reqlive$${JSON.stringify(sqlChecks)}$reqlive$::jsonb) as r`)
  let out = []
  try {
    const raw = JSON.parse(execFileSync('bash', [path.join(root, 'scripts/deploy/sb.sh'), 'sql-file', f], { encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'pipe'] }))
    out = typeof raw[0].r === 'string' ? JSON.parse(raw[0].r) : raw[0].r
  } catch (e) {
    // before migration 6530 is live: each check on its own (they are selects written in this repository)
    if (!/req_live_eval/.test(String(e?.stderr ?? e?.message ?? e))) console.error('::warning title=req-live-audit::the sql checks could not run (exit ' + (e?.status ?? 'unknown') + '); the text is hidden: this log is public')
    else {
      // before migration 6530 is live: the checks in batches of one select each; a batch with an error is split in two
      const sb = (q) => JSON.parse(execFileSync('bash', [path.join(root, 'scripts/deploy/sb.sh'), 'sql-file', q], { encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'pipe'] }))
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reqlive-'))
      const run = (batch) => {
        const q = path.join(dir, 'b.sql')
        fs.writeFileSync(q, 'select jsonb_build_array(' + batch.map((c) => `(${c.sql})::boolean`).join(',\n') + ') as r')
        try {
          const r = sb(q)[0].r, arr = typeof r === 'string' ? JSON.parse(r) : r
          batch.forEach((c, i) => out.push({ id: c.id, n: c.n, ok: arr[i] === true, detail: arr[i] === true ? null : 'returned ' + arr[i] }))
        } catch (e2) {
          if (batch.length === 1) out.push({ id: batch[0].id, n: batch[0].n, ok: false, detail: 'error: ' + String(e2?.stderr ?? e2?.message ?? e2).replace(/\s+/g, ' ').slice(0, 200) })
          else { const h = batch.length >> 1; run(batch.slice(0, h)); run(batch.slice(h)) }
        }
      }
      for (let i = 0; i < sqlChecks.length; i += 200) run(sqlChecks.slice(i, i + 200))
    }
  }
  for (const o of out) {
    const c = results.find((r) => r.id === o.id)?.checks[o.n]
    if (c) Object.assign(c, { ok: o.ok, detail: safeSqlDetail(o.detail), pendingSql: false })
  }
}

for (const r of results) {
  r.ok = r.checks.length > 0 && r.checks.every((c) => c.ok)
  r.owner = r.checks.some((c) => c.owner)
  r.failed = r.checks.filter((c) => !c.ok).map((c) => `${c.line.slice(0, 160)} (${c.detail})`)
}
if (browserP) await (await browserP.catch(() => null))?.close()
results.sort((a, b) => Number(a.id.slice(4)) - Number(b.id.slice(4)))
const report = { base: BASE, at: new Date().toISOString(), results }
if (arg('--out')) fs.writeFileSync(arg('--out'), JSON.stringify(report, null, 1))

if (has('--report-db')) {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'reqlive-')), 'report.sql')
  const slim = results.filter((r) => r.checks.length && !r.checks.some((c) => c.pendingSql)).map(({ id, title, status, ok, failed }) => ({ id, title, status, ok, failed }))
  const stalePart = stale ? { stale: stale.map(({ id, title, status, age_days, idle_days }) => ({ id, title, status, age_days, idle_days })) } : {}
  fs.writeFileSync(f, `select app.req_live_audit_report($reqlive$${JSON.stringify({ results: slim, ...stalePart })}$reqlive$::jsonb) as r`)
  try { console.log('Admin To dos: ' + execFileSync('bash', [path.join(root, 'scripts/deploy/sb.sh'), 'sql-file', f], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()) }
  catch (e) { console.error('::error title=req-live-audit::could not report to the database (exit ' + (e?.status ?? 'unknown') + '); the text is hidden: this log is public'); process.exitCode = 1 }
}

const done = results.filter((r) => r.status === 'done')
const regress = done.filter((r) => !r.ok)
const ready = results.filter((r) => r.status !== 'done' && r.ok)
const noCheck = results.filter((r) => r.checks.length === 0)
console.log(`live audit of ${BASE}: ${results.length} REQs; done ${done.length} (${regress.length} failing); not done but passing ${ready.length}; owner steps ${results.filter((r) => r.owner).length}; no live check ${noCheck.length}`)
for (const r of regress) console.log(`FAIL ${r.id} ${r.title}: ${r.failed.join('; ')}`)
if (stale) {
  console.log(`stale requests (REQ-1149): ${stale.length}; not started ${stale.filter((x) => x.status === 'not started').length}, in progress with no change ${stale.filter((x) => x.status === 'in progress').length}`)
  for (const x of stale) console.log(staleLine(x))
}
if (has('--verbose')) for (const r of results.filter((x) => x.status !== 'done' || x.ok)) console.log(`${r.ok ? 'PASS' : r.owner ? 'OWNER' : r.checks.length ? 'OPEN' : 'NOCHECK'} ${r.id} [${r.status}] ${r.title}${r.ok ? '' : ': ' + r.failed.join('; ')}`)
// REQ-1195: the workflow passes --soft, so a regression is an Admin To do and an annotation, not a failed-run alert on the owner's phone
if (regress.length && !has('--soft')) process.exitCode = 1
