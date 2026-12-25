import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { I18nManager } from 'react-native';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { TRANSLATIONS } from './translations';
import { UI_TEXT_TRANSLATIONS } from './uiText';
import { translationApi } from '../services/translationApi';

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
  const [dynamicTranslations, setDynamicTranslations] = useState({});
  const pendingUiTranslationsRef = useRef(new Set());
  const uiTranslationTimerRef = useRef(null);
  const flushUiTranslationsRef = useRef(null);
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

  useEffect(() => {
    I18nManager.allowRTL(true);
    I18nManager.forceRTL(language === 'ar');
  }, [language]);

  useEffect(() => {
    if (!userId || !['sw', 'ln', 'zh'].includes(language)) { setDynamicTranslations({}); return undefined; }
    let active = true;
    const collect = (value, output = []) => {
      if (typeof value === 'string') output.push(value);
      else if (value && typeof value === 'object') Object.values(value).forEach((child) => collect(child, output));
      return output;
    };
    const baseDictionary = TRANSLATIONS[FALLBACK_LANGUAGE] || {};
    const uiDictionary = UI_TEXT_TRANSLATIONS[FALLBACK_LANGUAGE] || {};
    const allTexts = [...new Set([...collect(baseDictionary), ...Object.keys(uiDictionary)])];
    (async () => {
      const translatedMap = {};
      for (let index = 0; index < allTexts.length; index += 50) {
        const chunk = allTexts.slice(index, index + 50);
        try {
          const result = await translationApi.translateInterface({ targetLanguage: language, texts: chunk });
          (result.translations || []).forEach((value, offset) => { translatedMap[chunk[offset]] = value; });
        } catch (error) {
          if (active) console.warn('Dynamic interface translation unavailable:', error.message);
          break;
        }
      }
      if (active) setDynamicTranslations((previous) => ({ ...previous, ...translatedMap }));
    })();
    return () => { active = false; };
  }, [userId, language]);


  const requestUiTranslations = useCallback((texts) => {
    if (!userId || language === FALLBACK_LANGUAGE) return;
    [...new Set((texts || []).filter((value) => typeof value === 'string' && value.trim()))]
      .forEach((value) => {
        if (!dynamicTranslations[value]) pendingUiTranslationsRef.current.add(value);
      });
    if (!pendingUiTranslationsRef.current.size || uiTranslationTimerRef.current) return;
    uiTranslationTimerRef.current = setTimeout(() => {
      uiTranslationTimerRef.current = null;
      flushUiTranslationsRef.current?.();
    }, 60);
  }, [userId, language, dynamicTranslations]);

  flushUiTranslationsRef.current = async () => {
    const batch = [...pendingUiTranslationsRef.current].slice(0, 50);
    batch.forEach((value) => pendingUiTranslationsRef.current.delete(value));
    if (!batch.length || !userId || language === FALLBACK_LANGUAGE) return;
    try {
      const result = await translationApi.translateInterface({ targetLanguage: language, texts: batch });
      const translatedMap = {};
      batch.forEach((source, index) => { translatedMap[source] = result.translations?.[index] || source; });
      setDynamicTranslations((previous) => ({ ...previous, ...translatedMap }));
    } catch (error) {
      console.warn('A UI text could not be translated:', error.message);
    }
    if (pendingUiTranslationsRef.current.size && !uiTranslationTimerRef.current) {
      uiTranslationTimerRef.current = setTimeout(() => {
        uiTranslationTimerRef.current = null;
        flushUiTranslationsRef.current?.();
      }, 80);
    }
  };

  useEffect(() => () => {
    if (uiTranslationTimerRef.current) clearTimeout(uiTranslationTimerRef.current);
    pendingUiTranslationsRef.current.clear();
  }, [userId, language]);

  const t = useCallback((key) => {
    const dict = TRANSLATIONS[language] || TRANSLATIONS[FALLBACK_LANGUAGE];
    const value = lookup(dict, key);
    if (value !== undefined) return dynamicTranslations[value] || value;
    // Langue non traduite ou clé manquante : repli sur le français, puis sur
    // la clé elle-même pour ne jamais laisser un bouton vide.
    const fallbackValue = lookup(TRANSLATIONS[FALLBACK_LANGUAGE], key);
    return fallbackValue !== undefined ? (dynamicTranslations[fallbackValue] || fallbackValue) : key;
  }, [language, dynamicTranslations]);

  const tText = useCallback((text) => {
    if (typeof text !== 'string') return text;
    const trimmed = text.trim();
    const translated = UI_TEXT_TRANSLATIONS[language]?.[trimmed] || dynamicTranslations[trimmed];
    if (!translated) return text;
    const start = text.indexOf(trimmed);
    return `${text.slice(0, start)}${translated}${text.slice(start + trimmed.length)}`;
  }, [language, dynamicTranslations]);

  // Texte avec variables : tFormat('Ajouter ({count})', { count: 3 }) -> traduit le modèle, puis remplace {count}.
  const tFormat = useCallback((text, vars = {}) => Object.keys(vars).reduce(
    (acc, key) => acc.split(`{${key}}`).join(String(vars[key])),
    tText(text),
  ), [tText]);

  const value = useMemo(() => ({ language, setLanguage, t, tText, tFormat, isRTL: language === 'ar', requestUiTranslations }), [language, setLanguage, t, tText, tFormat, requestUiTranslations]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  return useContext(I18nContext);
}
