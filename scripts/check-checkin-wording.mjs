#!/usr/bin/env node
// REQ-803 (owner, said many times): handing the car TO the customer (the pickup, a delivery) is the CHECK-IN. The customer returning it,
// or us collecting it from them, is the CHECK-OUT. Fails with file:line when a line uses a phrase that pairs them the wrong way, in
// anything a person reads: emails, the apps, guides, the academy, seeds, new migrations, docs.
// The monthly "check-in visit" of a long rental and "checked in person" (a licence checked face to face) are other things and are not matched.
//   node scripts/check-checkin-wording.mjs [--all]   (--all also reads migration history, which is never edited: 0740 and 6080 fix its text)
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const CI = String.raw`check(?:ed|ing)?[- ]?in(?!\s+visit)(?!\w)(?! person)`;   // check-in, checked in, check in
const CO = String.raw`check(?:ed|ing)?[- ]?out(?!\w)`;
const BAD = [
  // a label chosen by the kind of handover: pickup is Check in, return is Check out (buttons, headings, notices)
  [new RegExp(String.raw`'(?:pickup|handover|delivery)'\s*\?\s*['\`"][^'\`"]*\bcheck(?:ed)?[- ]out`, 'i'), 'a pickup label says check-out'],
  [new RegExp(String.raw`'return'\s*\?\s*['\`"][^'\`"]*\bcheck(?:ed)?[- ]in(?!\\s+visit)`, 'i'), 'a return label says check-in'],
  [new RegExp(String.raw`\bmid-trip ${CI}`, 'i'), 'the mid-trip message is a check, not a check-in'],
  [new RegExp(String.raw`${CI}\s*\(\s*return`, 'i'), 'check-in (return): the return is the check-out'],
  [new RegExp(String.raw`${CO}\s*\(\s*pick`, 'i'), 'check-out (pickup): the pickup is the check-in'],
  [new RegExp(String.raw`\breturn(?:s|ed)?\s+${CI}`, 'i'), 'return check-in: the return is the check-out'],
  [new RegExp(String.raw`(?<!return )\b(?:pick-?up|picked up|handover|hand-over|delivery)\s*(?:\(|:|,|is|=)\s*(?:the\s+)?${CO}`, 'i'), 'pickup is the check-in'],
  [new RegExp(String.raw`\b(?:return|drop-?off)\s*(?:\(|:|is|=)\s*(?:the\s+)?${CI}`, 'i'), 'return is the check-out'],
  [new RegExp(String.raw`${CI}\s+(?:statement|assessment)`, 'i'), 'the statement and the assessment follow the check-out'],
  [new RegExp(String.raw`(?:came back|comes back|is back|was back)\b[^.;|]{0,40}\b${CI}`, 'i'), 'a car that is back is checked out'],
  [new RegExp(String.raw`${CI}[^.;|]{0,25}\b(?:came back|comes back|is back|was back|due back)`, 'i'), 'a car that is back is checked out'],
  [new RegExp(String.raw`\bcheck(?:ed)?\s+(?:the\s+|your\s+)?(?:car|vehicle)\s+in\b[^.;|]{0,30}\b(?:back|return)`, 'i'), 'a car that is back is checked out'],
  [new RegExp(String.raw`\b(?:back|return)[^.;|]{0,30}\bcheck(?:ed)?\s+(?:the\s+|your\s+)?(?:car|vehicle)\s+in\b`, 'i'), 'a car that is back is checked out'],
];
// right uses that look wrong to a pattern
const OK = [/check the car in or out/gi, /pickup until [^.]*checked out/gi, /checked in \(the "as picked up" copy\)/gi, /Hand over the car and all keys',\s*'That moment is your check-out time/gi,
  /(?:pick-?up|picked up|handover)[^.;|]{0,12}\((?:the )?check-in\)/gi, /check-in[^.;|]{0,12}\((?:the )?(?:pick-?up|handover)\)/gi,
  /check-out[^.;|]{0,12}\((?:the )?return\)/gi, /return[^.;|]{0,12}\((?:the )?check-out\)/gi, /(?:pick-?up|handover) and check-out is the return/gi,
  /a return is never called a check-in/gi, /came back as it left: use the check-in photos/gi, /Not a check-in/gi, /so nobody reads it as the pickup/gi, /is checked out on a confirmed/gi];
const SKIP_FILE = /^(?:scripts\/check-checkin-wording|supabase\/tests\/|web\/tests\/|docs\/owner\/|docs\/changes\/|docs\/releases\/|docs\/audit\/|docs\/source\/|docs\/blueprint\/|web\/src\/generated\/|web\/src\/lib\/db\/types\.ts|web\/src\/features\/investor\/updates-data|seo\/batches\/|web\/scripts\/content\/seo-content)/;
const HISTORY = /^supabase\/(?:migrations\/(?!6[1-9]\d\d_)|seed\/\d{4}_)|^supabase\/seed\/0018/;
const all = process.argv.includes('--all');
const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8', maxBuffer: 1 << 28 }).split('\0').filter(Boolean)
  .filter((f) => /\.(?:mjs|js|ts|tsx|sql|json|md|html|txt|yml|py)$/.test(f) && !SKIP_FILE.test(f) && !/(?:^|\/)node_modules\//.test(f))
  .filter((f) => all || !HISTORY.test(f));
let hits = 0;
for (const f of files) {
  let t; try { t = readFileSync(f, 'utf8'); } catch { continue; }
  t.split('\n').forEach((ln, i) => {
    if (ln.length > 20000 || /wording-ok/.test(ln)) return;
    let s = ln; for (const re of OK) s = s.replace(re, ' ');
    for (const [re, why] of BAD) if (re.test(s)) { console.log(`${f}:${i + 1}: ${why}: ${ln.trim().slice(0, 160)}`); hits++; break; }
  });
}
if (hits) { console.error(`CHECK-IN WORDING FAILED: ${hits} line(s). Handing the car to the customer is the check-in; the customer returning it (or us collecting it) is the check-out.`); process.exit(1); }
console.log('check-in wording: ok');
