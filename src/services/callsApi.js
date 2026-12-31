import { backendGet, backendPost } from './backendApi';

export const createCall = (targetUserId, mode = 'audio') => backendPost('/calls', {
  targetUserId,
  type: mode === 'video' ? 'VIDEO' : 'AUDIO',
});

export const listIncomingCalls = () => backendGet('/calls/incoming');

export const getCallHistory = () => backendGet('/calls/history');

export const getCall = (callId) => backendGet(`/calls/${encodeURIComponent(callId)}`);

export const respondToCall = (callId, response) => backendPost(
  `/calls/${encodeURIComponent(callId)}/respond`,
  { response },
);

export const cancelCall = (callId) => backendPost(
  `/calls/${encodeURIComponent(callId)}/cancel`,
  {},
);

export const endCall = (callId) => backendPost(
  `/calls/${encodeURIComponent(callId)}/end`,
  {},
);

export const getCallToken = (callId) => backendPost(
  `/calls/${encodeURIComponent(callId)}/token`,
  {},
);

export const inviteToCall = (callId, targetUserId) => backendPost(
  `/calls/${encodeURIComponent(callId)}/invite`,
  { targetUserId },
);
