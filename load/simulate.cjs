// Simulation hors ligne (modèle, PAS un test de charge réel). Usage : node load/simulate.cjs [utilisateurs]
const users = Number(process.argv[2] || 100000);
const H = { apiPerUser: 1 / 30, lastSeen: 1 / 300, liveShare: 0.2 }; // hypothèses à ajuster

// 1) Limite de débit : l'appelant interroge son appel toutes les 1,8 s pendant 45 s.
function refused(limit) {
  let n = 0;
  for (let i = 0, t = 0; t < 45000; i++, t = i * 1800) if (i >= limit) n++;
  return n;
}
console.log(`Sonnerie de 45 s : ancienne limite 5/min -> ${refused(5)} requêtes refusées ; nouvelle 600/min -> ${refused(600)}`);

// 2) Capacité nécessaire comparée aux plafonds publiés (consultés le 22/12/2026).
const rows = [
  ['Connexions Supabase Realtime', users, 10000, 'Pro sans plafond de dépense / Team'],
  ['Participants LiveKit en live', Math.round(users * H.liveShare), 5000, 'offre Scale'],
];
for (const [name, need, cap, plan] of rows) {
  console.log(`${name}: besoin ${need} ; plafond ${cap} (${plan}) -> ${need <= cap ? 'OK' : 'x' + Math.ceil(need / cap) + ' au-dessus, contrat Entreprise'}`);
}
console.log(`API: ~${Math.round(users * H.apiPerUser)} requêtes/s, autant de vérifications de session en base`);
console.log(`Écritures « vu à »: ~${Math.round(users * H.lastSeen)}/s`);
