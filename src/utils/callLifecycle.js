'use strict';

const CALL_MAX_AGE_MS = 45_000;
const FUTURE_CLOCK_SKEW_MS = 5_000;

function callStartedAt(call, now = Date.now()) {
  const raw = call?.createdAt || call?.started_at || call?.created_at;
  if (!raw) return now;
  const timestamp = Date.parse(raw);
  return Number.isFinite(timestamp) ? timestamp : Number.NaN;
}

function callExpiresAt(call, now = Date.now()) {
  const raw = call?.expiresAt || call?.expires_at;
  if (!raw) return callStartedAt(call, now) + CALL_MAX_AGE_MS;
  const timestamp = Date.parse(raw);
  return Number.isFinite(timestamp) ? timestamp : Number.NaN;
}

function isFreshIncomingCall(call, now = Date.now()) {
  if (!call || String(call.status || '').toUpperCase() !== 'RINGING') return false;
  const startedAt = callStartedAt(call, now);
  const expiresAt = callExpiresAt(call, now);
  if (!Number.isFinite(startedAt) || !Number.isFinite(expiresAt)) return false;
  if (startedAt > now + FUTURE_CLOCK_SKEW_MS) return false;
  return now < expiresAt && now - startedAt < CALL_MAX_AGE_MS;
}

function getCallExpiryDelay(call, now = Date.now()) {
  const expiresAt = callExpiresAt(call, now);
  if (!Number.isFinite(expiresAt)) return 0;
  return Math.max(0, expiresAt - now);
}

module.exports = { CALL_MAX_AGE_MS, getCallExpiryDelay, isFreshIncomingCall };
