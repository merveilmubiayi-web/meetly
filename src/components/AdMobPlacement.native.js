import { useEffect, useState } from 'react';
import { Image, Platform, StyleSheet, Text, View } from 'react-native';
import mobileAds, {
  AdsConsent,
  BannerAd,
  BannerAdSize,
  NativeAdView,
  NativeAsset,
  NativeAssetType,
  NativeMediaView,
  useNativeAd,
} from 'react-native-google-mobile-ads';

const ANDROID_BANNER_UNIT_ID = 'ca-app-pub-6324756642814670/7369842525';
const IOS_NATIVE_UNIT_ID = 'ca-app-pub-6324756642814670/4526331966';

let adsInitialization;

async function initializeAdsAfterConsent() {
  if (!adsInitialization) {
    adsInitialization = (async () => {
      const consent = await AdsConsent.gatherConsent();
      if (!consent?.canRequestAds) return false;
      await mobileAds().initialize();
      return true;
    })().catch((error) => {
      console.warn('Meetly AdMob consent/initialization failed:', error);
      adsInitialization = null;
      return false;
    });
  }
  return adsInitialization;
}

function AndroidBanner({ ready }) {
  if (!ready) return null;
  return (
    <View style={styles.bannerContainer}>
      <BannerAd
        unitId={ANDROID_BANNER_UNIT_ID}
        size={BannerAdSize.BANNER}
        onAdFailedToLoad={(error) => console.warn('Meetly AdMob banner failed:', error)}
      />
    </View>
  );
}

function IOSNativeAd({ ready }) {
  const { nativeAd } = useNativeAd({
    adUnitId: IOS_NATIVE_UNIT_ID,
    autoLoad: ready,
  });

  if (!ready || !nativeAd) return null;

  return (
    <NativeAdView nativeAd={nativeAd} style={styles.nativeCard}>
      <Text style={styles.sponsored}>Publicité</Text>
      <View style={styles.nativeHeader}>
        {nativeAd.icon?.url ? (
          <NativeAsset assetType={NativeAssetType.ICON}>
            <Image source={{ uri: nativeAd.icon.url }} style={styles.icon} />
          </NativeAsset>
        ) : null}
        <View style={styles.nativeText}>
          <NativeAsset assetType={NativeAssetType.HEADLINE}>
            <Text style={styles.headline}>{nativeAd.headline}</Text>
          </NativeAsset>
          {nativeAd.advertiser ? (
            <NativeAsset assetType={NativeAssetType.ADVERTISER}>
              <Text style={styles.advertiser}>{nativeAd.advertiser}</Text>
            </NativeAsset>
          ) : null}
        </View>
      </View>
      {nativeAd.body ? (
        <NativeAsset assetType={NativeAssetType.BODY}>
          <Text style={styles.body}>{nativeAd.body}</Text>
        </NativeAsset>
      ) : null}
      <NativeMediaView style={styles.media} />
      {nativeAd.callToAction ? (
        <NativeAsset assetType={NativeAssetType.CALL_TO_ACTION}>
          <View style={styles.cta}>
            <Text style={styles.ctaText}>{nativeAd.callToAction}</Text>
          </View>
        </NativeAsset>
      ) : null}
    </NativeAdView>
  );
}

export default function AdMobPlacement() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    if (Platform.OS === 'web') return undefined;
    initializeAdsAfterConsent().then((allowed) => {
      if (active) setReady(allowed);
    });
    return () => {
      active = false;
    };
  }, []);

  if (Platform.OS === 'android') return <AndroidBanner ready={ready} />;
  if (Platform.OS === 'ios') return <IOSNativeAd ready={ready} />;
  return null;
}

const styles = StyleSheet.create({
  bannerContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 58,
    paddingVertical: 6,
  },
  nativeCard: {
    backgroundColor: '#171a28',
    borderRadius: 16,
    marginHorizontal: 12,
    marginTop: 10,
    marginBottom: 14,
    padding: 14,
  },
  sponsored: {
    color: '#a9aec0',
    fontSize: 11,
    fontWeight: '700',
    marginBottom: 8,
  },
  nativeHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
  },
  icon: {
    width: 42,
    height: 42,
    borderRadius: 8,
  },
  nativeText: {
    flex: 1,
  },
  headline: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
  advertiser: {
    color: '#a9aec0',
    fontSize: 12,
    marginTop: 3,
  },
  body: {
    color: '#e5e7ef',
    fontSize: 13,
    lineHeight: 19,
    marginTop: 10,
  },
  media: {
    aspectRatio: 1.91,
    marginTop: 10,
    width: '100%',
  },
  cta: {
    alignItems: 'center',
    backgroundColor: '#7c5ce8',
    borderRadius: 10,
    marginTop: 10,
    paddingVertical: 11,
  },
  ctaText: {
    color: '#ffffff',
    fontWeight: '700',
  },
});
