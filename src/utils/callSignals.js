'use strict';
const CALL_TOPIC = 'meetly.call';
const encodeHangup = () => new TextEncoder().encode('hangup');
const isHangup = (payload) => Boolean(payload) && payload.byteLength === 6 && new TextDecoder().decode(payload) === 'hangup';
function formatDuration(total) {
  const s = Math.max(0, Math.floor(total || 0));
  const hours = Math.floor(s / 3600);
  const rest = `${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  return hours ? `${hours}:${rest}` : rest;
}
module.exports = { CALL_TOPIC, encodeHangup, isHangup, formatDuration };
