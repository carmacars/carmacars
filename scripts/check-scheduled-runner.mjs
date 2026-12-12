#!/usr/bin/env node
// REQ-1099: every workflow with a cron schedule runs on our own server (vars.OPS_RUNNER), falling back to GitHub's runner
// only while the variable is unset. GitHub-hosted minutes are for CI and deploys only (owner, Dec 12).
import { readdirSync, readFileSync } from 'node:fs'
const dir = '.github/workflows'
const bad = []
for (const f of readdirSync(dir).filter((x) => x.endsWith('.yml'))) {
  const t = readFileSync(`${dir}/${f}`, 'utf8')
  if (!/^\s*schedule:/m.test(t)) continue
  for (const m of t.matchAll(/^\s*runs-on:\s*(.+)$/gm)) {
    if (!m[1].includes('vars.OPS_RUNNER')) bad.push(`${f}: runs-on ${m[1].trim()}`)
  }
}
if (bad.length) { console.error('Scheduled workflows must use vars.OPS_RUNNER (REQ-1099):\n' + bad.join('\n')); process.exit(1) }
console.log('scheduled workflows all use vars.OPS_RUNNER')
