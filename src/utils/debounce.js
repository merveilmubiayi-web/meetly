// Petit utilitaire sans dépendance pour amortir les rafales d'évènements
// (ex. plusieurs postgres_changes Realtime qui arrivent en quelques secondes) :
// au lieu de relancer un rechargement à chaque évènement, on attend `delayMs`
// après le DERNIER évènement avant de rechargement — une rafale de N évènements
// ne déclenche donc plus qu'UN seul rechargement au lieu de N.
export function debounce(fn, delayMs = 4000) {
  let timer = null;

  const debounced = (...args) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn(...args);
    }, delayMs);
  };

  debounced.cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };

  return debounced;
}
