import { backendPost } from './backendApi';

// Le texte original reste la source de vérité ; l’API renvoie une traduction
// séparée et ne modifie jamais les messages ou publications stockés.
export const translationApi = {
  translate: ({ text, targetLanguage, contentType, contentId }) =>
    backendPost('/translations/translate', { text, targetLanguage, contentType, contentId }),
};
