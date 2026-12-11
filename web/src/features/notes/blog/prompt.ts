// REQ-085: the instructions the server's own model gets. Plain, step by step, one job at a time (the model is small and
// free: no time limit, so the instructions carry the quality). The answer is JSON; the lint decides if it is published.
import type { BlogConfig, Persona, Topic } from './types.ts';
import type { LinkPlan } from './plan.ts';
import { AI_WORDS } from './lint.ts';

export const POST_SCHEMA = {
  type: 'object',
  properties: { title: { type: 'string' }, description: { type: 'string' }, body_md: { type: 'string' } },
  required: ['title', 'description', 'body_md']
} as const;

export function systemPrompt(cfg: BlogConfig, persona: Persona): string {
  return [
    `You write one short article for the website of ${cfg.brandName}, a Canadian business. Readers are ordinary people who want to understand how the business works.`,
    `Voice: ${persona.voice}`,
    'Write like a real person at a small company writing quickly and honestly. Follow these steps in your head, then write the final text only:',
    '1. Pick one plain point the article makes. 2. Open with a concrete detail or a direct statement, never a question and never "In today\'s". 3. Use only the facts you are given. If a fact is not given, leave it out. 4. Vary sentence length: some short, some long. Use contractions. 5. Stop when the point is made. No summary, no pitch, no "ready to".',
    'Rules: 400 to 800 words. Markdown. Two to four "##" headings that say something specific (never Introduction, Conclusion, Overview, FAQ). Never use a long dash; use a comma, a colon or a full stop. Never write "not just X but Y". Never say you used, hired or recommend any business: describe how things work in the third person. No prices, counts, dates or figures except the ones in the facts.',
    `Never use these words or phrases: ${AI_WORDS.slice(0, 60).join(', ')}.`,
    ...(cfg.bannedTerms?.length ? [`Never write: ${cfg.bannedTerms.join(', ')}.`] : []),
    'Answer with JSON: {"title": 20 to 60 characters, "description": 90 to 160 characters, "body_md": the article}. The title is not repeated inside body_md.'
  ].join('\n');
}

export function userPrompt(cfg: BlogConfig, t: Topic, plan: LinkPlan, problems: readonly string[] = []): string {
  const lines = [`Topic: ${t.title}`, `What it covers: ${t.brief}`, 'Facts you may state (and no others):', ...t.facts.map((f) => `- ${f}`)];
  if (plan.targets.length) {
    lines.push('', `Link to these businesses once each, inside a sentence where a reader would want it, as a Markdown link. Choose your own wording for the link text, or use one of the suggestions. Link text must describe the place it goes (never "click here"). Do not link anything else.`);
    for (const x of plan.targets) lines.push(`- ${x.name}: ${x.url}  (suggested link text: ${[x.name, ...x.anchors].slice(0, 5).join(' | ')})`);
  } else lines.push('', 'Do not link to any other business in this article.');
  lines.push('', `The article is for ${cfg.brandName}'s own readers: do not link to ${cfg.brandName} either.`);
  if (problems.length) lines.push('', 'Your last try had these problems. Fix every one and keep everything else:', ...problems.map((p) => `- ${p}`));
  return lines.join('\n');
}
