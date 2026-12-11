import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHtml, tasksOf, textOf } from './html.ts';

test('the guide HTML becomes a tree: tags, classes, text and the tasks of a chapter', () => {
  const html = '<section class="gd-task" id="t-1" data-gd-task><h2 class="gd-h2">Pay &amp; sign</h2><ol class="gd-ol"><li><span class="gd-n">1</span><div class="gd-t">Open <b class="gd-ui">Pay</b></div></li></ol>'
    + '<figure class="gd-fig"><div class="gd-imgwrap"><img src="/guides/img/a.jpg" alt="The page"></div><figcaption>It&#39;s here</figcaption></figure></section><p class="gd-p">a < b</p>';
  const t = parseHtml(html);
  assert.equal(t.length, 2);
  const sec = t[0] as Exclude<(typeof t)[number], string>;
  assert.equal(sec.tag, 'section');
  assert.equal(sec.attrs.id, 't-1');
  assert.deepEqual(tasksOf(t), [{ id: 't-1', title: 'Pay & sign' }]);
  assert.match(textOf(sec), /Open Pay/);
  assert.match(textOf(sec), /It's here/);
  assert.equal(textOf(t[1]!), 'a < b');
});
