// Usage : BASE_URL=https://backend-de-test TOKEN=... node scripts/load-test.mjs
// Lectures seules. À lancer sur un environnement de test, jamais en production.
const { BASE_URL, TOKEN, USERS = '50', SECONDS = '60' } = process.env;
if (!BASE_URL || !TOKEN) throw new Error('BASE_URL et TOKEN requis');
const paths = ['/wallet', '/ads/feed', '/rewards/me', '/missions/mine', '/calls/history'];
const end = Date.now() + Number(SECONDS) * 1000;
const times = [];
const statuses = {};
async function user() {
  while (Date.now() < end) {
    const path = paths[Math.floor(Math.random() * paths.length)];
    const start = performance.now();
    try {
      const res = await fetch(BASE_URL + path, { headers: { Authorization: `Bearer ${TOKEN}` }, signal: AbortSignal.timeout(15000) });
      await res.arrayBuffer();
      statuses[res.status] = (statuses[res.status] ?? 0) + 1;
    } catch {
      statuses.erreur = (statuses.erreur ?? 0) + 1;
    }
    times.push(performance.now() - start);
    await new Promise((r) => setTimeout(r, 1000));
  }
}
await Promise.all(Array.from({ length: Number(USERS) }, user));
times.sort((a, b) => a - b);
const at = (p) => Math.round(times[Math.floor((times.length - 1) * p)] ?? 0);
console.log({ requetes: times.length, p50ms: at(0.5), p95ms: at(0.95), p99ms: at(0.99), statuses });
