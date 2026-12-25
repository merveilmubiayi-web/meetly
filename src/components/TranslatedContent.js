import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { I18nText as Text, I18nTouchableOpacity as TouchableOpacity } from './I18nText';
import { useI18n } from '../i18n/I18nContext';
import { translationApi } from '../services/translationApi';

export default function TranslatedContent({ text, contentType, contentId, textStyle }) {
  const { language } = useI18n();
  const [translatedText, setTranslatedText] = useState(null);
  const [showOriginal, setShowOriginal] = useState(false);

  useEffect(() => {
    let active = true;
    setTranslatedText(null);
    setShowOriginal(false);
    if (!text || !contentId || !contentType || !language) return () => { active = false; };
    translationApi.translate({ text, targetLanguage: language, contentType, contentId })
      .then((result) => { if (active && result?.translatedText && result.translatedText !== text) setTranslatedText(result.translatedText); })
      .catch(() => { /* Keep the original text when translation is unavailable. */ });
    return () => { active = false; };
  }, [text, contentType, contentId, language]);

  const displayedText = translatedText && !showOriginal ? translatedText : text;
  return (
    <View>
      <Text translate={false} style={textStyle}>{displayedText}</Text>
      {translatedText ? (
        <TouchableOpacity onPress={() => setShowOriginal((value) => !value)} accessibilityRole="button">
          <Text style={{ color: '#a78bfa', fontSize: 11, marginTop: 4 }}>
            {showOriginal ? 'Voir la traduction' : 'Traduit automatiquement · Voir l’original'}
          </Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}
