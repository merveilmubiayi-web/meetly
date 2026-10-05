// Bus minimal : le listener Realtime et le tap sur une notification push
// déclenchent tous les deux le même écran d'appel entrant.
const listeners = new Set();
export const subscribeIncomingCall = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const emitIncomingCall = (call) => listeners.forEach((fn) => fn(call));
