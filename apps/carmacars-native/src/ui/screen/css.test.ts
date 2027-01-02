import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// CI runs these tests without the app's packages: React is stood in for, and the app's imports carry no file ending
registerHooks({ resolve: (spec, ctx, next) => spec === 'react' ? { url: 'data:text/javascript,export const createContext=(v)=>v;export const useContext=(v)=>v', shortCircuit: true }
  : next(ctx.parentURL?.includes('/src/') && spec.startsWith('.') && !/\.(ts|tsx|mjs|js|json)$/.test(spec) ? `${spec}.ts` : spec, ctx) });
const { matchCss } = await import('./css.ts');

// REQ-1323: the site hides a part and shows it again on a phone (the scorecard's weeks): the app shows it too
test('a later rule that shows a part undoes display: none', () => {
  assert.equal(matchCss('div', ['wkg-phone']).hide, false);
  assert.equal(matchCss('div', ['wkg-wide']).hide, true);
});

// REQ-1323: a row's button the sheet puts under its words stays under them (it was one word a line in the mark's column)
test('a cell the sheet puts in the second column keeps its column', () => {
  assert.equal(matchCss('span', ['ob-step__act']).h.start, 2);
});
