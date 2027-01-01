import { backendGet, backendPost } from './backendApi';

export const translationApi = {
  getSupportedLanguages: () => backendGet('/translations/languages'),
  translate: ({ text, targetLanguage, contentType, contentId }) =>
    backendPost('/translations/translate', { text, targetLanguage, contentType, contentId }),
  translateInterface: ({ targetLanguage, texts }) =>
    backendPost('/translations/interface', { targetLanguage, texts }),
  translateLiveComment: ({ text, targetLanguage }) =>
    backendPost('/translations/live-comment', { text, targetLanguage }),
};
