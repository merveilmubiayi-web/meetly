import React, { useEffect } from 'react';
import { Text as NativeText, TextInput as NativeTextInput, TouchableOpacity as NativeTouchableOpacity } from 'react-native';
import { useI18n } from '../i18n/I18nContext';

function collectText(children, output = []) {
  if (typeof children === 'string' && children.trim()) output.push(children.trim());
  else if (Array.isArray(children)) children.forEach((child) => collectText(child, output));
  else if (React.isValidElement(children) && children.props.children !== undefined) collectText(children.props.children, output);
  return output;
}

function translateChildren(children, tText) {
  if (typeof children === 'string') return tText(children);
  if (Array.isArray(children)) return children.map((child) => translateChildren(child, tText));
  if (React.isValidElement(children) && children.props.children !== undefined) {
    return React.cloneElement(children, undefined, translateChildren(children.props.children, tText));
  }
  return children;
}

export function I18nText({ children, translate = true, ...props }) {
  const { tText, language, requestUiTranslations } = useI18n();
  useEffect(() => {
    if (translate) {
      const missing = collectText(children).filter((value) => tText(value) === value);
      if (missing.length) requestUiTranslations(missing);
    }
  }, [children, translate, language, tText, requestUiTranslations]);
  const directionStyle = language === 'ar' ? { writingDirection: 'rtl', textAlign: 'right' } : null;
  return <NativeText {...props} style={[props.style, directionStyle]}>{translate ? translateChildren(children, tText) : children}</NativeText>;
}

export const I18nTextInput = React.forwardRef(function I18nTextInput(
  { placeholder, accessibilityLabel, ...props },
  ref
) {
  const { tText, language, requestUiTranslations } = useI18n();
  useEffect(() => { const missing = [placeholder, accessibilityLabel].filter((value) => value && tText(value) === value); if (missing.length) requestUiTranslations(missing); }, [placeholder, accessibilityLabel, language, tText, requestUiTranslations]);
  const directionStyle = language === 'ar' ? { writingDirection: 'rtl', textAlign: 'right' } : null;
  return (
    <NativeTextInput
      {...props}
      style={[props.style, directionStyle]}
      ref={ref}
      placeholder={tText(placeholder)}
      accessibilityLabel={tText(accessibilityLabel)}
    />
  );
});

export const I18nTouchableOpacity = React.forwardRef(function I18nTouchableOpacity(
  { accessibilityLabel, ...props },
  ref
) {
  const { tText, language, requestUiTranslations } = useI18n();
  useEffect(() => { if (accessibilityLabel && tText(accessibilityLabel) === accessibilityLabel) requestUiTranslations([accessibilityLabel]); }, [accessibilityLabel, language, tText, requestUiTranslations]);
  return <NativeTouchableOpacity {...props} ref={ref} accessibilityLabel={tText(accessibilityLabel)} />;
});
