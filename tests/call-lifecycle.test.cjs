'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { CALL_MAX_AGE_MS, getCallExpiryDelay, isFreshIncomingCall } = require('../src/utils/callLifecycle');

const NOW = Date.parse('2026-12-18T12:00:00.000Z');

test('accepts a ringing call inside the 45-second window', () => {
  assert.equal(isFreshIncomingCall({ status: 'ringing', started_at: new Date(NOW - 20_000).toISOString() }, NOW), true);
});

test('rejects calls older than the maximum ringing age', () => {
  assert.equal(isFreshIncomingCall({ status: 'ringing', started_at: new Date(NOW - CALL_MAX_AGE_MS - 1).toISOString() }, NOW), false);
});

test('does not show a call after it has been accepted, rejected, missed or ended', () => {
  for (const status of ['accepted', 'rejected', 'missed', 'ended']) {
    assert.equal(isFreshIncomingCall({ status, started_at: new Date(NOW).toISOString() }, NOW), false);
  }
});

test('rejects malformed timestamps and timestamps too far in the future', () => {
  assert.equal(isFreshIncomingCall({ status: 'ringing', started_at: 'not-a-date' }, NOW), false);
  assert.equal(isFreshIncomingCall({ status: 'ringing', started_at: new Date(NOW + 10_000).toISOString() }, NOW), false);
});

test('uses now when a legacy call row has no started_at value', () => {
  assert.equal(isFreshIncomingCall({ status: 'ringing' }, NOW), true);
});

test('expires an incoming call at its original 45-second deadline, not 45 seconds after display', () => {
  const call = { status: 'ringing', started_at: new Date(NOW - 30_000).toISOString() };
  assert.equal(getCallExpiryDelay(call, NOW), 15_000);
});
