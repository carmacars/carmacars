// REQ-1562: an outreach letter goes only to an address a business published, on a page that does not refuse such email.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readContactPage } from './check.ts';

const want = { email: 'news@sample-weekly.test', organization: 'The Sample Weekly Inc.' };
test('the address counts only where a visitor sees it', () => {
  assert.deepEqual(readContactPage('<title>Sample Weekly</title><p>Tips: <a href="mailto:News@sample-weekly.test?subject=Hi">write to us</a></p>', want), { shown: true, named: true, refuses: null });
  assert.equal(readContactPage('<p>news&#64;sample-weekly.test</p>', want).shown, true);
  assert.equal(readContactPage('<p>news@<b>sample-weekly.test</b></p>', want).shown, true);
  assert.equal(readContactPage('<!-- news@sample-weekly.test --><script>var a="news@sample-weekly.test"</script><p>Call us</p>', want).shown, false);
  assert.equal(readContactPage('<p>oldnews@sample-weekly.test and news@sample-weekly.test.example</p>', want).shown, false);
  // Cloudflare's protected address: key 0x01
  const hex = '01' + [...want.email].map((c) => (c.charCodeAt(0) ^ 1).toString(16).padStart(2, '0')).join('');
  assert.equal(readContactPage(`<a href="/cdn-cgi/l/email-protection" data-cfemail="${hex}">[email protected]</a>`, want).shown, true);
});
test('a page made to be slow is read in one pass', () => {
  for (const part of ['<', '<!--', '<script ', 'href="mailto:', '<title', 'do not ', 'no ', 'a@']) {
    const t = performance.now();
    readContactPage(part.repeat(200_000), want);
    assert.ok(performance.now() - t < 2000, part);
  }
});
test('a page that refuses such email stops the letter', () => {
  for (const t of ['No solicitation please.', 'Please do not send unsolicited marketing emails.', 'We do not accept guest posts.', 'Unsolicited emails will be deleted.', 'We don’t accept unsolicited pitches', 'We do not accept\nunsolicited emails', 'The editor doesn\'t accept press releases.', 'No marketing emails please', 'No solicitors', 'This address is not for sales or marketing messages', 'We do not accept spam'])
    assert.ok(readContactPage(`<p>news@sample-weekly.test</p><p>${t}</p>`, want).refuses, t);
  for (const t of ['Send us your press release.', 'We accept guest posts.', 'Do not contact us about delivery before noon.'])
    assert.equal(readContactPage(`<p>${t}</p>`, want).refuses, null, t);
});
test('only the title of the site names the business', () => {
  assert.equal(readContactPage('<title>Members of our club</title><p>Sample Weekly: news@sample-weekly.test</p>', want).named, false);
});
