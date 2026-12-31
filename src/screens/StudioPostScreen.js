import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { Image, SafeAreaView, StatusBar, StyleSheet, View, Platform } from 'react-native';
import { useI18nAlert } from '../i18n/useI18nAlert';
import { I18nText as Text, I18nTextInput as TextInput, I18nTouchableOpacity as TouchableOpacity } from "../components/I18nText";
import GlassIconBadge from '../components/GlassIconBadge';
import { useThemeStyles } from '../constants/themeStyles';
import { supabase } from '../lib/supabase';
import { uploadPrivateMedia } from '../services/privateMedia';
import { emitPostPublishEvent } from '../utils/postPublishEvents';
import RetentionNotice from '../components/RetentionNotice';

export default function StudioPostScreen({ navigation, route }) {
  const localizedAlert = useI18nAlert();
  const themeStyles = useThemeStyles();
  const [caption, setCaption] = useState('');
  const [selectedImage, setSelectedImage] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [contentType, setContentType] = useState(route.params?.type || null);
  const isStory = contentType === 'story';
  const isVideo = contentType === 'video';

  const selectType = async (type) => {
    if (type === 'live') {
      navigation.navigate('LiveStreamScreen');
      return;
    }
    setContentType(type);
  };

  const pickImage = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      localizedAlert('Permission requise', 'Autorise l’accès à la galerie pour publier une image.');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: isVideo ? ['videos'] : ['images'],
      // Regular posts go straight to publishing; preserve the existing story edit flow.
      allowsEditing: isStory,
      aspect: [4, 3],
      quality: 0.8,
    });

    if (!result.canceled && result.assets?.[0]?.uri) {
      setSelectedImage(result.assets[0]);
    }
  };

  const uploadMediaToTigris = async (asset, onProgress) => {
    const suppliedName = typeof asset.fileName === 'string' ? asset.fileName : '';
    const fallbackExtension = isVideo ? 'mp4' : 'jpg';
    const fileName = suppliedName || `${isStory ? 'story' : isVideo ? 'video' : 'post'}_${Date.now()}.${fallbackExtension}`;
    // Preserve the picker-reported MIME type (including MOV/QuickTime) instead
    // of labelling every selected video as MP4 regardless of its real format.
    return uploadPrivateMedia(asset.uri, {
      fileName,
      mimeType: asset.mimeType || undefined,
      onProgress,
    });
  };

  const handlePublish = async () => {
    if (!contentType || (!isStory && !caption.trim() && !selectedImage) || ((isStory || isVideo) && !selectedImage)) {
      localizedAlert('Contenu manquant', 'Ajoute un texte ou une image/vidéo avant de publier.');
      return;
    }

    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) {
      localizedAlert('Connexion', sessionError.message);
      return;
    }
    const user = sessionData.session?.user;
    if (!user) {
      localizedAlert('Connexion requise', 'Tu dois être connecté pour publier.');
      return;
    }

    try {
      setUploading(true);
      emitPostPublishEvent({ type: 'started', progress: 1 });
      navigation.popTo('HomeScreen');
      let uploadedMedia = null;
      if (selectedImage) {
        uploadedMedia = await uploadMediaToTigris(selectedImage, (progress) => {
          emitPostPublishEvent({ type: 'progress', progress });
        });
      }
      emitPostPublishEvent({ type: 'progress', progress: 98 });
      // Persist only the durable Tigris object key, never an expiring signed URL.
      const mediaReference = uploadedMedia ? `tigris://${uploadedMedia.key}` : null;

      if (isStory) {
        const { error } = await supabase.from('stories').insert({
          author_id: user.id,
          media_url: mediaReference,
          media_asset_id: uploadedMedia?.mediaAssetId || null,
          media_type: isVideo ? 'video' : 'image',
          caption: caption.trim(),
          visibility: 'PUBLIC',
          expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        });
        if (error) throw error;
      } else {
        const { data: post, error: postError } = await supabase
          .from('posts')
          .insert({
            author_id: user.id,
            text: caption.trim(),
            visibility: 'PUBLIC',
          })
          .select('id')
          .single();
        if (postError) throw postError;

        if (uploadedMedia) {
          const { error: mediaError } = await supabase.from('post_media').insert({
            post_id: post.id,
            url: mediaReference,
            media_asset_id: uploadedMedia.mediaAssetId,
            media_type: isVideo ? 'video' : 'image',
            position: 0,
          });
          if (mediaError) {
            await supabase.from('posts').delete().eq('id', post.id);
            throw mediaError;
          }
        }
      }

      emitPostPublishEvent({ type: 'completed', progress: 100 });
    } catch (error) {
      console.error('Erreur publication:', error);
      emitPostPublishEvent({ type: 'failed', message: error?.message || 'Le téléversement Tigris ou la publication a échoué.' });
    } finally {
      setUploading(false);
    }
  };

  return (
    <SafeAreaView style={[styles.container]}>
      <StatusBar barStyle={themeStyles.statusBar} backgroundColor="#0e101a" />
      <RetentionNotice posts />
      
      <View style={[styles.header]}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Text style={[styles.backIcon, themeStyles.text]}>‹</Text>
        </TouchableOpacity>
        <Text style={[styles.headerTitle, themeStyles.text]}>{isStory ? 'Créer une story' : contentType ? 'Créer une publication' : 'Nouveau contenu'}</Text>
        <View style={{ width: 24 }} />
      </View>

      {!contentType ? (
        <View style={[styles.card]}>
          <Text style={[styles.label, themeStyles.text]}>Choisir le type</Text>
          {[['image', '▧', 'Image'], ['text', 'T', 'Texte'], ['video', '▶', 'Vidéo'], ['story', '○', 'Story'], ['live', '●', 'Live']].map(([type, icon, label]) => (
            <TouchableOpacity key={type} style={styles.optionButton} onPress={() => selectType(type)}>
              <GlassIconBadge icon={icon} size={34} /><Text style={[styles.optionText, themeStyles.text]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : <View style={[styles.card]}>
        <Text style={[styles.label, themeStyles.text]}>{isStory ? 'Image de la story' : isVideo ? 'Vidéo' : 'Légende'}</Text>
        <TextInput
          style={[styles.input]}
          placeholder={isVideo ? 'Légende de la vidéo...' : isStory ? 'Ajoute une légende (optionnel)...' : 'Exprime ton moment...'}
          placeholderTextColor={themeStyles.theme.textSecondary}
          value={caption}
          onChangeText={setCaption}
          multiline
          maxLength={220}
        />
        
        {contentType !== 'text' || selectedImage ? (
          <TouchableOpacity style={styles.uploadButton} onPress={pickImage}>
            <Text style={styles.uploadButtonText}>
              {selectedImage
                ? (isVideo ? 'Changer la vidéo' : 'Changer l’image')
                : (isVideo ? 'Sélectionner une vidéo' : 'Ajouter une image')}
            </Text>
          </TouchableOpacity>
        ) : null}

        {selectedImage ? (
          <View style={styles.previewContainer}>
            {isVideo ? (
              <View style={styles.videoPreviewBox}>
                <Text style={styles.videoIcon}>▶</Text>
                <Text style={styles.videoSelectedText}>Vidéo sélectionnée</Text>
              </View>
            ) : (
              <Image source={{ uri: selectedImage.uri }} style={styles.previewImage} />
            )}
            <TouchableOpacity style={styles.removeMediaButton} onPress={() => setSelectedImage(null)}>
              <Text style={styles.removeMediaText}>✕ Retirer</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        <TouchableOpacity style={styles.publishButton} onPress={handlePublish} disabled={uploading}>
          <Text style={styles.publishButtonText} translate={false}>{uploading ? 'Publication en cours...' : isStory ? 'Publier la story' : 'Publier'}</Text>
        </TouchableOpacity>
      </View>}
    </SafeAreaView>
  );
}

const gradient = 'linear-gradient(90deg, #6d5cf6, #a855f7)';
const gradientStyle = Platform.select({ web: { backgroundImage: gradient }, default: { experimental_backgroundImage: gradient } });

const baseStyles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0d1224' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.05)' },
  backIcon: { color: '#fff', fontSize: 20 },
  headerTitle: { color: '#fff', fontWeight: '700', fontSize: 16 },
  card: { margin: 16, backgroundColor: '#171d33', borderRadius: 16, padding: 16 },
  label: { color: '#f0f0f2', fontWeight: '700', marginBottom: 8 },
  input: { minHeight: 120, backgroundColor: '#0d1224', borderRadius: 12, color: '#fff', padding: 12, textAlignVertical: 'top' },
  helper: { color: '#9aa0b4', marginTop: 10, lineHeight: 18 },
  uploadButton: { marginTop: 12, backgroundColor: '#171d33', borderWidth: 1, borderColor: '#7c5ce8', borderRadius: 12, paddingVertical: 10, alignItems: 'center' },
  uploadButtonText: { color: '#fff', fontWeight: '700' },
  previewContainer: { position: 'relative', marginTop: 12 },
  previewImage: { width: '100%', height: 180, borderRadius: 12 },
  videoPreviewBox: { width: '100%', height: 140, borderRadius: 12, backgroundColor: '#222a45', justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  videoIcon: { fontSize: 32, color: '#7c5ce8', marginBottom: 6 },
  videoSelectedText: { color: '#fff', fontWeight: '600', fontSize: 13 },
  removeMediaButton: { position: 'absolute', top: 8, right: 8, backgroundColor: 'rgba(0,0,0,0.7)', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
  removeMediaText: { color: '#ef4444', fontWeight: '700', fontSize: 12 },
  publishButton: { marginTop: 16, backgroundColor: '#000000', borderWidth: 1, borderColor: '#ffffff', borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  publishButtonText: { color: '#fff', fontWeight: '700' },
  optionButton: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#0d1224', borderRadius: 12, padding: 16, marginTop: 10 },
  optionText: { color: '#fff', fontWeight: '700', marginLeft: 12, fontSize: 16 },
});

// Habillage de la refonte : seules les propriétés listées changent.
const overrides = StyleSheet.create({
  container: { backgroundColor: '#0e101a' },
  header: { backgroundColor: '#0e101a', borderBottomColor: '#1f2333' },
  backIcon: { color: '#fff', fontSize: 34 },
  headerTitle: { color: '#fff', fontSize: 20, fontWeight: '800' },
  card: { borderRadius: 18, borderWidth: 1, borderColor: '#262b3f', backgroundColor: '#161927', padding: 16 },
  label: { color: '#fff', fontWeight: '800', fontSize: 16 },
  input: { color: '#fff', borderRadius: 12, borderWidth: 1, borderColor: '#2a2f44', backgroundColor: '#0e101a', outlineStyle: 'none' },
  optionButton: { borderRadius: 14, borderWidth: 1, borderColor: '#2a2f44', backgroundColor: '#1b1f30' },
  optionText: { color: '#fff', fontWeight: '700' },
  uploadButton: { borderRadius: 14, borderWidth: 1, borderStyle: 'dashed', borderColor: '#7c5cf6', backgroundColor: 'transparent' },
  uploadButtonText: { color: '#c4b5fd', fontWeight: '700' },
  publishButton: { ...gradientStyle, minHeight: 52, borderRadius: 14, backgroundColor: '#8b5cf6' },
  publishButtonText: { color: '#fff', fontWeight: '800' },
});
const styles = { ...baseStyles };
Object.keys(overrides).forEach((key) => { styles[key] = StyleSheet.flatten([baseStyles[key], overrides[key]]); });