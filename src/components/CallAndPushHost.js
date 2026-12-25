import { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { AppState, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import IncomingCallModal from './IncomingCallModal';
import { getCall, getCallToken, listIncomingCalls, respondToCall } from '../services/callsApi';
import { getBackendAccessToken, getBackendSocketUrl } from '../services/backendApi';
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
    if (incomingRef.current?.id !== call.id) return;
    const readyCall = { ...call, callerAvatar };
    incomingRef.current = readyCall;
    setIncoming(readyCall);
  }, [userId]);

  const accept = useCallback(async (call) => {
    if (!call?.id) return;
    setIncoming(null);
    incomingRef.current = null;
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
    incomingRef.current = null;
    try { await respondToCall(call.id, 'REJECTED'); }
    catch (error) { console.warn('Call decline failed:', error?.message || error); }
  }, []);

  useEffect(() => {
    if (!pushSupported || !userId) return undefined;
    const labels = {
      notifications: tText('Notifications'),
      messages: tText('Messages'),
      calls: tText('Appels'),
      reply: tText('Répondre'),
      decline: tText('Refuser'),
    };
    registerForPush(labels);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') registerForPush(labels);
    });
    return () => sub.remove();
  }, [userId, tText]);

  // Persistent Socket.IO events replace 4-second polling. A low-frequency fallback
  // reconciles state only while disconnected, and once when the app returns to foreground.
  useEffect(() => {
    if (!userId) return undefined;
    let active = true;
    let socket = null;
    let refreshingToken = false;

    const reconcileIncoming = async () => {
      if (!active || AppState.currentState !== 'active') return;
      try {
        const calls = await listIncomingCalls();
        if (!active) return;
        for (const call of calls || []) await show(call);
      } catch (error) {
        console.warn('Incoming calls could not be refreshed:', error?.message || error);
      }
    };

    const connect = async () => {
      try {
        const token = await getBackendAccessToken();
        if (!active) return;
        socket = io(`${getBackendSocketUrl()}/calls`, {
          transports: ['websocket'],
          auth: { token },
          reconnection: true,
          reconnectionAttempts: Infinity,
          reconnectionDelay: 1000,
          reconnectionDelayMax: 15000,
          timeout: 10000,
        });

        socket.on('call:incoming', (call) => { void show(call); });
        const clearIncoming = (event) => {
          if (!event?.callId) return;
          setIncoming((current) => current?.id === event.callId ? null : current);
          if (incomingRef.current?.id === event.callId) incomingRef.current = null;
        };
        socket.on('call:accepted', clearIncoming);
        socket.on('call:rejected', clearIncoming);
        socket.on('call:ended', clearIncoming);
        socket.on('call:missed', clearIncoming);
        socket.on('connect', reconcileIncoming);
        socket.on('connect_error', async (error) => {
          console.warn('Calls realtime connection failed:', error?.message || error);
          if (refreshingToken || !active) return;
          refreshingToken = true;
          try {
            const freshToken = await getBackendAccessToken({ forceRefresh: true });
            if (active && socket) {
              socket.auth = { token: freshToken };
              socket.connect();
            }
          } catch (refreshError) {
            console.warn('Calls realtime authentication refresh failed:', refreshError?.message || refreshError);
          } finally {
            refreshingToken = false;
          }
        });
      } catch (error) {
        console.warn('Calls realtime could not start:', error?.message || error);
      }
    };

    void connect();
    const fallbackInterval = setInterval(() => {
      if (!socket?.connected) void reconcileIncoming();
    }, 15000);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void reconcileIncoming();
    });

    return () => {
      active = false;
      clearInterval(fallbackInterval);
      sub.remove();
      socket?.removeAllListeners();
      socket?.disconnect();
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

  // Lien partagé « ?live=salle » : ouvrir le live après connexion.
  useEffect(() => {
    if (Platform.OS !== 'web' || !userId) return undefined;
    const room = new URLSearchParams(window.location.search).get('live');
    if (!room || !/^[\w-]{1,128}$/.test(room)) return undefined;
    const timer = setTimeout(() => {
      navigationRef.current?.navigate('LiveViewerScreen', { room });
      window.history.replaceState({}, '', window.location.pathname);
    }, 800);
    return () => clearTimeout(timer);
  }, [userId, navigationRef]);

  return <IncomingCallModal call={incoming} onAccept={() => accept(incoming)} onDecline={() => decline(incoming)} />;
}
