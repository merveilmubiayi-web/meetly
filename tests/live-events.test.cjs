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

test('stage signals are accepted without extra fields, call hang-up is exact', () => {
  assert.deepEqual(decodeLiveEvent(encodeLiveEvent({ type: 'join-request', name: 'x' })), { type: 'join-request' });
  assert.equal(decodeLiveEvent(encodeLiveEvent({ type: 'total', likes: 2000 })).likes, 2000);
  const { encodeHangup, isHangup, formatDuration } = require('../src/utils/callSignals');
  assert.equal(isHangup(encodeHangup()), true);
  assert.equal(isHangup(new TextEncoder().encode('hangupX')), false);
  assert.equal(formatDuration(65), '01:05');
  assert.equal(formatDuration(3661), '1:01:01');
});

require('node:test')('questions et réglage des commentaires', () => {
  const assert = require('node:assert/strict');
  const { decodeLiveEvent, encodeLiveEvent } = require('../src/utils/liveEvents');
  const read = (event) => decodeLiveEvent(encodeLiveEvent(event));
  assert.deepEqual(read({ type: 'question', text: '  Salut ?  ', extra: 1 }), { type: 'question', text: 'Salut ?' });
  assert.equal(read({ type: 'question', text: '   ' }), null);
  assert.deepEqual(read({ type: 'chat-setting', enabled: false }), { type: 'chat-setting', enabled: false });
  assert.equal(read({ type: 'chat-setting', enabled: 'non' }), null);
});
