// Test de charge réel avec k6 (https://k6.io). À lancer UNIQUEMENT sur un environnement de
// préproduction : jamais sur la production ni sans accord de l'hébergeur.
// k6 run -e BASE=https://staging.example.com/api/v1 -e TOKEN=... load/k6-api.js
import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  stages: [
    { duration: '2m', target: 100 },
    { duration: '5m', target: 500 },
    { duration: '5m', target: 1000 },
    { duration: '2m', target: 0 },
  ],
  thresholds: { http_req_failed: ['rate<0.01'], http_req_duration: ['p(95)<800'] },
};

export default function () {
  const headers = { Authorization: `Bearer ${__ENV.TOKEN}` };
  check(http.get(`${__ENV.BASE}/health/ready`), { 'API prête': (r) => r.status === 200 });
  if (__ENV.TOKEN) check(http.get(`${__ENV.BASE}/calls/incoming`, { headers }), { 'appels 200/429': (r) => r.status === 200 || r.status === 429 });
  sleep(20 + Math.random() * 20);
}
