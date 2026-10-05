import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { TRANSLATIONS } from './translations';
import { UI_TEXT_TRANSLATIONS } from './uiText';

const FALLBACK_LANGUAGE = 'fr';

const I18nContext = createContext({
  language: FALLBACK_LANGUAGE,
  setLanguage: () => {},
  t: (key) => key,
  tText: (text) => text,
  tFormat: (text, vars = {}) => Object.keys(vars).reduce((acc, key) => acc.split(`{${key}}`).join(String(vars[key])), text),
});

function lookup(dict, path) {
  return path.split('.').reduce((acc, part) => (acc && typeof acc === 'object' ? acc[part] : undefined), dict);
}

export function I18nProvider({ children }) {
  const { user, loading } = useAuth();
  const [languageOverride, setLanguageOverride] = useState(null);
  const [savedLanguage, setSavedLanguage] = useState(null);
  const userId = user?.id;

  useEffect(() => {
    if (loading || !userId) return undefined;
    let active = true;
    supabase.from('profiles').select('language').eq('id', userId).maybeSingle()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) console.warn('Saved language could not be loaded:', error.message);
        setSavedLanguage({ userId, code: data?.language || FALLBACK_LANGUAGE });
      })
      .catch((error) => {
        if (!active) return;
        console.warn('Saved language could not be loaded:', error.message);
        setSavedLanguage({ userId, code: FALLBACK_LANGUAGE });
      });
    return () => { active = false; };
  }, [loading, userId]);

  const language = userId && languageOverride?.userId === userId
    ? languageOverride.code
    : userId && savedLanguage?.userId === userId ? savedLanguage.code : FALLBACK_LANGUAGE;

  // setLanguage change l'affichage IMMÉDIATEMENT (c'est la partie "traduction
  // réelle") — l'enregistrement en base est fait séparément par l'écran
  // Paramètres, qui appelle déjà profiles.language.
  const setLanguage = useCallback((code) => {
    setLanguageOverride({ userId: userId ?? null, code });
  }, [userId]);

  const t = useCallback((key) => {
    const dict = TRANSLATIONS[language] || TRANSLATIONS[FALLBACK_LANGUAGE];
    const value = lookup(dict, key);
    if (value !== undefined) return value;
    // Langue non traduite ou clé manquante : repli sur le français, puis sur
    // la clé elle-même pour ne jamais laisser un bouton vide.
    const fallbackValue = lookup(TRANSLATIONS[FALLBACK_LANGUAGE], key);
    return fallbackValue !== undefined ? fallbackValue : key;
  }, [language]);

  const tText = useCallback((text) => {
    if (typeof text !== 'string') return text;
    const trimmed = text.trim();
    const translated = UI_TEXT_TRANSLATIONS[language]?.[trimmed];
    if (!translated) return text;
    const start = text.indexOf(trimmed);
    return `${text.slice(0, start)}${translated}${text.slice(start + trimmed.length)}`;
  }, [language]);

  // Texte avec variables : tFormat('Ajouter ({count})', { count: 3 }) -> traduit le modèle, puis remplace {count}.
  const tFormat = useCallback((text, vars = {}) => Object.keys(vars).reduce(
    (acc, key) => acc.split(`{${key}}`).join(String(vars[key])),
    tText(text),
  ), [tText]);

  const value = useMemo(() => ({ language, setLanguage, t, tText, tFormat }), [language, setLanguage, t, tText, tFormat]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  return useContext(I18nContext);
}
