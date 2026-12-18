import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import * as Notifications from 'expo-notifications';
import IncomingCallModal from './IncomingCallModal';
import { requestLiveKitToken } from '../config/api';
import { supabase } from '../lib/supabase';
import { emitIncomingCall, subscribeIncomingCall } from '../utils/incomingCall';
import { pushSupported, registerForPush } from '../utils/pushNotifications';
import { useI18n } from '../i18n/I18nContext';
import { showDialog } from '../utils/dialog';
const { getCallExpiryDelay, isFreshIncomingCall } = require('../utils/callLifecycle');


async function loadCall(id) {
  const { data } = await supabase.from('call_sessions').select('id, room_name, conversation_id, initiated_by, call_type, status, started_at').eq('id', id).maybeSingle();
  return data;
}

async function withCaller(call) {
  const { data } = await supabase.from('profiles').select('name, username, avatar_url').eq('id', call.initiated_by).maybeSingle();
  return { ...call, callerName: data?.name || data?.username || 'Appel Meetly', callerAvatar: data?.avatar_url || null };
}


// Monté une fois dans AppNavigator quand l'utilisateur est connecté :
//  1) enregistre le téléphone pour les notifications push,
//  2) écoute les appels entrants partout dans l'app (un seul canal Realtime, pas un par conversation),
//  3) réagit au tap sur une notification (appli fermée, en arrière-plan ou ouverte).
export default function CallAndPushHost({ navigationRef, userId }) {
  const { tText } = useI18n();
  const [incoming, setIncoming] = useState(null);
  const incomingRef = useRef(null);

  useEffect(() => {
    incomingRef.current = incoming;
  }, [incoming]);

  const show = useCallback((call) => {
    if (!call?.id || !isFreshIncomingCall(call) || call.initiated_by === userId) return;
    if (incomingRef.current?.id === call.id) return;
    setIncoming(call);
  }, [userId]);

  const accept = useCallback(async (call) => {
    if (!call?.id) return;
    setIncoming(null);
    try {
      const fresh = await loadCall(call.id);
      if (!isFreshIncomingCall(fresh)) {
        if (fresh?.status === 'ringing') {
          await supabase.from('call_sessions')
            .update({ status: 'missed', ended_at: new Date().toISOString() })
            .eq('id', call.id)
            .eq('status', 'ringing');
        }
        showDialog({ title: tText('Appel terminé'), message: tText('Cet appel n’est plus disponible.') });
        return;
      }
      // Acceptation atomique : deux appareils ne peuvent pas répondre au même appel.
      const { data: accepted, error } = await supabase.from('call_sessions')
        .update({ status: 'accepted' })
        .eq('id', call.id)
        .eq('status', 'ringing')
        .select('id')
        .maybeSingle();
      if (error) throw error;
      if (!accepted?.id) {
        showDialog({ title: tText('Appel terminé'), message: tText('Cet appel a déjà été pris ou terminé.') });
        return;
      }
      const tokenResp = await requestLiveKitToken(call.room_name);
      navigationRef.current?.navigate('LiveCallScreen', {
        room: call.room_name, conversationId: call.conversation_id, mode: call.call_type,
        token: tokenResp.token, callSessionId: call.id, autoJoin: true,
        recipientId: call.initiated_by, recipientName: call.callerName, recipientAvatar: call.callerAvatar,
      });
    } catch (error) {
      await supabase.from('call_sessions').update({
        status: 'ended',
        ended_at: new Date().toISOString(),
      }).eq('id', call.id);
      showDialog({ title: tText('Appel indisponible'), message: tText(error?.message || 'Impossible de rejoindre cet appel.') });
    }
  }, [navigationRef, tText]);

  const decline = useCallback(async (call) => {
    if (!call?.id) return;
    setIncoming(null);
    await supabase.from('call_sessions')
      .update({ status: 'rejected', ended_at: new Date().toISOString() })
      .eq('id', call.id)
      .eq('status', 'ringing');
  }, []);

  // 1) Enregistrement push (+ renouvellement quand l'app revient au premier plan)
  useEffect(() => {
    if (!pushSupported || !userId) return undefined;
    registerForPush();
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') registerForPush(); });
    return () => sub.remove();
  }, [userId]);

  // 2) Appels entrants pendant que l'app est ouverte. La RLS ne livre que les appels de MES conversations.
  useEffect(() => {
    if (!userId) return undefined;
    const channel = supabase
      .channel(`incoming-calls-${userId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'call_sessions' }, async ({ new: call }) => {
        if (!call?.id || call.call_type === 'live' || call.initiated_by === userId) return;
        if (isFreshIncomingCall(call)) show(await withCaller(call));
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'call_sessions' }, ({ new: call }) => {
        // L'appelant a raccroché avant qu'on réponde : on ferme l'écran
        if (call?.id && incomingRef.current?.id === call.id && call.status !== 'ringing') setIncoming(null);
      })
      .subscribe();
    const bus = subscribeIncomingCall(async (call) => show(call.callerName ? call : await withCaller(call)));
    return () => { bus(); supabase.removeChannel(channel); };
  }, [userId, show]);

  // L'appel expire tout seul si personne ne répond
  useEffect(() => {
    if (!incoming) return undefined;
    const id = setTimeout(async () => {
      // Expire uniquement si l'appel est toujours en sonnerie : ne jamais
      // écraser un accept/reject arrivé juste avant le délai.
      const { error } = await supabase
        .from('call_sessions')
        .update({ status: 'missed', ended_at: new Date().toISOString() })
        .eq('id', incoming.id)
        .eq('status', 'ringing');
      if (error) console.warn('Incoming call expiry failed:', error.message);
      setIncoming(null);
    }, getCallExpiryDelay(incoming));
    return () => clearTimeout(id);
  }, [incoming]);

  // 3) Tap sur une notification (y compris démarrage à froid)
  useEffect(() => {
    if (!pushSupported || !userId) return undefined;

    const whenNavReady = (fn, tries = 0) => {
      if (navigationRef.current?.isReady()) fn();
      else if (tries < 40) setTimeout(() => whenNavReady(fn, tries + 1), 250);
    };

    const handle = async (response) => {
      const data = response?.notification?.request?.content?.data || {};
      const action = response?.actionIdentifier;
      if (data.type === 'call' && data.callSessionId) {
        const call = await loadCall(data.callSessionId);
        if (!call || call.status !== 'ringing') return;
        const full = await withCaller(call);
        if (action === 'decline') { decline(full); return; }
        if (action === 'accept') { accept(full); return; }
        emitIncomingCall(full);
      } else if (data.type === 'message' && data.conversationId) {
        whenNavReady(() => navigationRef.current?.navigate('ChatRoom', { chatId: data.conversationId }));
      } else {
        whenNavReady(() => navigationRef.current?.navigate('NotificationScreen'));
      }
      Notifications.clearLastNotificationResponseAsync?.().catch(() => {});
    };

    Notifications.getLastNotificationResponseAsync().then((response) => { if (response) handle(response); });
    const sub = Notifications.addNotificationResponseReceivedListener(handle);

    // Notification d'appel reçue app ouverte : l'écran plein format s'affiche déjà via Realtime
    return () => sub.remove();
  }, [userId, navigationRef, accept, decline]);

  return <IncomingCallModal call={incoming} onAccept={() => accept(incoming)} onDecline={() => decline(incoming)} />;
}
