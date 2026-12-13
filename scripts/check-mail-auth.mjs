// REQ-1142: our sending domain must pass SPF (SES) and publish DMARC, or Apple's Hide My Email relay and others drop our mail.
// Usage: node scripts/check-mail-auth.mjs [domain] [dkim-selector ...]   (SES DKIM selectors are in the SES console; each is <token>._domainkey)
import { resolveTxt, resolveCname } from 'node:dns/promises';
const [domain = 'carmacars.ca', ...selectors] = process.argv.slice(2);
const txt = async (n) => (await resolveTxt(n).catch(() => [])).map((a) => a.join(''));
const bad = [];
const spf = (await txt(domain)).find((t) => t.startsWith('v=spf1'));
if (!spf) bad.push(`no SPF record on ${domain}`);
else if (!spf.includes('include:amazonses.com')) bad.push(`SPF on ${domain} lacks include:amazonses.com: ${spf}`);
if (!(await txt(`_dmarc.${domain}`)).some((t) => t.startsWith('v=DMARC1'))) bad.push(`no DMARC record on _dmarc.${domain}`);
for (const s of selectors) if (!(await resolveCname(`${s}._domainkey.${domain}`).catch(() => [])).length) bad.push(`no DKIM CNAME for ${s}._domainkey.${domain}`);
if (!selectors.length) console.log('DKIM not checked: pass the SES selectors as arguments.');
if (bad.length) { console.error(bad.map((b) => 'FAIL ' + b).join('\n')); process.exit(1); }
console.log(`OK mail auth for ${domain}`);
