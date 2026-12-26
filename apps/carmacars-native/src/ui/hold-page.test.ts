import assert from 'node:assert/strict';
import { test } from 'node:test';
import { holdPage } from './hold-page.ts';

test('REQ-1436: the page around a signature box stands still while a finger draws, and moves again after', () => {
  const set: string[] = [];
  const node = (nodeName: string, parentElement?: object) => ({ nodeName, parentElement, setNativeProps: (p: { scrollEnabled?: boolean }) => { set.push(`${nodeName} ${p.scrollEnabled}`); } });
  const page = node('RN:RCTScrollView', node('RN:View'));
  const letGo = holdPage(node('RN:View', node('RN:View', page)));
  assert.deepEqual(set, ['RN:RCTScrollView false']);
  letGo(); letGo();
  assert.deepEqual(set, ['RN:RCTScrollView false', 'RN:RCTScrollView true']);
  assert.doesNotThrow(() => holdPage(null)());
});
