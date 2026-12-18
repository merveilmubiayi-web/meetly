'use strict';

const CALL_MAX_AGE_MS = 45_000;
const FUTURE_CLOCK_SKEW_MS = 5_000;

function callStartedAt(call, now = Date.now()) {
  if (!call?.started_at) return now;
  const timestamp = Date.parse(call.started_at);
  return Number.isFinite(timestamp) ? timestamp : Number.NaN;
}

function isFreshIncomingCall(call, now = Date.now()) {
  if (!call || call.status !== 'ringing') return false;
  const startedAt = callStartedAt(call, now);
  if (!Number.isFinite(startedAt) || startedAt > now + FUTURE_CLOCK_SKEW_MS) return false;
  return now - startedAt < CALL_MAX_AGE_MS;
}

function getCallExpiryDelay(call, now = Date.now()) {
  const startedAt = callStartedAt(call, now);
  if (!Number.isFinite(startedAt)) return 0;
  return Math.max(0, startedAt + CALL_MAX_AGE_MS - now);
}

module.exports = { CALL_MAX_AGE_MS, getCallExpiryDelay, isFreshIncomingCall };
