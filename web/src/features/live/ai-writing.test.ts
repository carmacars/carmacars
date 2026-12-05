import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { aiWriting, NO_REPLY_NOTICE } from './ai-writing.ts';

// REQ-668: the widget says the assistant is writing while the server's model works on the visitor's last message.
describe('the assistant is writing', () => {
  const now = Date.parse('2026-12-04T12:00:00Z');
  const at = (s: number) => new Date(now - s * 1000).toISOString();
  it('shows after the visitor wrote last in a chat the assistant has', () => {
    assert.equal(aiWriting('ai', [{ sender: 'ai', at: at(60) }, { sender: 'visitor', at: at(20) }, { sender: 'system', at: at(10) }], now), true);
    assert.equal(aiWriting('ai', [{ sender: 'visitor', at: at(0), pending: true }], now), true);
  });
  it('hides once a reply came, when a person has the chat, or after 15 minutes', () => {
    assert.equal(aiWriting('ai', [{ sender: 'visitor', at: at(30) }, { sender: 'ai', at: at(5) }], now), false);
    assert.equal(aiWriting('waiting', [{ sender: 'visitor', at: at(5) }], now), false);
    assert.equal(aiWriting('ai', [{ sender: 'visitor', at: at(16 * 60) }], now), false);
    assert.equal(aiWriting('ai', [], now), false);
  });
});

describe('the no-reply notice', () => {
  it('matches the text migration 5586 writes', () => {
    assert.ok('Nobody has answered yet. Leave your phone number or email below and we will answer you by text or email, even if you close this chat.'.startsWith(NO_REPLY_NOTICE));
  });
});
