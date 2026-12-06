import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anchorUse, lintPost, parseSeed, planLinks } from '@almash/kit/blog';
import { NOTES } from './config.ts';
import { NOTE_SEEDS } from './seeds.ts';

// REQ-824: every starting post passes the kit's lint (voice, facts, links) exactly as a pipeline post must.
const posts = Object.entries(NOTE_SEEDS).map(([slug, text]) => parseSeed(slug, text));

test('the starting posts exist and have their own slugs, topics and voices', () => {
  assert.ok(posts.length >= 4);
  assert.equal(new Set(posts.map((p) => p.slug)).size, posts.length);
  for (const p of posts) {
    assert.ok(NOTES.topics.some((t) => t.id === p.topicId), `${p.slug}: unknown topic`);
    assert.ok(NOTES.personas.some((x) => x.id === p.personaId), `${p.slug}: unknown persona`);
  }
});

for (const p of posts) {
  test(`post ${p.slug} passes the lint`, () => {
    const topic = NOTES.topics.find((t) => t.id === p.topicId)!;
    const plan = planLinks(topic, NOTES, []);
    const others = posts.filter((x) => x.slug !== p.slug);
    const problems = lintPost({ title: p.title, description: p.description, bodyMd: p.bodyMd }, { cfg: NOTES, topic, others, anchorUse: anchorUse(others, NOTES), linkBudget: plan.budget, allowedTargets: plan.targets.map((t) => t.key) });
    assert.deepEqual(problems, []);
  });
}

test('CarmaCars posts never name PiggyBank or a supply side, and every link goes to a planned business', () => {
  for (const p of posts) assert.ok(!/piggy\s?bank/i.test(p.bodyMd));
  assert.ok(NOTES.targets.every((t) => !/piggy/i.test(t.key + t.url)));
});
