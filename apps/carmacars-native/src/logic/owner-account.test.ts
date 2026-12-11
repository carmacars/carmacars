import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guideBlocks, guideSearch } from './owner-account.ts';
import { render } from '../../../../web/src/features/guides/markdown.ts';

// The owner guide is drawn from the HTML the site publishes: every construct of the guide's Markdown must come through.
const MD = `## Add a car
Open **Cars** at \`carmacars.ca/owner\` and *check* [the rules](/terms).
1. Tap **Add**
2. Fill in the VIN
![Add screen](/guides/img/a.jpg "phone; size: 390 645; pins: 1 45.2 30.1; boxes: 10 20 30 5")
- one & two
> Watch out: keep the <keys>.
| Fee | Amount |
| --- | --- |
| Tracker | $25 |
:::flow
Apply | we check
:::
## Get paid
Payouts arrive monthly.`;

test('guide: the published HTML becomes native blocks with every construct', () => {
  const b = guideBlocks(render(MD, { idPrefix: 'cars' }).html);
  assert.equal(b.length, 2);
  const t = b[0]!;
  assert.ok(t.t === 'task');
  assert.equal(t.id, 'cars-add-a-car');
  assert.deepEqual(t.blocks.map((x) => x.t), ['p', 'ol', 'fig', 'ul', 'box', 'table', 'flow']);
  const p = t.blocks[0]!; assert.ok(p.t === 'p');
  assert.deepEqual(p.inl.filter((r) => r.b || r.mono || r.em || r.href).map((r) => [r.text, !!r.b, !!r.mono, !!r.em, r.href ?? null]),
    [['Cars', true, false, false, null], ['carmacars.ca/owner', false, true, false, null], ['check', false, false, true, null], ['the rules', false, false, false, '/terms']]);
  const ol = t.blocks[1]!; assert.ok(ol.t === 'ol'); assert.deepEqual(ol.items.map((i) => i.n), ['1', '2']);
  const f = t.blocks[2]!; assert.ok(f.t === 'fig');
  assert.deepEqual([f.fig.src, f.fig.phone, f.fig.width, f.fig.height, f.fig.pins, f.fig.boxes], ['/guides/img/a.jpg', true, 390, 645, [{ n: '1', x: 45.2, y: 30.1 }], [{ x: 10, y: 20, w: 30, h: 5 }]]);
  const ul = t.blocks[3]!; assert.ok(ul.t === 'ul'); assert.equal(ul.items[0]![0]!.text, 'one & two');
  const box = t.blocks[4]!; assert.ok(box.t === 'box'); assert.deepEqual([box.label, box.warn, box.inl.map((r) => r.text).join('')], ['Watch out', true, 'keep the <keys>.']);
  const tb = t.blocks[5]!; assert.ok(tb.t === 'table'); assert.equal(tb.head.length, 2); assert.equal(tb.rows[0]![1]![0]!.text, '$25');
  const fl = t.blocks[6]!; assert.ok(fl.t === 'flow'); assert.equal(fl.items[0]!.a[0]!.text, 'Apply');
});

test('guide: search hides what does not match and counts the parts that do, as the site', () => {
  const sec = { id: 's1', title: 'Your cars', text: '', blocks: guideBlocks(render(MD, { idPrefix: 'cars' }).html) };
  const r = guideSearch([sec], 'payouts');
  assert.equal(r.hits, 1);
  assert.ok(r.hidden.has('s1:cars-add-a-car'));
  assert.equal(guideSearch([sec], 'cars').hits, 2);
  assert.equal(guideSearch([sec], 'zebra').hidden.has('s1'), true);
  assert.equal(guideSearch([sec], 'a').hits, 0);
});
