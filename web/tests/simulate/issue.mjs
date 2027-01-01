// Keeps one issue with the new faults of the last run: opened when there are some, rewritten each run, closed when there are none.
//   node issue.mjs report.json report.md        GH_TOKEN and GITHUB_REPOSITORY come from the workflow
import { readFileSync } from 'node:fs';
const TITLE = 'Simulation: new faults on the website'; const api = `https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}`;
const call = async (path, method = 'GET', body) => { const r = await fetch(api + path, { method, headers: { authorization: `Bearer ${process.env.GH_TOKEN}`, accept: 'application/vnd.github+json' }, body: body && JSON.stringify(body) }); if (!r.ok) throw new Error(`${method} ${path}: ${r.status}`); return r.json(); };
const { fresh, sum } = JSON.parse(readFileSync(process.argv[2], 'utf8')); const run = `https://github.com/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`;
const open = (await call('/issues?state=open&per_page=100&creator=github-actions%5Bbot%5D')).find((i) => i.title === TITLE);
const whole = process.env.JOBS === 'success' && sum.length > 0; // a run that broke says nothing about the faults it did not look for
if (fresh) { const body = `${readFileSync(process.argv[3], 'utf8').slice(0, 60000)}\n\n[The run, with pictures](${run}). Fix a fault, or write it into web/tests/simulate/known with the reason. This issue closes itself when nothing is left.`; if (open) await call(`/issues/${open.number}`, 'PATCH', { body }); else await call('/issues', 'POST', { title: TITLE, body }); }
else if (open && whole) await call(`/issues/${open.number}`, 'PATCH', { state: 'closed' });
if (!whole) console.log('::warning::Some parts of the simulation did not run to the end. See their logs.');
