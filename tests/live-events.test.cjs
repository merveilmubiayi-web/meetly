'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { MAX_TEXT, MAX_HEARTS, encodeLiveEvent, decodeLiveEvent, createLimiter } = require('../src/utils/liveEvents');

test('valid chat and hearts are decoded and bounded', () => {
  assert.equal(decodeLiveEvent(encodeLiveEvent({ type: 'chat', text: 'a'.repeat(500) })).text.length, MAX_TEXT);
  assert.equal(decodeLiveEvent(encodeLiveEvent({ type: 'hearts', count: 9999 })).count, MAX_HEARTS);
});
test('hostile payloads are ignored', () => {
  for (const bad of [new TextEncoder().encode('{oops'), encodeLiveEvent({ type: 'chat', text: 5 }),
    encodeLiveEvent({ type: 'hearts', count: -1 }), new Uint8Array(5000), null]) {
    assert.equal(decodeLiveEvent(bad), null);
  }
});
test('flood of 1000 messages from one sender: only 3 pass per window', () => {
  const allow = createLimiter(3, 3000);
  assert.equal(Array.from({ length: 1000 }, (_, i) => allow('x', i)).filter(Boolean).length, 3);
  assert.equal(allow('x', 4000), true);
  assert.equal(allow('y', 10), true);
});
