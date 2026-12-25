import React from 'react';
import { StyleSheet, Text as NativeText, TextInput as NativeTextInput, TouchableOpacity as NativeTouchableOpacity } from 'react-native';
import { useI18n } from '../i18n/I18nContext';

function translateChildren(children, tText) {
  if (typeof children === 'string') return tText(children);
  if (Array.isArray(children)) return children.map((child) => translateChildren(child, tText));
  if (React.isValidElement(children) && children.props.translate === false) return children;
  if (React.isValidElement(children) && children.props.children !== undefined) {
    return React.cloneElement(children, undefined, translateChildren(children.props.children, tText));
  }
  return children;
}

export function I18nText({ children, translate = true, ...props }) {
  const { tText, language } = useI18n();
  const resolvedStyle = StyleSheet.flatten(props.style) || {};
  const directionStyle = language === 'ar' ? { writingDirection: 'rtl', textAlign: resolvedStyle.textAlign || 'right' } : null;
  return <NativeText {...props} style={[props.style, directionStyle]}>{translate ? translateChildren(children, tText) : children}</NativeText>;
}

export const I18nTextInput = React.forwardRef(function I18nTextInput(
  { placeholder, accessibilityLabel, ...props },
  ref
) {
  const { tText, language } = useI18n();
  const resolvedStyle = StyleSheet.flatten(props.style) || {};
  const directionStyle = language === 'ar' ? { writingDirection: 'rtl', textAlign: resolvedStyle.textAlign || 'right' } : null;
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
  const { tText } = useI18n();
  return <NativeTouchableOpacity {...props} ref={ref} accessibilityLabel={tText(accessibilityLabel)} />;
});
