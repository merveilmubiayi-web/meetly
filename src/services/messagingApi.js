import { io } from 'socket.io-client';
import {
  backendDelete,
  backendGet,
  backendPatch,
  backendPost,
  getBackendAccessToken,
  getBackendSocketUrl,
} from './backendApi';

const segment = (value) => encodeURIComponent(String(value));

function queryString(values = {}) {
  const params = new URLSearchParams();
  Object.entries(values).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  });
  const result = params.toString();
  return result ? '?' + result : '';
}

/**
 * NestJS/Neon messaging API bridge.
 * This module is deliberately not wired into legacy screens yet: their
 * conversation IDs belong to Supabase and cannot be sent to Neon endpoints.
 */
export const messagingApi = {
  listConversations: (options = {}) =>
    backendGet('/messaging/conversations' + queryString(options)),

  getConversation: (conversationId) =>
    backendGet('/messaging/conversations/' + segment(conversationId)),

  listMessages: (conversationId, options = {}) =>
    backendGet('/messaging/conversations/' + segment(conversationId) + '/messages' + queryString(options)),

  createDirectConversation: async (targetUserId) => {
    try {
      return await backendPost('/messaging/direct', { targetUserId });
    } catch (error) {
      if (error.status === 404) {
        error.message = 'Ce membre doit se connecter à la nouvelle version de Meetly et ouvrir l’onglet Discussions au moins une fois pour activer sa messagerie.';
      }
      throw error;
    }
  },

  createGroupConversation: (input) =>
    backendPost('/messaging/groups', input),

  sendMessage: (conversationId, input) =>
    backendPost('/messaging/conversations/' + segment(conversationId) + '/messages', input),

  editMessage: (conversationId, messageId, body) =>
    backendPatch('/messaging/conversations/' + segment(conversationId) + '/messages/' + segment(messageId), { body }),

  votePoll: (conversationId, messageId, optionId) =>
    backendPost('/messaging/conversations/' + segment(conversationId) + '/messages/' + segment(messageId) + '/poll-vote', { optionId }),

  deleteMessage: (conversationId, messageId) =>
    backendDelete('/messaging/conversations/' + segment(conversationId) + '/messages/' + segment(messageId)),

  markRead: (conversationId) =>
    backendPost('/messaging/conversations/' + segment(conversationId) + '/read', {}),

  addMember: (conversationId, userId) =>
    backendPost('/messaging/conversations/' + segment(conversationId) + '/members', { userId }),

  removeMember: (conversationId, userId) =>
    backendDelete('/messaging/conversations/' + segment(conversationId) + '/members/' + segment(userId)),

  renameGroup: (conversationId, title) =>
    backendPatch('/messaging/conversations/' + segment(conversationId) + '/group', { title }),

  setGroupAdmin: (conversationId, userId, isAdmin) =>
    backendPatch('/messaging/conversations/' + segment(conversationId) + '/members/' + segment(userId) + '/admin', { isAdmin }),

  leaveGroup: (conversationId) =>
    backendPost('/messaging/conversations/' + segment(conversationId) + '/leave', {}),

  deleteGroup: (conversationId) =>
    backendDelete('/messaging/conversations/' + segment(conversationId) + '/group'),
};

/**
 * Authenticated Socket.IO connection for Neon conversations.
 * Call joinConversation only with a Neon conversation ID.
 */
export async function connectMessagingSocket({ onConnect, onDisconnect, onError } = {}) {
  await getBackendAccessToken();
  const socket = io(getBackendSocketUrl() + '/messaging', {
    autoConnect: false,
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10000,
    auth: (callback) => {
      getBackendAccessToken()
        .then((token) => callback({ token }))
        .catch((error) => {
          onError?.(error);
          callback({});
        });
    },
  });

  const joinedConversationIds = new Set();
  socket.on('connect', () => {
    joinedConversationIds.forEach((conversationId) => {
      socket.emit('conversation:join', { conversationId });
    });
    onConnect?.();
  });
  if (onDisconnect) socket.on('disconnect', onDisconnect);
  if (onError) socket.on('connect_error', onError);
  socket.connect();

  return {
    socket,
    joinConversation: (conversationId) => {
      if (!conversationId) return false;
      joinedConversationIds.add(String(conversationId));
      if (socket.connected) socket.emit('conversation:join', { conversationId });
      return true;
    },
    disconnect: () => {
      joinedConversationIds.clear();
      socket.disconnect();
    },
  };
}
