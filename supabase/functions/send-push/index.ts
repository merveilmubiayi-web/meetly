// Envoie les notifications push via Expo (qui relaie vers FCM pour Android et APNs pour iOS).
//
// Déploiement :
//   supabase secrets set PUSH_WEBHOOK_SECRET=<une longue chaîne aléatoire>
//   supabase functions deploy send-push --no-verify-jwt
//
// Puis Supabase > Database > Webhooks : créer 3 webhooks "HTTP Request" (POST) vers
//   https://<PROJET>.supabase.co/functions/v1/send-push
// avec l'en-tête  x-webhook-secret: <la même chaîne>  sur les tables et événements :
//   • notifications  – INSERT   (likes, abonnés, lives, système)
//   • messages       – INSERT   (nouveaux messages)
//   • call_sessions  – INSERT   (appels entrants)
import { createClient } from 'npm:@supabase/supabase-js@2';

const EXPO_URL = 'https://exp.host/--/api/v2/push/send';
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

type Msg = Record<string, unknown>;

async function nameOf(userId?: string | null) {
  if (!userId) return 'Meetly';
  const { data } = await admin.from('profiles').select('name, username').eq('id', userId).maybeSingle();
  return data?.name || data?.username || 'Quelqu’un';
}

async function tokensFor(userIds: string[]) {
  if (!userIds.length) return [] as { token: string; user_id: string }[];
  const out: { token: string; user_id: string }[] = [];
  for (let i = 0; i < userIds.length; i += 500) {
    const { data } = await admin.from('push_tokens').select('token, user_id').in('user_id', userIds.slice(i, i + 500));
    out.push(...(data ?? []));
  }
  return out;
}

async function deliver(messages: Msg[]) {
  for (let i = 0; i < messages.length; i += 100) {
    const chunk = messages.slice(i, i + 100);
    const res = await fetch(EXPO_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(chunk),
    });
    const json = await res.json().catch(() => null);
    // Les jetons morts (appli désinstallée) sont supprimés pour ne pas les réessayer éternellement
    const dead: string[] = [];
    (json?.data ?? []).forEach((ticket: any, index: number) => {
      if (ticket?.status === 'error' && ticket?.details?.error === 'DeviceNotRegistered') dead.push(chunk[index].to as string);
    });
    if (dead.length) await admin.from('push_tokens').delete().in('token', dead);
  }
}

Deno.serve(async (req) => {
  if (req.headers.get('x-webhook-secret') !== Deno.env.get('PUSH_WEBHOOK_SECRET')) {
    return new Response('forbidden', { status: 403 });
  }
  try {
    const { type, table, record } = await req.json();
    if (type !== 'INSERT' || !record) return new Response('ignored');
    const messages: Msg[] = [];

    if (table === 'call_sessions') {
      // Les lives passent par la table notifications (abonnés) ; seuls les appels 1:1 / groupe sonnent ici
      if (record.status !== 'ringing' || record.call_type === 'live' || !record.conversation_id) return new Response('ignored');
      const { data: members } = await admin.from('conversation_members').select('user_id').eq('conversation_id', record.conversation_id);
      const ids = (members ?? []).map((m: any) => m.user_id).filter((id: string) => id !== record.initiated_by);
      const caller = await nameOf(record.initiated_by);
      const isVideo = record.call_type === 'video';
      for (const t of await tokensFor(ids)) {
        messages.push({
          to: t.token,
          title: caller,
          body: isVideo ? 'Appel vidéo entrant…' : 'Appel vocal entrant…',
          sound: 'default',
          priority: 'high',
          channelId: 'calls',
          categoryId: 'incoming_call',
          ttl: 30, // un appel qui a plus de 30 s n'a plus de raison de sonner
          interruptionLevel: 'timeSensitive',
          data: { type: 'call', callSessionId: record.id, room: record.room_name, conversationId: record.conversation_id, mode: record.call_type, callerName: caller },
        });
      }
    } else if (table === 'messages') {
      if (record.deleted_at) return new Response('ignored');
      const { data: members } = await admin.from('conversation_members').select('user_id').eq('conversation_id', record.conversation_id);
      const ids = (members ?? []).map((m: any) => m.user_id).filter((id: string) => id !== record.sender_id);
      const sender = await nameOf(record.sender_id);
      const body = record.media_type === 'image' ? '📷 Photo'
        : record.media_type === 'video' ? '🎬 Vidéo'
        : record.media_type === 'audio' ? '🎤 Message vocal'
        : String(record.body ?? '').slice(0, 140);
      for (const t of await tokensFor(ids)) {
        messages.push({
          to: t.token, title: sender, body, sound: 'default', priority: 'high', channelId: 'messages',
          data: { type: 'message', conversationId: record.conversation_id },
        });
      }
    } else if (table === 'notifications') {
      // Les messages ont leur propre webhook (avec le contenu) : on évite le doublon
      if (record.type === 'message' || record.type === 'call') return new Response('ignored');
      const actor = await nameOf(record.actor_id);
      const title = record.type === 'live' ? `${actor} est en direct` : actor;
      for (const t of await tokensFor([record.recipient_id])) {
        messages.push({
          to: t.token, title, body: record.message, sound: 'default', channelId: 'default',
          data: { type: record.type, postId: record.post_id ?? null, actorId: record.actor_id ?? null, notificationId: record.id },
        });
      }
    }

    if (messages.length) await deliver(messages);
    return new Response(JSON.stringify({ sent: messages.length }), { headers: { 'Content-Type': 'application/json' } });
  } catch (error) {
    console.error('send-push error', error);
    return new Response('error', { status: 500 });
  }
});
