import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addNonce, nonceRewriter } from './nonce-stream.ts';
import { cssOnce } from '../edge/css-once.ts';

const PAGE = '<!DOCTYPE html><html><head><script id="a">1</script><script>2</script><scripts>no</scripts></head>'
  + '<body><p>&lt;script&gt; as text</p><script src="/x.js"></script><script\n>3</script><template><script async>4</script></template></body></html>';

test('the whole page: every <script> gets the nonce, nothing else changes', () => {
  const out = addNonce(PAGE, 'N');
  assert.equal((out.match(/<script nonce="N"/g) ?? []).length, 5);
  assert.ok(out.includes('<scripts>no</scripts>'));
  assert.equal(out.replace(/ nonce="N"/g, ''), PAGE);
});

test('in pieces: the same answer as the whole page at every split, even inside "<script"', () => {
  const whole = addNonce(PAGE, 'N');
  for (let a = 0; a < PAGE.length; a++) {
    const r = nonceRewriter('N');
    assert.equal(r.push(PAGE.slice(0, a)) + r.push(PAGE.slice(a)) + r.end(), whole, `split at ${a}`);
  }
  // one character at a time
  const r = nonceRewriter('N');
  let out = '';
  for (const ch of PAGE) out += r.push(ch);
  assert.equal(out + r.end(), whole);
});

test('only a "<" near the end is held back; the rest is sent at once', () => {
  const r = nonceRewriter('N');
  assert.equal(r.push('<p>hello there, all of you'), '<p>hello there, all of you');
  assert.equal(r.push(' and <scr'), ' and ');
  assert.equal(r.push('ipt>x'), '<script nonce="N">x');
  assert.equal(r.end(), '');
});

// REQ-1319: the styles are in the page once (css-once.ts). `row` is a text row of the React payload as Next.js writes it.
const CSS = `.a>.b{content:"\u00e9\\201c"}\n.c{d:url("x")}&${'.x{color:red}'.repeat(120)}`;
const inScript = (s: string) => JSON.stringify(s).slice(1, -1).replace(/[&><]/g, (c) => `\\u00${c.charCodeAt(0).toString(16)}`);
const pushed = (s: string) => `<script>self.__next_f.push([1,"${inScript(s)}"])</script>`;
const row = (id: string, t: string) => `${id}:T${Buffer.byteLength(t).toString(16)},${t}`;
const styled = (css: string) => `<style data-precedence="next" data-href="/a.css">${css}</style>`;
const once = (page: string, step = page.length) => { const r = cssOnce(); let o = ''; for (let i = 0; i < page.length; i += step) o += r.push(page.slice(i, i + step)); return o + r.end(); };
const flight = (page: string) => [...page.matchAll(/__next_f\.push\((\[1,.*?\])\)<\/script>/gs)].map((m) => JSON.parse(m[1]!)[1]).join('');

test('a stylesheet already in the page leaves the payload; every other row is unchanged', () => {
  const other = 'review '.repeat(200);
  const doc = `<html><head>${styled(CSS)}<style>p{}</style></head><body>${pushed(`1:"x"\n${row('a', CSS)}${row('b', other)}${row('c', CSS)}2:"$a"\n`)}</body></html>`;
  const out = once(doc);
  assert.equal(flight(out), `1:"x"\na:T1, ${row('b', other)}c:T1, 2:"$a"\n`);
  assert.equal(out.split('.x{color:red}').length, 121);
  // the size of a row in one script and its text in the next, as a streamed page has them, with HTML between
  const split = `${styled(CSS)}${pushed(`1:"x"\na:T${Buffer.byteLength(CSS).toString(16)},`)}<p>between</p>${pushed(CSS)}${pushed('2:"$a"\n')}<p>end</p>`;
  assert.equal(flight(once(split)), '1:"x"\na:T1, 2:"$a"\n');
  assert.ok(once(split).includes('<p>between</p>'));
  for (const page of [doc, split]) for (const step of [1, 7, 64, 1000]) assert.equal(once(page, step), once(page), `pieces of ${step}`);
});

test('a stylesheet the page has not shown first stays in the payload, and so does an unfinished page', () => {
  for (const page of [
    pushed(row('a', CSS)), // an error page: the browser draws it from the payload alone
    pushed(row('a', CSS)) + styled(CSS), // a late section
    styled('.other{}'.repeat(300)) + pushed(row('a', CSS)),
    styled(CSS) + pushed(row('a', `${CSS}.more{}`)),
    `${styled(CSS)}${pushed(`a:T${Buffer.byteLength(CSS).toString(16)},`)}${pushed(CSS.slice(0, 1200))}${pushed(CSS.slice(1200))}`,
    `${styled(CSS)}${pushed(`a:T${Buffer.byteLength(CSS).toString(16)},`)}<p>cut`,
    `${styled(CSS)}<script>self.__next_f.push([1,"a:T`
  ]) for (const step of [1, 50, page.length]) assert.equal(once(page, step), page);
  const off = cssOnce(false);
  assert.equal(off.push(PAGE) + off.end(), PAGE);
});
