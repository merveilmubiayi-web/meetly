import { backendPost } from './backendApi';

export const translationApi = {
  translate: ({ text, targetLanguage, contentType, contentId }) =>
    backendPost('/translations/translate', { text, targetLanguage, contentType, contentId }),
  translateInterface: ({ targetLanguage, texts }) =>
    backendPost('/translations/interface', { targetLanguage, texts }),
};
