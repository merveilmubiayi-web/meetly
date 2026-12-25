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

const PUSH_COPY: Record<string, Record<string, string>> = {
  fr: { newMessage: 'Nouveau message', incomingAudio: 'Appel vocal entrant…', incomingVideo: 'Appel vidéo entrant…', comment: 'a commenté votre publication', follow: 'vous suit', followRequest: 'souhaite vous suivre', followAccepted: 'a accepté votre demande', like: 'a aimé votre publication', live: 'est en direct', notification: 'Nouvelle notification' },
  en: { newMessage: 'New message', incomingAudio: 'Incoming voice call…', incomingVideo: 'Incoming video call…', comment: 'commented on your post', follow: 'is following you', followRequest: 'requested to follow you', followAccepted: 'accepted your follow request', like: 'liked your post', live: 'is live', notification: 'New notification' },
  es: { newMessage: 'Nuevo mensaje', incomingAudio: 'Llamada de voz entrante…', incomingVideo: 'Videollamada entrante…', comment: 'comentó tu publicación', follow: 'te sigue', followRequest: 'solicitó seguirte', followAccepted: 'aceptó tu solicitud', like: 'le gustó tu publicación', live: 'está en directo', notification: 'Nueva notificación' },
  pt: { newMessage: 'Nova mensagem', incomingAudio: 'Chamada de voz recebida…', incomingVideo: 'Chamada de vídeo recebida…', comment: 'comentou sua publicação', follow: 'está seguindo você', followRequest: 'solicitou seguir você', followAccepted: 'aceitou sua solicitação', like: 'curtiu sua publicação', live: 'está ao vivo', notification: 'Nova notificação' },
  ar: { newMessage: 'رسالة جديدة', incomingAudio: 'مكالمة صوتية واردة…', incomingVideo: 'مكالمة فيديو واردة…', comment: 'علّق على منشورك', follow: 'يتابعك', followRequest: 'طلب متابعتك', followAccepted: 'وافق على طلب متابعتك', like: 'أعجب بمنشورك', live: 'بدأ البث المباشر', notification: 'إشعار جديد' },
  sw: { newMessage: 'Ujumbe mpya', incomingAudio: 'Simu ya sauti inayoingia…', incomingVideo: 'Simu ya video inayoingia…', comment: 'amekomenti chapisho lako', follow: 'anakufuata', followRequest: 'ameomba kukufuata', followAccepted: 'amekubali ombi lako', like: 'amependa chapisho lako', live: 'yuko mubashara', notification: 'Arifa mpya' },
  ln: { newMessage: 'Nsango ya sika', incomingAudio: 'Libenga ya mongongo ezali koya…', incomingVideo: 'Libenga ya video ezali koya…', comment: 'akomenti na lisolo na yo', follow: 'azali kolanda yo', followRequest: 'asengi kolanda yo', followAccepted: 'andimi bosengi na yo', like: 'asepeli na lisolo na yo', live: 'azali na polele', notification: 'Eyebisi ya sika' },
  de: { newMessage: 'Neue Nachricht', incomingAudio: 'Eingehender Sprachanruf…', incomingVideo: 'Eingehender Videoanruf…', comment: 'hat deinen Beitrag kommentiert', follow: 'folgt dir', followRequest: 'möchte dir folgen', followAccepted: 'hat deine Anfrage angenommen', like: 'gefällt dein Beitrag', live: 'ist live', notification: 'Neue Benachrichtigung' },
  it: { newMessage: 'Nuovo messaggio', incomingAudio: 'Chiamata vocale in arrivo…', incomingVideo: 'Videochiamata in arrivo…', comment: 'ha commentato il tuo post', follow: 'ti segue', followRequest: 'ha chiesto di seguirti', followAccepted: 'ha accettato la tua richiesta', like: 'ha apprezzato il tuo post', live: 'è in diretta', notification: 'Nuova notifica' },
  zh: { newMessage: '新消息', incomingAudio: '有来电语音通话…', incomingVideo: '有来电视频通话…', comment: '评论了你的帖子', follow: '关注了你', followRequest: '请求关注你', followAccepted: '接受了你的关注请求', like: '赞了你的帖子', live: '正在直播', notification: '新通知' },
};

function pushCopy(language?: string | null) {
  const code = (language || 'fr').toLowerCase().split('-')[0];
  return PUSH_COPY[code] || PUSH_COPY.fr;
}

async function languagesFor(userIds: string[]) {
  const uniqueIds = [...new Set(userIds)];
  const result = new Map<string, string>();
  for (let i = 0; i < uniqueIds.length; i += 500) {
    const { data } = await admin.from('profiles').select('id, language').in('id', uniqueIds.slice(i, i + 500));
    for (const profile of data ?? []) result.set(profile.id, profile.language || 'fr');
  }
  return result;
}

function notificationBody(type: string, actor: string, language?: string | null) {
  const copy = pushCopy(language);
  const phrase = type === 'comment' ? copy.comment
    : type === 'follow' ? copy.follow
    : type === 'follow_request' ? copy.followRequest
    : type === 'follow_accepted' ? copy.followAccepted
    : type === 'like' ? copy.like
    : type === 'live' ? copy.live
    : copy.notification;
  return actor + ' ' + phrase;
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
      const recipientTokens = await tokensFor(ids);
      const languageMap = await languagesFor(recipientTokens.map((item) => item.user_id));
      for (const t of recipientTokens) {
        const copy = pushCopy(languageMap.get(t.user_id));
        messages.push({
          to: t.token,
          title: caller,
          body: isVideo ? copy.incomingVideo : copy.incomingAudio,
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
      const recipientTokens = await tokensFor(ids);
      const languageMap = await languagesFor(recipientTokens.map((item) => item.user_id));
      for (const t of recipientTokens) {
        const copy = pushCopy(languageMap.get(t.user_id));
        messages.push({
          to: t.token, title: sender, body: copy.newMessage, sound: 'default', priority: 'high', channelId: 'messages',
          data: { type: 'message', conversationId: record.conversation_id },
        });
      }
    } else if (table === 'notifications') {
      // Les messages ont leur propre webhook (avec le contenu) : on évite le doublon
      if (record.type === 'message' || record.type === 'call') return new Response('ignored');
      const actor = await nameOf(record.actor_id);
      const recipientTokens = await tokensFor([record.recipient_id]);
      const languageMap = await languagesFor(recipientTokens.map((item) => item.user_id));
      for (const t of recipientTokens) {
        const body = notificationBody(record.type, actor, languageMap.get(t.user_id));
        messages.push({
          to: t.token, title: actor, body, sound: 'default', channelId: 'default',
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
