import { supabase } from '../lib/supabase';

// Signalements et demandes : enregistrés dans support_messages, à traiter par l'équipe.
export async function sendReport(message) {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data?.user) throw error || new Error('Connexion requise.');
  const { error: insertError } = await supabase.from('support_messages')
    .insert({ user_id: data.user.id, message: String(message).slice(0, 5000) });
  if (insertError) throw insertError;
}
