/**
 * MeetlySplash — animation d'ouverture Meetly pour React Native (JavaScript)
 *
 * Dépendance : react-native-svg
 *   Expo :        npx expo install react-native-svg
 *   RN classique: npm i react-native-svg && cd ios && pod install
 *
 * Utilisation :
 *   <MeetlySplash onFinish={() => setShowSplash(false)} />
 *
 * Props :
 *   onFinish      () => void   appelé quand l'animation de sortie est terminée
 *   holdDuration  number       durée (ms) d'affichage du logo complet avant la sortie (défaut 700)
 *   autoHide      boolean      si false, le logo reste affiché (pas de fondu de sortie) (défaut true)
 *   fontBold      string       nom de la police grasse (défaut 'Montserrat-Bold')
 *   fontRegular   string       nom de la police normale (défaut 'Montserrat-Regular')
 *   tagline       string       slogan (défaut 'Connect instantly, chat freely.')
 */
/* eslint-disable react-hooks/refs -- Preserve the supplied animation implementation unchanged. */
import React, { useEffect, useMemo, useRef } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import Svg, {
  ClipPath,
  Defs,
  G,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
} from 'react-native-svg';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedRect = Animated.createAnimatedComponent(Rect);

// Géométrie du logo (viewBox 220 x 176)
const VB_W = 220;
const VB_H = 176;
const SHAPE =
  'M10 38 C10 18 22 9 40 13 L103 50 Q110 54 117 50 L180 13 C198 9 210 18 210 38 ' +
  'L210 146 C210 160 200 168 186 165 L117 151 Q110 149.5 103 151 L34 165 ' +
  'C20 168 10 160 10 146 Z';
const U_PATH = 'M45 49 L45 88 C45 124 78 144 110 153 C142 144 175 124 175 88 L175 49';
const U_LENGTH = 300;
const LETTERS = ['M', 'E', 'E', 'T', 'L', 'Y'];

// Courbes d'accélération (équivalents des cubic-bezier de la version web)
const EASE_WING = Easing.bezier(0.22, 1.2, 0.36, 1);
const EASE_OUT = Easing.bezier(0.2, 0.8, 0.2, 1);
const EASE_LETTER = Easing.bezier(0.2, 0.9, 0.3, 1);
const EASE_DRAW = Easing.bezier(0.65, 0, 0.35, 1);

function GradientDefs() {
  return (
    <LinearGradient id="mGrad" x1="0" y1="0" x2={VB_W} y2={VB_H} gradientUnits="userSpaceOnUse">
      <Stop offset="0" stopColor="#38DEF8" />
      <Stop offset="0.32" stopColor="#3D92FA" />
      <Stop offset="0.55" stopColor="#9466F3" />
      <Stop offset="0.8" stopColor="#E04AE8" />
      <Stop offset="1" stopColor="#F050E4" />
    </LinearGradient>
  );
}

// Une moitié du logo (gauche ou droite), découpée au centre
function Wing({ side, size, height }) {
  const clipId = side === 'left' ? 'clipL' : 'clipR';
  return (
    <Svg width={size} height={height} viewBox={`0 0 ${VB_W} ${VB_H}`}>
      <Defs>
        <GradientDefs />
        <ClipPath id={clipId}>
          {side === 'left' ? (
            <Rect x="-20" y="-20" width="130.5" height="220" />
          ) : (
            <Rect x="109.5" y="-20" width="140" height="220" />
          )}
        </ClipPath>
      </Defs>
      <Path d={SHAPE} fill="url(#mGrad)" clipPath={`url(#${clipId})`} />
    </Svg>
  );
}

export default function MeetlySplash({
  onFinish,
  holdDuration = 700,
  autoHide = true,
  fontBold = 'Montserrat-Bold',
  fontRegular = 'Montserrat-Regular',
  tagline = 'Connect instantly, chat freely.',
}) {
  const { width, height } = useWindowDimensions();
  const vmin = Math.min(width, height) / 100;
  const markW = Math.min(40 * vmin, 220);
  const markH = (markW * VB_H) / VB_W;
  const unit = markW / VB_W; // 1 unité du viewBox en points écran
  const nameSize = Math.min(13 * vmin, 72);
  const tagSize = Math.min(4.6 * vmin, 24);

  // Valeurs animées
  const v = useRef({
    wings: new Animated.Value(0),
    pop: new Animated.Value(0),
    flash: new Animated.Value(0),
    glow: new Animated.Value(0),
    draw: new Animated.Value(U_LENGTH),
    shine: new Animated.Value(-160),
    letters: LETTERS.map(() => new Animated.Value(0)),
    tag: new Animated.Value(0),
    exit: new Animated.Value(1),
  }).current;

  useEffect(() => {
    let cancelled = false;
    const t = (value, toValue, duration, delay, easing, native = true) =>
      Animated.timing(value, { toValue, duration, delay, easing, useNativeDriver: native });

    const intro = Animated.parallel([
      t(v.wings, 1, 800, 100, EASE_WING),
      t(v.flash, 1, 500, 780, Easing.out(Easing.quad)),
      t(v.pop, 1, 500, 820, Easing.bezier(0.3, 1.6, 0.5, 1)),
      t(v.glow, 1, 1600, 550, EASE_OUT),
      t(v.draw, 0, 750, 1000, EASE_DRAW, false), // propriété SVG : pilote JS
      ...v.letters.map((l, i) => t(l, 1, 600, 1450 + i * 70, EASE_LETTER)),
      t(v.tag, 1, 900, 2100, EASE_OUT),
      t(v.shine, 260, 900, 2300, Easing.inOut(Easing.ease), false),
    ]);

    const finish = () => {
      if (cancelled) return;
      if (!autoHide) return;
      Animated.timing(v.exit, {
        toValue: 0,
        duration: 400,
        delay: holdDuration,
        easing: Easing.in(Easing.quad),
        useNativeDriver: true,
      }).start(({ finished }) => finished && !cancelled && onFinish && onFinish());
    };

    AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((reduce) => {
        if (cancelled) return;
        if (reduce) {
          // Mouvement réduit : affichage direct de l'état final
          v.wings.setValue(1);
          v.pop.setValue(1);
          v.flash.setValue(1);
          v.glow.setValue(1);
          v.draw.setValue(0);
          v.shine.setValue(260);
          v.letters.forEach((l) => l.setValue(1));
          v.tag.setValue(1);
          finish();
        } else {
          intro.start(({ finished }) => finished && finish());
        }
      });

    return () => {
      cancelled = true;
      intro.stop();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Interpolations
  const wingStyle = (dir) => ({
    opacity: v.wings.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 1, 1] }),
    transform: [
      { translateX: v.wings.interpolate({ inputRange: [0, 1], outputRange: [dir * 90 * unit, 0] }) },
      { rotate: v.wings.interpolate({ inputRange: [0, 1], outputRange: [`${dir * 8}deg`, '0deg'] }) },
    ],
  });

  const popScale = v.pop.interpolate({ inputRange: [0, 0.4, 1], outputRange: [1, 1.08, 1] });

  const glowSize = markW * 1.75;
  const glowStyle = {
    opacity: v.glow.interpolate({ inputRange: [0, 0.45, 1], outputRange: [0, 1, 0.35] }),
    transform: [
      { scale: v.glow.interpolate({ inputRange: [0, 0.45, 1], outputRange: [0.4, 1.1, 1] }) },
    ],
  };

  const flashStyle = {
    opacity: v.flash.interpolate({ inputRange: [0, 0.01, 1], outputRange: [0, 0.9, 0] }),
    transform: [{ scale: v.flash.interpolate({ inputRange: [0, 1], outputRange: [1, 30] }) }],
  };

  const letterStyle = (l) => ({
    opacity: l,
    transform: [
      { translateY: l.interpolate({ inputRange: [0, 1], outputRange: [nameSize * 0.4, 0] }) },
      { scale: l.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) },
    ],
  });

  const tagStyle = {
    opacity: v.tag.interpolate({ inputRange: [0, 1], outputRange: [0, 0.88] }),
    transform: [
      { translateY: v.tag.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) },
      { scaleX: v.tag.interpolate({ inputRange: [0, 1], outputRange: [1.15, 1] }) },
    ],
  };

  const glowSvg = useMemo(
    () => (
      <Svg width={glowSize} height={glowSize}>
        <Defs>
          <RadialGradient id="glowGrad" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor="#9466F3" stopOpacity="0.45" />
            <Stop offset="0.5" stopColor="#3D8FFA" stopOpacity="0.18" />
            <Stop offset="1" stopColor="#000000" stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Rect width={glowSize} height={glowSize} fill="url(#glowGrad)" />
      </Svg>
    ),
    [glowSize]
  );

  return (
    <Animated.View
      style={[styles.root, { opacity: v.exit }]}
      pointerEvents={autoHide ? 'auto' : 'none'}
      accessible
      accessibilityLabel="Meetly"
    >
      <View style={styles.wrap}>
        {/* Logo */}
        <View style={{ width: markW, height: markH }}>
          {/* Halo */}
          <Animated.View
            pointerEvents="none"
            style={[
              styles.abs,
              {
                width: glowSize,
                height: glowSize,
                left: (markW - glowSize) / 2,
                top: (markH - glowSize) / 2,
              },
              glowStyle,
            ]}
          >
            {glowSvg}
          </Animated.View>

          <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ scale: popScale }] }]}>
            <Animated.View style={[StyleSheet.absoluteFill, wingStyle(-1)]}>
              <Wing side="left" size={markW} height={markH} />
            </Animated.View>
            <Animated.View style={[StyleSheet.absoluteFill, wingStyle(1)]}>
              <Wing side="right" size={markW} height={markH} />
            </Animated.View>

            {/* Tracé du U + reflet */}
            <Svg
              style={StyleSheet.absoluteFill}
              width={markW}
              height={markH}
              viewBox={`0 0 ${VB_W} ${VB_H}`}
            >
              <Defs>
                <ClipPath id="clipShape">
                  <Path d={SHAPE} />
                </ClipPath>
                <LinearGradient id="shineGrad" x1="0" y1="0" x2="1" y2="0">
                  <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0" />
                  <Stop offset="0.5" stopColor="#FFFFFF" stopOpacity="0.55" />
                  <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
                </LinearGradient>
              </Defs>
              <AnimatedPath
                d={U_PATH}
                fill="none"
                stroke="#000000"
                strokeWidth={10.5}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray={`${U_LENGTH} ${U_LENGTH}`}
                strokeDashoffset={v.draw}
              />
              <G clipPath="url(#clipShape)">
                <G transform="skewX(-20)">
                  <AnimatedRect x={v.shine} y={-30} width={50} height={240} fill="url(#shineGrad)" />
                </G>
              </G>
            </Svg>
          </Animated.View>

          {/* Flash à la jonction */}
          <Animated.View
            pointerEvents="none"
            style={[styles.flash, { left: markW / 2 - 2, top: markH / 2 - 2 }, flashStyle]}
          />
        </View>

        {/* Nom */}
        <View style={[styles.nameRow, { marginTop: Math.min(4.2 * vmin, 26) }]}>
          {LETTERS.map((ch, i) => (
            <Animated.Text
              key={i}
              allowFontScaling={false}
              style={[
                styles.letter,
                {
                  fontFamily: fontBold,
                  fontSize: nameSize,
                  lineHeight: nameSize * 1.1,
                  letterSpacing: nameSize * 0.04,
                },
                letterStyle(v.letters[i]),
              ]}
            >
              {ch}
            </Animated.Text>
          ))}
        </View>

        {/* Slogan */}
        <Animated.Text
          allowFontScaling={false}
          style={[
            styles.tagline,
            { fontFamily: fontRegular, fontSize: tagSize, marginTop: Math.min(3.6 * vmin, 22) },
            tagStyle,
          ]}
        >
          {tagline}
        </Animated.Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 9999,
    elevation: 9999,
  },
  wrap: { alignItems: 'center' },
  abs: { position: 'absolute' },
  flash: {
    position: 'absolute',
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#FFFFFF',
  },
  nameRow: { flexDirection: 'row' },
  letter: { color: '#FFFFFF' },
  tagline: { color: '#FFFFFF', textAlign: 'center' },
});
