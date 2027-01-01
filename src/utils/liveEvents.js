'use strict';
// Messages échangés pendant un live (canal de données LiveKit). Tout ce qui arrive est non fiable.
const MAX_TEXT = 200;
const MAX_HEARTS = 50;
const SIGNALS = ['join-request', 'join-refused', 'stage-leave'];

function encodeLiveEvent(event) {
  return new TextEncoder().encode(JSON.stringify(event));
}

function decodeLiveEvent(payload) {
  try {
    if (!payload || payload.byteLength > 2000) return null;
    const data = JSON.parse(new TextDecoder().decode(payload));
    if (data?.type === 'chat' && typeof data.text === 'string' && data.text.trim()) {
      return { type: 'chat', text: data.text.trim().slice(0, MAX_TEXT) };
    }
    if (data?.type === 'question' && typeof data.text === 'string' && data.text.trim()) {
      return { type: 'question', text: data.text.trim().slice(0, MAX_TEXT) };
    }
    if (data?.type === 'chat-setting' && typeof data.enabled === 'boolean') {
      return { type: 'chat-setting', enabled: data.enabled };
    }
    if (data?.type === 'hearts' && Number.isInteger(data.count) && data.count > 0) {
      return { type: 'hearts', count: Math.min(data.count, MAX_HEARTS) };
    }
    if (data?.type === 'total' && Number.isSafeInteger(data.likes) && data.likes >= 0) {
      return { type: 'total', likes: data.likes };
    }
    if (SIGNALS.includes(data?.type)) return { type: data.type };
    return null;
  } catch {
    return null;
  }
}

// Au plus `max` événements par fenêtre et par expéditeur (anti-inondation).
function createLimiter(max, windowMs) {
  const hits = new Map();
  return (key, now = Date.now()) => {
    const recent = (hits.get(key) || []).filter((time) => now - time < windowMs);
    const allowed = recent.length < max;
    if (allowed) recent.push(now);
    hits.set(key, recent);
    return allowed;
  };
}

module.exports = { MAX_TEXT, MAX_HEARTS, encodeLiveEvent, decodeLiveEvent, createLimiter };
