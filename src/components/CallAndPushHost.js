import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import * as Notifications from 'expo-notifications';
import IncomingCallModal from './IncomingCallModal';
import { getCall, getCallToken, listIncomingCalls, respondToCall } from '../services/callsApi';
import { resolveMediaReference } from '../services/privateMedia';
import { pushSupported, registerForPush } from '../utils/pushNotifications';
import { useI18n } from '../i18n/I18nContext';
import { showDialog } from '../utils/dialog';
const { getCallExpiryDelay, isFreshIncomingCall } = require('../utils/callLifecycle');

function normalizeCall(call) {
  const caller = call?.startedBy || {};
  return {
    ...call,
    call_type: call?.type === 'VIDEO' ? 'video' : 'audio',
    room_name: call?.roomName,
    initiated_by: caller.id || call?.startedById,
    callerName: caller.displayName || caller.username || 'Appel Meetly',
    callerAvatar: caller.avatarUrl || null,
    started_at: call?.createdAt,
  };
}

export default function CallAndPushHost({ navigationRef, userId }) {
  const { tText } = useI18n();
  const [incoming, setIncoming] = useState(null);
  const incomingRef = useRef(null);

  useEffect(() => { incomingRef.current = incoming; }, [incoming]);

  const show = useCallback(async (rawCall) => {
    const call = normalizeCall(rawCall);
    if (!call?.id || !isFreshIncomingCall(call) || call.initiated_by === userId) return;
    if (incomingRef.current?.id === call.id) return;
    incomingRef.current = call;
    const callerAvatar = await resolveMediaReference(call.callerAvatar).catch(() => null);
    const readyCall = { ...call, callerAvatar };
    incomingRef.current = readyCall;
    setIncoming(readyCall);
  }, [userId]);

  const accept = useCallback(async (call) => {
    if (!call?.id) return;
    setIncoming(null);
    try {
      const fresh = normalizeCall(await getCall(call.id));
      if (!isFreshIncomingCall(fresh)) {
        showDialog({ title: tText('Appel terminé'), message: tText('Cet appel n’est plus disponible.') });
        return;
      }
      await respondToCall(call.id, 'ACCEPTED');
      const tokenResponse = await getCallToken(call.id);
      navigationRef.current?.navigate('LiveCallScreen', {
        room: fresh.roomName,
        callId: call.id,
        mode: fresh.call_type,
        token: tokenResponse.token,
        serverUrl: tokenResponse.serverUrl,
        autoJoin: true,
        recipientId: fresh.initiated_by,
        recipientName: fresh.callerName,
        recipientAvatar: fresh.callerAvatar,
      });
    } catch (error) {
      showDialog({ title: tText('Appel indisponible'), message: tText(error?.message || 'Impossible de rejoindre cet appel.') });
    }
  }, [navigationRef, tText]);

  const decline = useCallback(async (call) => {
    if (!call?.id) return;
    setIncoming(null);
    try { await respondToCall(call.id, 'REJECTED'); }
    catch (error) { console.warn('Call decline failed:', error?.message || error); }
  }, []);

  useEffect(() => {
    if (!pushSupported || !userId) return undefined;
    registerForPush();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') registerForPush();
    });
    return () => sub.remove();
  }, [userId]);

  // Backend-managed polling keeps incoming calls working without direct client writes to call tables.
  useEffect(() => {
    if (!userId) return undefined;
    let active = true;
    const poll = async () => {
      if (AppState.currentState !== 'active') return;
      try {
        const calls = await listIncomingCalls();
        if (!active) return;
        for (const call of calls || []) await show(call);
      } catch (error) {
        console.warn('Incoming calls could not be refreshed:', error?.message || error);
      }
    };
    poll();
    const interval = setInterval(poll, 4000);
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') poll(); });
    return () => {
      active = false;
      clearInterval(interval);
      sub.remove();
    };
  }, [userId, show]);

  useEffect(() => {
    if (!incoming) return undefined;
    const timeout = setTimeout(() => setIncoming(null), getCallExpiryDelay(incoming));
    return () => clearTimeout(timeout);
  }, [incoming]);

  useEffect(() => {
    if (!pushSupported || !userId) return undefined;
    const handle = async (response) => {
      const data = response?.notification?.request?.content?.data || {};
      const callId = data.callId || data.call_id || data.callSessionId;
      if (data.type === 'call' && callId) {
        try {
          const call = await getCall(callId);
          const normalized = normalizeCall(call);
          if (normalized.status === 'RINGING') await show(normalized);
        } catch (error) {
          console.warn('Notification call is no longer available:', error?.message || error);
        }
      } else if (data.type === 'message' && data.conversationId) {
        navigationRef.current?.navigate('ChatRoom', { chatId: data.conversationId });
      } else {
        navigationRef.current?.navigate('NotificationScreen');
      }
      Notifications.clearLastNotificationResponseAsync?.().catch(() => {});
    };
    Notifications.getLastNotificationResponseAsync().then((response) => { if (response) handle(response); });
    const sub = Notifications.addNotificationResponseReceivedListener(handle);
    return () => sub.remove();
  }, [userId, navigationRef, show]);

  return <IncomingCallModal call={incoming} onAccept={() => accept(incoming)} onDecline={() => decline(incoming)} />;
}
