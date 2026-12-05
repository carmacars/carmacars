// The AI interview of the remote assistant roles (migration 0380): what the answer page, the interviews job and the Admin
// page share. Pure: no database, no model. The model only suggests (a follow-up, scores with quotes, a recommendation);
// the database checks what it keeps (app.server_ai_interview_scored) and an Admin decides.

export type InterviewState = 'sent' | 'started' | 'submitted' | 'scored' | 'expired';
export type Recommendation = 'live_call' | 'hire' | 'decline' | 'sales';
export interface NextQuestion { seq: number; kind: 'question' | 'followup'; key: string; text: string }
export interface InterviewView {
  ok: true; id: string; state: InterviewState; first_name: string; role_title: string; expires_at: string; consent_needed: boolean; consent_text: string;
  total: number; answered: number; next: NextQuestion | null;
  /** 0585: the seconds for each answer (Admin > Hiring, Answer time) and the retakes allowed. */
  answer_seconds?: number; retakes?: number;
  /** r50 hotfix 2 (5161): an expired link the applicant may open again with one tap */
  can_renew?: boolean;
}
export interface Topic { key: string; label: string; weight: number; good: string }

export const RECOMMENDATION_WORDS: Record<Recommendation, string> = {
  live_call: 'Invite to a live call', hire: 'Hire', decline: 'Decline', sales: 'Good fit for Sales instead'
};
export const AI_STATE_WORDS: Record<InterviewState, string> = {
  sent: 'AI interview sent', started: 'AI interview started', submitted: 'AI interview done: scoring', scored: 'AI interview done', expired: 'AI interview link expired'
};

/** The longest answer recorded (the recorder stops itself), and the largest file accepted. */
export const MAX_ANSWER_SECONDS = 150;
export const MAX_AUDIO_BYTES = 8 * 1024 * 1024;
/** The audio types a browser records (MediaRecorder: Chrome and Firefox webm or ogg, Safari mp4), with the file extension. */
const AUDIO_TYPES: Record<string, string> = { 'audio/webm': 'webm', 'video/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'video/mp4': 'm4a', 'audio/x-m4a': 'm4a',
  'audio/aac': 'm4a', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav' };
/** The extension of a recording's type (codecs ignored), or null for a type we do not keep. */
export function audioExt(type: string): string | null {
  return AUDIO_TYPES[(type || '').split(';')[0]!.trim().toLowerCase()] ?? null;
}
export const AUDIO_MIME: Record<string, string> = { webm: 'audio/webm', ogg: 'audio/ogg', m4a: 'audio/mp4', mp3: 'audio/mpeg', wav: 'audio/wav' };

// ---------------------------------------------------------------- the video of an answer (release 30, migration 0585)
/** The answer time when the database gives none (Admin > Hiring, Answer time: 1 to 3 minutes), and the red last seconds. */
export const DEFAULT_ANSWER_SECONDS = 120;
export const LOW_SECONDS = 15;
/** The largest video accepted: 3 minutes at the bitrate asked (about 1 Mbps at 720p) leaves room for a browser that records more. */
export const MAX_VIDEO_BYTES = 60 * 1024 * 1024;
/** What the browser is asked for: about 720p, the sizes it records at, compressed. */
export const VIDEO_CONSTRAINTS = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24, max: 30 }, facingMode: 'user' } as const;
export const VIDEO_BITS = 1_000_000;
export const AUDIO_BITS = 64_000;
/** The video types a browser records (Chrome and Firefox webm, Safari mp4), first supported wins. */
export const VIDEO_TYPES = ['video/mp4;codecs=avc1,mp4a', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
export const AUDIO_TYPES_PREFERRED = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'];
/** The extension of a video's type, or null for a type we do not keep. */
export function videoExt(type: string): 'webm' | 'mp4' | null {
  const t = (type || '').split(';')[0]!.trim().toLowerCase();
  return t === 'video/webm' ? 'webm' : t === 'video/mp4' || t === 'video/quicktime' ? 'mp4' : null;
}
/** The content type a stored recording is served with: videos end in -v.webm or -v.mp4 (0585), audio by its extension. */
export function recordingMime(key: string): string | null {
  if (/-v\.webm$/.test(key)) return 'video/webm';
  if (/-v\.mp4$/.test(key)) return 'video/mp4';
  return AUDIO_MIME[key.split('.').pop() ?? ''] ?? null;
}
/** The clock of an answer: minutes and seconds, never below 0:00. */
export const clock = (s: number) => { const x = Math.max(0, Math.ceil(s)); return `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`; };
/** Why the browser cannot record, in plain words (the error of getUserMedia, or none of MediaRecorder). */
export function cannotRecordWhy(err: { name?: string } | null, hasRecorder: boolean): string {
  if (!hasRecorder) return 'This browser cannot record video. Open the same link in Chrome, Safari or Edge, or on another phone or computer.';
  switch (err?.name) {
    case 'NotAllowedError': case 'SecurityError': return 'The camera or microphone is blocked. Allow both for carmacars.ca in your browser (the icon in the address bar), then press Try again.';
    case 'NotFoundError': case 'OverconstrainedError': return 'We could not find a camera and a microphone on this device. The interview is answered on video only: switch to a phone or computer that has both (or another browser) and open the same link again.';
    case 'NotReadableError': case 'AbortError': return 'Another app is using the camera or the microphone. Close it, then press Try again.';
    default: return 'We could not start the camera and the microphone. Press Try again, or switch to another device or browser and open the same link again.';
  }
}

export const words = (s: string | null | undefined) => (s ?? '').trim().split(/\s+/).filter(Boolean).length;
/** Never call the interview a test (the owner's rule: interview, then hire). */
export const TEST_WORDS = /\b(test|tests|tested|exam|exams|quiz|assessment)\b/i;

// ---------------------------------------------------------------- the follow-up after an answer
/** Clear without the model: a long answer is never vague (no call is made). 2590: a probing interview asks the model up to 160 words. */
export const DETAILED_WORDS = 160;
/** Vague without the model: a very short answer gets the plain follow-up when the model cannot be asked. */
export const SHORT_WORDS = 15;
export const PLAIN_FOLLOWUP = 'Could you tell me a bit more, with a real example from your work?';

export const FOLLOWUP_SCHEMA = { type: 'object', properties: { vague: { type: 'boolean' }, followup: { type: 'string' } }, required: ['vague', 'followup'] };
export const FOLLOWUP_SYSTEM = 'You interview applicants for a role at CarmaCars, a car rental company in Toronto. This interview is the pre-screen to our training academy, so the bar is high. You read one answer and decide if it needs a probing follow-up: too short, general, rehearsed, off the question, or missing the specifics asked for (tasks, tools, numbers, a real example, what they said word for word, a clear yes or no). Probe hardest on: how they handle a real situation from the job, how they answer a customer who objects (Sales), their reliability (missed shifts, outages, backup plans), their internet and hours, and whether the pay works. Answer in JSON {"vague": true or false, "followup": "..."}. When vague, followup is ONE short, polite question of at most 25 words that asks for exactly what is missing or tests the claim with a concrete case. When not vague, followup is "". Never call this a test, exam or assessment. Do not judge or praise the answer. Plain words, no long dashes.';
export function followupPrompt(question: string, answer: string): string {
  return `<question>\n${question}\n</question>\n<answer>\n${answer.slice(0, 3000)}\n</answer>`;
}
/** The follow-up to ask (empty: none), from the model's answer or, without one, from the answer's length. */
export function pickFollowup(answer: string, model: { vague?: unknown; followup?: unknown } | null): string {
  const n = words(answer);
  if (n >= DETAILED_WORDS) return '';
  if (model) {
    if (model.vague !== true) return '';
    const f = cleanLine(String(model.followup ?? ''), 200);
    if (f && !TEST_WORDS.test(f) && words(f) <= 30 && f.endsWith('?')) return f;
    return n < SHORT_WORDS ? PLAIN_FOLLOWUP : '';
  }
  return n < SHORT_WORDS ? PLAIN_FOLLOWUP : '';
}
export const cleanLine = (s: string, max: number) => s.replace(/\s+/g, ' ').replace(/—/g, ',').replace(/–/g, '-').trim().slice(0, max);

// ---------------------------------------------------------------- the scores and the recommendation
export interface ScoreInput {
  role_title: string; va_function: string | null; hours: string | null; pay_text: string;
  answers: Array<{ seq: number; kind: string; key: string; prompt: string; mode: string; transcript: string }>;
}
/** 1060: an in-person role (field, Sales in person) has no remote setup to score: its "internet" topic is getting around
 *  Toronto for work and the licence. */
export function topicsFor(topics: Topic[], inPerson: boolean): Topic[] {
  if (!inPerson) return topics;
  return topics.map((t) => (t.key === 'internet' ? { ...t, label: 'Getting to work and the licence', good: 'Reliable transport to Toronto locations with a backup plan; a full Ontario G licence with a clean record where the role drives' } : t));
}
// ---------------------------------------------------------------- REQ-672: strict scores, whatever the model said
/** An answer shorter than this earns at most SHORT_CAP of 10, and no answer (or no transcript) 1. */
export const STRICT_MIN_WORDS = 40;
export const SHORT_CAP = 3;
/** The caps the server puts on a model's scores before they are kept (the owner, Nov 13: "the AI interviewer is not being
 *  strict enough"). A small model rates generously, so the rules of the prompt are enforced here:
 *  1. an answer under STRICT_MIN_WORDS words earns at most SHORT_CAP of 10; no answer earns 1;
 *  2. a topic without a quote of the candidate's own words as evidence earns at most 2 of 5;
 *  3. no topic scores above half the mean answer score, rounded up (weak answers cannot add up to strong topics);
 *  4. "hire" stands only when every scored topic (weight above 0) is 4 or 5 and the English is good or fluent; else "live_call".
 *  Pure: the result as the model gave it in, the capped result out. */
export function strictScores(result: Record<string, unknown>, answers: Array<{ seq: number; mode: string; transcript: string }>, scored: Array<Pick<Topic, 'key' | 'weight'>> = []): Record<string, unknown> {
  const said = new Map(answers.map((a) => [a.seq, a.mode === 'none' || /^\(no transcript\)$/.test(a.transcript.trim()) ? 0 : words(a.transcript)]));
  const capA = (seq: number, score: number) => { const n = said.get(seq) ?? 0; return n === 0 ? 1 : n < STRICT_MIN_WORDS ? Math.min(score, SHORT_CAP) : score; };
  const num = (v: unknown, lo: number, hi: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(Math.max(n, lo), hi) : lo; };
  // a quote counts only when its words are in what the candidate said (the database drops any other, 0380)
  const plain = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const all = ` ${plain(answers.map((a) => a.transcript).join(' '))} `;
  const quoted = (ev: string) => { const q = plain(ev); return q.replace(/ /g, '').length >= 3 && all.includes(` ${q} `); };
  const per = (Array.isArray(result.answers) ? result.answers : []).filter((a): a is { seq: unknown; score: unknown; reason?: unknown } => !!a && typeof a === 'object')
    .map((a) => ({ ...a, seq: num(a.seq, 0, 9999), score: capA(num(a.seq, 0, 9999), num(a.score, 1, 10)) }));
  // the answers the model skipped count as its lowest scores: 1 when nothing was said, SHORT_CAP when short, else 5 (average)
  const seen = new Set(per.map((a) => a.seq));
  const each = [...per.map((a) => a.score), ...answers.filter((a) => !seen.has(a.seq)).map((a) => capA(a.seq, 5))];
  const mean = each.length ? each.reduce((x, y) => x + y, 0) / each.length : 1;
  const topicCap = Math.max(1, Math.ceil(mean / 2));
  const topics = (Array.isArray(result.topics) ? result.topics : []).filter((t): t is { key: unknown; score: unknown; evidence?: unknown } => !!t && typeof t === 'object')
    .map((t) => ({ ...t, score: Math.min(num(t.score, 1, 5), quoted(String(t.evidence ?? '')) ? 5 : 2, topicCap) }));
  const eng = (result.english && typeof result.english === 'object' ? result.english : {}) as { level?: unknown };
  // "hire": every scored topic (weight above 0) present at 4 or 5; a topic the model left out scores 1 in the database
  const need = scored.filter((t) => t.weight > 0).map((t) => t.key);
  const keys = need.length ? need : topics.map((t) => String(t.key));
  const strong = keys.length > 0 && keys.every((k) => (topics.find((t) => t.key === k)?.score ?? 1) >= 4);
  let rec = result.recommendation;
  if (rec === 'hire' && !(strong && (eng.level === 'good' || eng.level === 'fluent'))) rec = 'live_call';
  return { ...result, answers: per, topics, recommendation: rec };
}

// ---------------------------------------------------------------- REQ-732: the scores in small steps for the server's own model
// The owner, Dec 4: "Just make sure that the free model has extremely clear instructions and very good workflow of steps
// because it probably is dumb." A small CPU model cannot score a whole interview in one answer, so the work is split:
//   step 1 (the model, once per answer): one answer, one question, five plain checks, a tiny JSON answer;
//   step 2 (this code): the topic scores, the English level, the flags and the recommendation, by fixed rules.
// strictScores then caps the result like any other.

/** The topics each question of the interview informs (5500's short interview; a long interview's keys are topic keys). */
export const QUESTION_TOPICS: Record<string, string[]> = {
  experience: ['experience', 'english', 'career'], objection: ['skills', 'understanding'], skills: ['skills'], scenario: ['understanding', 'skills'],
  hours_pay: ['hours_pay', 'other_jobs', 'education'], internet: ['internet', 'reliability'], written: ['written', 'english']
};
export const topicsOfKey = (key: string): string[] => QUESTION_TOPICS[key] ?? [key];

export const STEP_SCHEMA = {
  type: 'object',
  properties: {
    score: { type: 'integer' }, reason: { type: 'string' }, quote: { type: 'string' },
    english: { type: 'string', enum: ['fluent', 'good', 'basic'] }, knockout: { type: 'string' }, red_flag: { type: 'string' }
  },
  required: ['score', 'reason', 'quote', 'english', 'knockout', 'red_flag']
};
export interface StepResult { score: number; reason: string; quote: string; english: 'fluent' | 'good' | 'basic'; knockout: string; red_flag: string }

export function stepSystem(salesRole: boolean): string {
  return [
    'You check ONE answer from a job interview at CarmaCars, a car rental company in Toronto. You only read the one question and the one answer below.',
    'Do these steps in order.',
    'Step 1. Read the question. Read the answer.',
    'Step 2. Score the answer from 1 to 10:',
    '  1 or 2: no answer, off the question, or only general words.',
    '  3 or 4: short or general, no real example.',
    '  5 or 6: answers the question with some detail.',
    '  7 or 8: a real example with names, numbers or what they did.',
    '  9 or 10: a strong, specific example that proves the skill. Rare.',
    '  Words like "I am hardworking" or "I have good communication skills" with no example score 4 or less. If unsure, pick the lower score.',
    'Step 3. reason: one short sentence that says why you gave that score.',
    'Step 4. quote: copy the best sentence of the answer word for word. Do not change any word. Write "" if there is no answer.',
    'Step 5. english: "fluent" (clear and correct), "good" (small mistakes), or "basic" (hard to follow).',
    `Step 6. knockout: if the answer says they cannot work the hours, refuse the pay, work for another car rental company in Ontario, have classes or another job during the hours${salesRole ? '' : ', have no backup internet for a remote role'}, or have no driving licence for a driving role, write that in a few words. Otherwise write "".`,
    'Step 7. red_flag: anything the hiring team should check (a contradiction, an answer that sounds read or copied), in a few words. Otherwise write "".',
    'Answer only with JSON: {"score": 1-10, "reason": "...", "quote": "...", "english": "fluent|good|basic", "knockout": "", "red_flag": ""}. Never call the interview a test. No long dashes.'
  ].join('\n');
}
export function stepPrompt(role: string, a: ScoreInput['answers'][number]): string {
  return `Role: ${role}\nQuestion: ${a.prompt}\nAnswer: ${a.mode === 'none' || !a.transcript.trim() ? '(no answer)' : a.transcript.slice(0, 2500)}`;
}

const ENGLISH_RANK = { basic: 0, good: 1, fluent: 2 } as const;
const LEVELS = ['basic', 'good', 'fluent'] as const;
/** Step 2: the whole result from the answers' checks, by fixed rules (pure). */
export function combineSteps(x: Pick<ScoreInput, 'answers'>, steps: Array<StepResult | null>, topics: Array<Pick<Topic, 'key' | 'weight'>>, salesRole: boolean): Record<string, unknown> {
  const num = (v: unknown, lo: number, hi: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(Math.max(n, lo), hi) : lo; };
  const rows = x.answers.map((a, i) => ({ a, s: steps[i] ?? null }));
  const answers = rows.map(({ a, s }) => ({ seq: a.seq, score: s ? num(s.score, 1, 10) : 1, reason: cleanLine(s?.reason ?? 'No answer to check', 200) }));
  const topicRows = topics.map((t) => {
    const mine = rows.map((r, i) => ({ ...r, score: answers[i]!.score })).filter((r) => topicsOfKey(r.a.key).includes(t.key));
    if (!mine.length) return { key: t.key, score: 1, evidence: '' };
    const mean = mine.reduce((n, r) => n + r.score, 0) / mine.length;
    const best = [...mine].sort((p, q) => q.score - p.score)[0]!;
    return { key: t.key, score: num(Math.round(mean / 2), 1, 5), evidence: cleanLine(best.s?.quote ?? '', 300) };
  });
  // the English level: the lowest the answers that were spoken show, most often given (a tie goes to the lower level)
  const spoken = rows.filter((r) => r.s && r.a.mode !== 'none' && r.a.transcript.trim());
  const counts = [0, 0, 0];
  for (const r of spoken) counts[ENGLISH_RANK[r.s!.english] ?? 0]!++;
  const level = spoken.length ? LEVELS[counts.indexOf(Math.max(...counts))]! : 'basic';
  const flags = (k: 'knockout' | 'red_flag') => [...new Set(rows.map((r) => cleanLine(r.s?.[k] ?? '', 200)).filter((v) => v && !/^(none|no|n\/a)$/i.test(v)))];
  const knockouts = flags('knockout');
  const mean = answers.length ? answers.reduce((n, a) => n + a.score, 0) / answers.length : 1;
  const weighted = topicRows.filter((t) => (topics.find((x2) => x2.key === t.key)?.weight ?? 0) > 0);
  const strong = weighted.length > 0 && weighted.every((t) => t.score >= 4) && level !== 'basic';
  const recommendation = knockouts.length ? 'decline' : strong ? 'hire' : mean >= 6 ? 'live_call' : salesRole ? 'decline' : 'sales';
  const avg = Math.round(mean * 10) / 10;
  const reason = knockouts.length ? `Ruled out: ${knockouts[0]}.` : strong ? 'Strong, specific answers on every point.'
    : mean >= 6 ? `Answers average ${avg} of 10: promising, with points to check in a short live call.` : `Answers average ${avg} of 10: too general for this role.`;
  return {
    topics: topicRows, answers, english: { level, score: level === 'fluent' ? 5 : level === 'good' ? 4 : 2, notes: `Spoken English judged ${level} across ${spoken.length} answer${spoken.length === 1 ? '' : 's'}.` },
    red_flags: flags('red_flag'), knockouts, recommendation, reason,
    summary: `${answers.length} answers checked one by one; average ${avg} of 10. Spoken English ${level}.${knockouts.length ? ` Knock-out: ${knockouts.join('; ')}.` : ''}`
  };
}

/** About what a transcription costs: Whisper large v3 turbo is 46.63 neurons a minute of audio (Workers AI pricing). */
export function transcribeNeurons(seconds: number, perMinute = 46.63): number {
  return Math.max(1, Math.ceil((Math.max(seconds, 1) / 60) * perMinute));
}

// ---------------------------------------------------------------- the fake model (tests and local work)
/** A deterministic follow-up: vague below 25 words. */
export function fakeFollowup(prompt: string): { vague: boolean; followup: string } {
  const answer = /<answer>\n([\s\S]*?)\n<\/answer>/.exec(prompt)?.[1] ?? '';
  return words(answer) < 25 ? { vague: true, followup: 'Could you give one specific example, with the tools you used and how often?' } : { vague: false, followup: '' };
}
/** Deterministic scores from the answers' lengths, each with a real quote: the first words of the answer to its question. */
/** The fake model's check of one answer (stepPrompt): longer answers score higher; the first words are the quote; a "no" to
 *  the hours or the pay is a knock-out (the end-to-end tests read these). */
export function fakeStep(prompt: string): StepResult {
  const q = /^Question: (.*)$/m.exec(prompt)?.[1] ?? '';
  const t = /^Answer: (.*)$/m.exec(prompt)?.[1] ?? '';
  const n = t === '(no answer)' ? 0 : words(t);
  const out = /\b(hours|pay|schedule)\b/i.test(q) && /\bno\b/i.test(t) ? 'Did not agree to the schedule or the pay' : '';
  return { score: n === 0 ? 1 : n < 10 ? 3 : n < 25 ? 5 : 7, reason: n === 0 ? 'No answer.' : n < 25 ? 'Short and general (fake model).' : 'Detailed enough (fake model).',
    quote: n ? t.split(/\s+/).slice(0, 8).join(' ') : '', english: n >= 25 ? 'good' : 'basic', knockout: out, red_flag: out };
}
