import { supabase } from '../lib/supabase';

async function requestLiveKitToken(room) {
  const { data, error } = await supabase.functions.invoke('livekit-token', {
    body: { room },
  });

  if (error) {
    console.error('LiveKit token service failed:', error.message);
    throw new Error('Le service de connexion LiveKit est indisponible. Réessayez plus tard.');
  }

  if (!data?.token || typeof data.token !== 'string') {
    throw new Error('Le serveur n’a pas fourni de jeton LiveKit valide.');
  }

  return data;
}

export { requestLiveKitToken };
