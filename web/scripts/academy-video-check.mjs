#!/usr/bin/env node
// REQ-154 (Nov 29): every academy lesson video has a voice track and the CarmaCars brand.
//   node scripts/academy-video-check.mjs file.mp4 [...]       checks local files
//   node scripts/academy-video-check.mjs --base https://carmacars.ca   checks every stored current video of the site
// For each video: ffprobe's streams (an audio stream as long as the video), ffmpeg volumedetect on a stretch of the voice
// (not silent), and two frames as RGB (one in the intro card, one half way) checked for the brand colours
// (src/features/academy/video-check.ts). Prints one line a video and the counts; exits 1 when any video fails.
// academy-videos.mjs runs checkVideo on each new render before it is stored.
import { spawnSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { INTRO_S, LESSON_W, LESSON_H } from '../src/features/academy/video.ts';
import { brandProblems, voiceProblems } from '../src/features/academy/video-check.ts';

const run = (cmd, args) => {
  const p = spawnSync(cmd, args, { maxBuffer: 64 * 1024 * 1024 });
  if (p.status !== 0) throw new Error(`${cmd}: ${String(p.stderr).trim().split('\n').slice(-2).join(' ')}`);
  return p;
};
const hdr = (headers) => (headers ? ['-headers', Object.entries(headers).map(([k, v]) => `${k}: ${v}\r\n`).join('')] : []);
const frame = (src, at, headers) => new Uint8Array(run('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...hdr(headers), '-ss', String(at), '-i', src, '-frames:v', '1',
  '-vf', `scale=${LESSON_W}:${LESSON_H}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']).stdout);

/** The problems of one video (a path or an address): [] when it has the voice and the brand. */
export function checkVideo(src, headers) {
  const probe = JSON.parse(String(run('ffprobe', ['-v', 'error', ...hdr(headers), '-show_entries', 'stream=codec_type,duration:format=duration', '-of', 'json', src]).stdout));
  const seconds = Number(probe.format?.duration) || 0;
  let meanDb = null;
  if ((probe.streams ?? []).some((s) => s.codec_type === 'audio')) {
    // a stretch of the first scenes, after the intro's quiet
    const vd = String(run('ffmpeg', ['-hide_banner', ...hdr(headers), '-ss', String(INTRO_S), '-t', '8', '-i', src, '-vn', '-af', 'volumedetect', '-f', 'null', '-']).stderr);
    const m = /mean_volume:\s*(-?[\d.]+|-inf) dB/.exec(vd);
    meanDb = m && m[1] !== '-inf' ? Number(m[1]) : null;
  }
  const problems = voiceProblems(probe.streams ?? [], seconds, meanDb);
  problems.push(...brandProblems(frame(src, INTRO_S * 0.6, headers), frame(src, Math.max(INTRO_S + 0.5, seconds / 2), headers)));
  return problems;
}

async function main() {
  const i = process.argv.indexOf('--base');
  let items, headers;
  if (i > 0) {
    const base = process.argv[i + 1].replace(/\/$/, '');
    const key = process.env.LINK_SIGNING_KEY;
    if (!key) throw new Error('LINK_SIGNING_KEY is not set');
    headers = { authorization: `Bearer ${createHmac('sha256', key).update('carmacars-listing-worker-v1').digest('hex')}` };
    const r = await fetch(`${base}/api/jobs/academy-video?stored=1`, { headers });
    if (!r.ok) throw new Error(`The stored list did not answer (${r.status})`);
    const { look, videos } = await r.json();
    const old = videos.filter((v) => v.version < look);
    if (old.length) console.log(`${old.length} lesson${old.length === 1 ? '' : 's'} still on an older video (not offered to staff; made again by the job)`);
    items = videos.filter((v) => v.version >= look).map((v) => ({ name: v.title, src: `${base}/api/jobs/academy-video?file=${encodeURIComponent(v.path)}` }));
  } else items = process.argv.slice(2).filter((a) => !a.startsWith('--')).map((f) => ({ name: f, src: f }));
  let bad = 0, silent = 0, unbranded = 0;
  for (const it of items) {
    let p;
    try { p = checkVideo(it.src, headers); } catch (e) { p = [`not readable (${e instanceof Error ? e.message : e})`]; }
    if (p.length) bad++;
    if (p.some((x) => x.includes('audio'))) silent++;
    if (p.some((x) => x.includes('CarmaCars'))) unbranded++;
    console.log(`${p.length ? 'FAIL' : 'ok  '} ${it.name}${p.length ? `: ${p.join('; ')}` : ''}`);
  }
  console.log(`${items.length} videos checked: ${silent} without a voice, ${unbranded} not branded, ${bad} failed`);
  if (bad) process.exitCode = 1;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
