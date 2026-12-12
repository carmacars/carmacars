#!/usr/bin/env node
// REQ-1021 (Dec 12): screenshots of live carmacars.ca pages at 375 px (phone) and 1440 px (desktop), for threads whose
// containers cannot reach the site. Run by req-live-audit.yml (input "shots"). Usage:
//   node scripts/live-shots.mjs --out DIR /path [/path ...]
// For each path and width: DIR/<slug>-<width>.png (full page) and one line on stdout:
//   SHOT <path> <width> status=<code> overflow=<px wider than the screen, 0 is good> placeLinks=<links to place pages> [wide=<first offending elements>]
// Exit 1 when a page does not answer 200 or runs wider than the screen (REQ-815 overflow rule).
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const args = process.argv.slice(2)
const oi = args.indexOf('--out')
const out = oi >= 0 ? args.splice(oi, 2)[1] : 'live-shots'
const BASE = (process.env.BASE_URL ?? 'https://carmacars.ca').replace(/\/$/, '')
const paths = args.flatMap((a) => a.split(',')).map((p) => p.trim()).filter(Boolean).map((p) => (p.startsWith('/') ? p : '/' + p))
if (!paths.length) { console.error('usage: live-shots.mjs --out DIR /path [/path ...]'); process.exit(2) }
fs.mkdirSync(out, { recursive: true })

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const req = createRequire(path.join(process.env.PLAYWRIGHT_DIR ?? path.join(root, 'web'), 'package.json'))
const { chromium } = req('playwright')
const browser = await chromium.launch()
let bad = 0
for (const p of paths) {
  for (const width of [375, 1440]) {
    const phone = width === 375
    const ctx = await browser.newContext({ viewport: { width, height: phone ? 812 : 900 }, isMobile: phone, hasTouch: phone })
    const page = await ctx.newPage()
    const slug = (p.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'home').slice(0, 80)
    let status = 0
    try {
      // Pages that keep a connection open (chat, maps) never reach networkidle: wait for load, then up to 10 s more.
      const r = await page.goto(BASE + p, { waitUntil: 'load', timeout: 45000 })
      status = r?.status() ?? 0
      await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {})
      await page.waitForTimeout(800)
      const o = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth
        const wide = [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > vw + 1)
          .filter((e) => getComputedStyle(e).position !== 'fixed').slice(0, 3)
          .map((e) => e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.split(/\s+/)[0] : ''))
        // REQ-1001 (Google spam: long location lists): how many links on the page go to a place page
        const pl = [...document.querySelectorAll('a[href]')].filter((a) => /^\/(car-rental|places|airport-car-rental|delivery)\/[^?#]*[a-z]/.test(a.getAttribute('href') ?? ''))
          .map((a) => `${a.closest('footer') ? 'footer' : a.closest('header,nav') ? 'nav' : 'body'}\t${a.getAttribute('href')}\t${(a.textContent ?? '').trim().slice(0, 60)}`)
        return { over: Math.max(0, document.documentElement.scrollWidth - vw), wide, places: pl.length, pl }
      })
      if (width === 375) fs.writeFileSync(path.join(out, `${slug}-links.txt`), o.pl.join('\n') + '\n')
      await page.screenshot({ path: path.join(out, `${slug}-${width}.png`), fullPage: true })
      if (status !== 200 || o.over > 0) bad++
      console.log(`SHOT ${p} ${width} status=${status} overflow=${o.over} placeLinks=${o.places}${o.wide.length && o.over ? ' wide=' + o.wide.join(',') : ''} file=${slug}-${width}.png`)
    } catch (e) {
      bad++
      console.log(`SHOT ${p} ${width} status=${status} error=${String(e?.message ?? e).split('\n')[0].slice(0, 160)}`)
    }
    await ctx.close()
  }
}
await browser.close()
process.exit(bad ? 1 : 0)
