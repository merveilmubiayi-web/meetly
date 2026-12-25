import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { I18nManager } from 'react-native';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { TRANSLATIONS } from './translations';
import { UI_TEXT_TRANSLATIONS } from './uiText';
import { translationApi } from '../services/translationApi';
import { LANGUAGES } from '../constants/languages';

const FALLBACK_LANGUAGE = 'fr';
const EMPTY_TRANSLATIONS = {};
const isSupportedLanguage = (code) => LANGUAGES.some((item) => item.code === code);

const I18nContext = createContext({
  language: FALLBACK_LANGUAGE,
  setLanguage: () => {},
  t: (key) => key,
  tText: (text) => text,
  tFormat: (text, vars = {}) => Object.keys(vars).reduce((acc, key) => acc.split('{' + key + '}').join(String(vars[key])), text),
});

function lookup(dict, path) {
  return path.split('.').reduce((acc, part) => (acc && typeof acc === 'object' ? acc[part] : undefined), dict);
}

export function I18nProvider({ children }) {
  const { user, loading } = useAuth();
  const [languageOverride, setLanguageOverride] = useState(null);
  const [savedLanguage, setSavedLanguage] = useState(null);
  const [dynamicTranslationState, setDynamicTranslationState] = useState({ userId: null, language: null, values: {} });
  const userId = user?.id;

  useEffect(() => {
    if (loading || !userId) return undefined;
    let active = true;
    supabase.from('profiles').select('language').eq('id', userId).maybeSingle()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) console.warn('Saved language could not be loaded:', error.message);
        setSavedLanguage({ userId, code: isSupportedLanguage(data?.language) ? data.language : FALLBACK_LANGUAGE });
      })
      .catch((error) => {
        if (!active) return;
        console.warn('Saved language could not be loaded:', error.message);
        setSavedLanguage({ userId, code: FALLBACK_LANGUAGE });
      });
    const channel = supabase.channel('meetly-language-' + userId)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles', filter: 'id=eq.' + userId }, (payload) => {
        if (!active) return;
        const nextLanguage = isSupportedLanguage(payload.new?.language) ? payload.new.language : FALLBACK_LANGUAGE;
        setSavedLanguage({ userId, code: nextLanguage });
        setLanguageOverride(null);
      })
      .subscribe();
    return () => { active = false; supabase.removeChannel(channel); };
  }, [loading, userId]);

  const language = userId && languageOverride?.userId === userId
    ? languageOverride.code
    : userId && savedLanguage?.userId === userId ? savedLanguage.code : FALLBACK_LANGUAGE;
  const dynamicTranslations = dynamicTranslationState.userId === userId && dynamicTranslationState.language === language
    ? dynamicTranslationState.values
    : EMPTY_TRANSLATIONS;

  const setLanguage = useCallback((code) => {
    setLanguageOverride({ userId: userId ?? null, code: isSupportedLanguage(code) ? code : FALLBACK_LANGUAGE });
  }, [userId]);

  useEffect(() => {
    I18nManager.allowRTL(true);
    I18nManager.forceRTL(language === 'ar');
  }, [language]);

  // Only static interface strings are sent to DeepL. User messages, profiles,
  // comments and other private content are translated through the protected
  // content endpoint instead.
  useEffect(() => {
    if (!userId || language === FALLBACK_LANGUAGE) return undefined;
    let active = true;
    const collect = (value, output = []) => {
      if (typeof value === 'string') output.push(value);
      else if (value && typeof value === 'object') Object.values(value).forEach((child) => collect(child, output));
      return output;
    };
    const dictionaryTexts = [...new Set([
      ...collect(TRANSLATIONS[FALLBACK_LANGUAGE] || {}),
      ...Object.keys(UI_TEXT_TRANSLATIONS[FALLBACK_LANGUAGE] || {}),
    ])];
    (async () => {
      const translatedMap = {};
      for (let index = 0; index < dictionaryTexts.length; index += 50) {
        try {
          const chunk = dictionaryTexts.slice(index, index + 50);
          const result = await translationApi.translateInterface({ targetLanguage: language, texts: chunk });
          chunk.forEach((source, offset) => { translatedMap[source] = result.translations?.[offset] || source; });
        } catch (error) {
          if (active) console.warn('Static interface translation unavailable:', error.message);
          break;
        }
      }
      if (active) setDynamicTranslationState({ userId, language, values: translatedMap });
    })();
    return () => { active = false; };
  }, [userId, language]);

  const t = useCallback((key) => {
    const dictionary = TRANSLATIONS[language] || TRANSLATIONS[FALLBACK_LANGUAGE];
    const value = lookup(dictionary, key);
    if (value !== undefined) return dynamicTranslations[value] || value;
    const fallbackValue = lookup(TRANSLATIONS[FALLBACK_LANGUAGE], key);
    return fallbackValue !== undefined ? (dynamicTranslations[fallbackValue] || fallbackValue) : key;
  }, [language, dynamicTranslations]);

  const tText = useCallback((text) => {
    if (typeof text !== 'string') return text;
    const trimmed = text.trim();
    const translated = UI_TEXT_TRANSLATIONS[language]?.[trimmed] || dynamicTranslations[trimmed];
    if (!translated) return text;
    const start = text.indexOf(trimmed);
    return text.slice(0, start) + translated + text.slice(start + trimmed.length);
  }, [language, dynamicTranslations]);

  const tFormat = useCallback((text, vars = {}) => Object.keys(vars).reduce(
    (acc, key) => acc.split('{' + key + '}').join(String(vars[key])),
    tText(text),
  ), [tText]);

  const value = useMemo(() => ({
    language,
    setLanguage,
    t,
    tText,
    tFormat,
    isRTL: language === 'ar',
  }), [language, setLanguage, t, tText, tFormat]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  return useContext(I18nContext);
}
