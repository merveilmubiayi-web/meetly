import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { I18nText as Text, I18nTouchableOpacity as TouchableOpacity } from './I18nText';
import { useI18n } from '../i18n/I18nContext';
import { translationApi } from '../services/translationApi';

export default function TranslatedContent({ text, contentType, contentId, textStyle, showToggle = true, numberOfLines, prefix, containerStyle }) {
  const { language, tText } = useI18n();
  const [translation, setTranslation] = useState(null);
  const [originalKey, setOriginalKey] = useState(null);
  const translationKey = [contentType, contentId, language, text].join(':');

  useEffect(() => {
    let active = true;
    if (!text || !contentId || !contentType || !language || language === 'fr') return () => { active = false; };
    translationApi.translate({ text, targetLanguage: language, contentType, contentId })
      .then((result) => {
        if (active && result?.translatedText && result.translatedText !== text) {
          setTranslation({ key: translationKey, text: result.translatedText });
        }
      })
      .catch(() => { /* Keep the original text when translation is unavailable. */ });
    return () => { active = false; };
  }, [text, contentType, contentId, language, translationKey]);

  const translatedText = translation?.key === translationKey ? translation.text : null;
  const showOriginal = originalKey === translationKey;
  const displayedText = translatedText && !showOriginal ? translatedText : text;
  return (
    <View style={containerStyle}>
      {prefix ? <Text translate={false} style={textStyle} numberOfLines={1}>{prefix}</Text> : null}
      <Text translate={false} style={prefix ? [textStyle, { flex: 1 }] : textStyle} numberOfLines={numberOfLines}>{displayedText}</Text>
      {translatedText && showToggle ? (
        <TouchableOpacity onPress={(event) => { event?.stopPropagation?.(); setOriginalKey(showOriginal ? null : translationKey); }} accessibilityRole="button">
          <Text style={{ color: '#a78bfa', fontSize: 11, marginTop: 4 }}>
            {showOriginal ? tText('Voir la traduction') : tText('Traduit automatiquement · Voir l’original')}
          </Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}
