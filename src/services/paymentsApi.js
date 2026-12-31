import { backendGet, backendPost } from './backendApi';

// Une clé par action voulue : un double appui ne débite qu'une fois côté serveur.
export const newKey = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
export const getWallet = () => backendGet('/wallet');
export const topUp = (body) => backendPost('/payments/topup', body);
export const requestPayout = (body) => backendPost('/payments/payout', body);
export const sendGift = (creatorId, gift) => backendPost('/gifts/send', { creatorId, gift, clientKey: newKey() });
export const buyPremium = () => backendPost('/subscriptions/premium', { clientKey: newKey() });
export const subscribeCreator = (creatorId) => backendPost('/subscriptions/creator', { creatorId, clientKey: newKey() });
export const requestBadge = () => backendPost('/badge/request', {});
