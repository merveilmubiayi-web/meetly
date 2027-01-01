import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, SafeAreaView, ScrollView, StatusBar, StyleSheet, View } from 'react-native';
import { useI18nAlert } from '../i18n/useI18nAlert';
import { I18nText as Text, I18nTextInput as TextInput, I18nTouchableOpacity as TouchableOpacity } from "../components/I18nText";
import { supabase } from '../lib/supabase';
import { useThemeStyles } from '../constants/themeStyles';
import { LANGUAGES } from '../constants/languages';
import LanguagePickerModal from '../components/LanguagePickerModal';
import { useI18n } from '../i18n/I18nContext';
import { backendDelete, backendPatch } from '../services/backendApi';

export default function AccountSettingsScreen({ navigation, route }) {
  const localizedAlert = useI18nAlert();
  const themeStyles = useThemeStyles();
  const { t, setLanguage: setAppLanguage } = useI18n();
  const activeSection = route.params?.section || 'email';
  const [email, setEmail] = useState('');
  const [region, setRegion] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingEmail, setSavingEmail] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [algorithmPreferences, setAlgorithmPreferences] = useState({});
  const [notificationSettings, setNotificationSettings] = useState({});
  const [savingRegion, setSavingRegion] = useState(false);
  const [language, setLanguage] = useState('fr');
  const [languageModalVisible, setLanguageModalVisible] = useState(false);
  const [savingLanguage, setSavingLanguage] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);

  useEffect(() => {
    let active = true;
    const loadSettings = async () => {
      const { data: userDataResult } = await supabase.auth.getUser();
      const currentUser = userDataResult.user;
      if (!currentUser) return;
      const { data, error } = await supabase.from('profiles').select('*').eq('id', currentUser.id).maybeSingle();
      if (!active) return;
      if (error) console.warn('Account settings load failed:', error.message);
      const profile = data || {};
      setEmail(currentUser.email || '');
      setRegion(profile.region || '');
      setLanguage(profile.language || 'fr');
      setAlgorithmPreferences(profile.algorithm_preferences || {
        boostFriends: true,
        showNewPostsFirst: true,
        reduceSponsored: false,
      });
      setNotificationSettings(profile.notification_settings || {
        likes: true,
        comments: true,
        newFollowers: true,
        liveFriends: true,
      });
    };
    loadSettings();
    return () => { active = false; };
  }, []);

  const getCurrentUser = async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw new Error('Utilisateur non connecté.');
    return data.user;
  };

  const reauthenticate = async (password) => {
    const currentUser = await getCurrentUser();
    if (!currentUser.email) throw new Error('Utilisateur non connecté.');
    const { error } = await supabase.auth.signInWithPassword({ email: currentUser.email, password });
    if (error) throw error;
    return currentUser;
  };

  const handleUpdateEmail = async () => {
    if (!email || !email.trim()) {
      localizedAlert('Email requis', 'Saisis une adresse e-mail valide.');
      return;
    }
    const currentUser = await getCurrentUser();
    if (email.trim().toLowerCase() === currentUser.email) {
      localizedAlert('Aucune modification', 'L’adresse e-mail est déjà celle du compte.');
      return;
    }
    if (!currentPassword) {
      localizedAlert('Mot de passe requis', 'Saisis ton mot de passe actuel pour confirmer.');
      return;
    }

    try {
      setSavingEmail(true);
      await reauthenticate(currentPassword);
      const { error } = await supabase.auth.updateUser({ email: email.trim().toLowerCase() });
      if (error) throw error;
      localizedAlert('Email mis à jour', 'Ton adresse e-mail a bien été modifiée.');
      setCurrentPassword('');
    } catch (error) {
      console.error('Erreur mise à jour e-mail :', error);
      localizedAlert('Erreur', error.message || 'Impossible de mettre à jour l’adresse e-mail.');
    } finally {
      setSavingEmail(false);
    }
  };

  const handleUpdatePassword = async () => {
    if (!currentPassword || !newPassword || !confirmPassword) {
      localizedAlert('Champs manquants', 'Remplis tous les champs pour modifier le mot de passe.');
      return;
    }
    if (newPassword.length < 6) {
      localizedAlert('Mot de passe trop court', 'Le mot de passe doit contenir au moins 6 caractères.');
      return;
    }
    if (newPassword !== confirmPassword) {
      localizedAlert('Confirmation incorrecte', 'Les deux mots de passe doivent correspondre.');
      return;
    }

    try {
      setSavingPassword(true);
      await reauthenticate(currentPassword);
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      localizedAlert('Mot de passe mis à jour', 'Ton mot de passe a bien été modifié.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (error) {
      console.error('Erreur mise à jour mot de passe :', error);
      localizedAlert('Erreur', error.message || 'Impossible de mettre à jour le mot de passe.');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleSaveRegion = async () => {
    const currentUser = await getCurrentUser();
    try {
      setSavingRegion(true);
      const { error } = await supabase.from('profiles').upsert({ id: currentUser.id, region: region.trim() }, { onConflict: 'id' });
      if (error) throw error;
      localizedAlert('Région sauvegardée', 'Ta région a bien été mise à jour.');
    } catch (error) {
      console.error('Erreur sauvegarde région :', error);
      localizedAlert('Erreur', 'Impossible de sauvegarder la région.');
    } finally {
      setSavingRegion(false);
    }
  };

  const toggleAlgorithmPreference = async (key) => {
    const currentUser = await getCurrentUser();
    const nextPrefs = { ...algorithmPreferences, [key]: !algorithmPreferences[key] };
    setAlgorithmPreferences(nextPrefs);
    await supabase.from('profiles').upsert({ id: currentUser.id, algorithm_preferences: nextPrefs }, { onConflict: 'id' });
  };

  const toggleNotificationSetting = async (key) => {
    const currentUser = await getCurrentUser();
    const nextSettings = { ...notificationSettings, [key]: !notificationSettings[key] };
    setNotificationSettings(nextSettings);
    await supabase.from('profiles').upsert({ id: currentUser.id, notification_settings: nextSettings }, { onConflict: 'id' });
  };

  const handleDeleteAccount = async () => {
    try {
      setDeletingAccount(true);
      await backendDelete('/account/me');
      await supabase.auth.signOut().catch(() => undefined);
      navigation.reset({ index: 0, routes: [{ name: 'LoginScreen' }] });
    } catch (error) {
      console.error('Account deletion failed:', error);
      localizedAlert('Suppression impossible', error.message || 'Impossible de supprimer le compte pour le moment.');
    } finally {
      setDeletingAccount(false);
      setConfirmDelete(false);
    }
  };

  const handleSelectLanguage = async (code) => {
    setLanguageModalVisible(false);
    if (code === language) return;
    const previous = language;
    setLanguage(code);
    setAppLanguage(code); // traduit l'app tout de suite, sans attendre la sauvegarde
    setSavingLanguage(true);
    try {
      const currentUser = await getCurrentUser();
      await backendPatch('/profiles/me', { language: code });
      const { error } = await supabase.from('profiles').upsert({ id: currentUser.id, language: code }, { onConflict: 'id' });
      if (error) {
        await backendPatch('/profiles/me', { language: previous }).catch(() => undefined);
        throw error;
      }
      if ((previous === 'ar') !== (code === 'ar')) {
        localizedAlert('Redémarrage nécessaire', 'Fermez puis relancez Meetly pour appliquer la direction de l’interface.');
      }
    } catch (error) {
      console.error('Erreur sauvegarde langue :', error);
      setLanguage(previous);
      setAppLanguage(previous);
      localizedAlert('Erreur', 'Impossible d’enregistrer la langue choisie.');
    } finally {
      setSavingLanguage(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safeArea]}>
      <StatusBar barStyle={themeStyles.statusBar} backgroundColor="#0e101a" />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.container}
      >
        <View style={styles.header}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
            <Text style={styles.backIcon}>‹</Text>
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Paramètres du compte</Text>
          <View style={{ width: 28 }} />
        </View>

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
          <View style={styles.tabRow}>
            {[
              { key: 'email', label: t('settings.tabEmail') },
              { key: 'password', label: t('settings.tabPassword') },
              { key: 'algorithm', label: t('settings.tabAlgorithm') },
              { key: 'notifications', label: t('settings.tabNotifications') },
              { key: 'language', label: t('settings.tabLanguage') },
            ].map((tab) => (
              <TouchableOpacity
                key={tab.key}
                style={[styles.tabButton, activeSection === tab.key && styles.activeTabButton]}
                onPress={() => navigation.navigate('AccountSettingsScreen', { section: tab.key })}
              >
                <Text style={[styles.tabButtonText, activeSection === tab.key && styles.activeTabButtonText]}>{tab.label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {activeSection === 'email' && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Email et région</Text>
              <Text style={styles.sectionText}>Modifie ton e-mail et ta localisation pour ton compte Meetly.</Text>
              <Text style={styles.fieldLabel}>Adresse e-mail</Text>
              <TextInput
                style={styles.input}
                placeholder="Nouvel e-mail"
                placeholderTextColor="#9aa0b4"
                value={email}
                autoCapitalize="none"
                keyboardType="email-address"
                onChangeText={setEmail}
              />
              <Text style={styles.fieldLabel}>Mot de passe actuel</Text>
              <TextInput
                style={styles.input}
                placeholder="Mot de passe actuel"
                placeholderTextColor="#9aa0b4"
                secureTextEntry
                value={currentPassword}
                onChangeText={setCurrentPassword}
              />
              <TouchableOpacity style={styles.primaryButton} onPress={handleUpdateEmail} disabled={savingEmail}>
                <Text style={styles.primaryButtonText}>{savingEmail ? 'Enregistrement...' : 'Mettre à jour l’e-mail'}</Text>
              </TouchableOpacity>
              <Text style={styles.fieldLabel}>Région / Pays</Text>
              <TextInput
                style={styles.input}
                placeholder="France, Maroc, Sénégal..."
                placeholderTextColor="#9aa0b4"
                value={region}
                onChangeText={setRegion}
              />
              <TouchableOpacity style={[styles.secondaryButton, styles.marginBottom]} onPress={handleSaveRegion} disabled={savingRegion}>
                <Text style={styles.secondaryButtonText}>{savingRegion ? 'Sauvegarde...' : 'Sauvegarder la région'}</Text>
              </TouchableOpacity>
            </View>
          )}

          {activeSection === 'password' && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Mot de passe</Text>
              <Text style={styles.sectionText}>Change ton mot de passe actuel en toute sécurité.</Text>
              <Text style={styles.fieldLabel}>Mot de passe actuel</Text>
              <TextInput
                style={styles.input}
                placeholder="Mot de passe actuel"
                placeholderTextColor="#9aa0b4"
                secureTextEntry
                value={currentPassword}
                onChangeText={setCurrentPassword}
              />
              <Text style={styles.fieldLabel}>Nouveau mot de passe</Text>
              <TextInput
                style={styles.input}
                placeholder="Nouveau mot de passe"
                placeholderTextColor="#9aa0b4"
                secureTextEntry
                value={newPassword}
                onChangeText={setNewPassword}
              />
              <Text style={styles.fieldLabel}>Confirmer le mot de passe</Text>
              <TextInput
                style={styles.input}
                placeholder="Confirmer le mot de passe"
                placeholderTextColor="#9aa0b4"
                secureTextEntry
                value={confirmPassword}
                onChangeText={setConfirmPassword}
              />
              <TouchableOpacity style={styles.primaryButton} onPress={handleUpdatePassword} disabled={savingPassword}>
                <Text style={styles.primaryButtonText}>{savingPassword ? 'Enregistrement...' : 'Modifier le mot de passe'}</Text>
              </TouchableOpacity>
            </View>
          )}

          {activeSection === 'algorithm' && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Préférences de l’algorithme</Text>
              <Text style={styles.sectionText}>Choisis comment Meetly trie ton flux.</Text>
              {['boostFriends', 'showNewPostsFirst', 'reduceSponsored'].map((key) => (
                <View key={key} style={styles.toggleRow}>
                  <View style={styles.toggleTextGroup}>
                    <Text style={styles.toggleLabel}>
                      {key === 'boostFriends' ? 'Favoriser les amis' : key === 'showNewPostsFirst' ? 'Publications récentes en premier' : 'Réduire les contenus sponsorisés'}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={[styles.toggleButton, algorithmPreferences[key] ? styles.toggleOn : styles.toggleOff]}
                    onPress={() => toggleAlgorithmPreference(key)}
                  >
                    <Text style={styles.toggleButtonText}>{algorithmPreferences[key] ? 'Activé' : 'Désactivé'}</Text>
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          )}

          {activeSection === 'notifications' && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Gestion des notifications</Text>
              <Text style={styles.sectionText}>Active ou désactive les notifications que tu souhaites recevoir.</Text>
              {['likes', 'comments', 'newFollowers', 'liveFriends'].map((key) => (
                <View key={key} style={styles.toggleRow}>
                  <Text style={styles.toggleLabel}>
                    {key === 'likes' ? 'Likes' : key === 'comments' ? 'Commentaires' : key === 'newFollowers' ? 'Nouveaux abonnés' : 'Amis en live'}
                  </Text>
                  <TouchableOpacity
                    style={[styles.toggleButton, notificationSettings[key] ? styles.toggleOn : styles.toggleOff]}
                    onPress={() => toggleNotificationSetting(key)}
                  >
                    <Text style={styles.toggleButtonText}>{notificationSettings[key] ? 'Oui' : 'Non'}</Text>
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          )}
          <View style={[styles.section, styles.dangerSection]}>
            <Text style={styles.sectionTitle}>Supprimer mon compte</Text>
            <Text style={styles.sectionText}>Cette action supprime votre compte, vos données personnelles, vos publications et vos médias. Les écritures comptables peuvent être conservées sous forme anonymisée si la loi l’exige. Cette action est irréversible.</Text>
            {!confirmDelete ? (
              <TouchableOpacity style={styles.dangerButton} onPress={() => setConfirmDelete(true)}>
                <Text style={styles.dangerButtonText}>Demander la suppression du compte</Text>
              </TouchableOpacity>
            ) : (
              <View style={styles.confirmRow}>
                <TouchableOpacity style={styles.secondaryButton} onPress={() => setConfirmDelete(false)} disabled={deletingAccount}>
                  <Text style={styles.secondaryButtonText}>Annuler</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.dangerButton} onPress={handleDeleteAccount} disabled={deletingAccount}>
                  <Text style={styles.dangerButtonText}>{deletingAccount ? 'Suppression...' : 'Confirmer définitivement'}</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
          {activeSection === 'language' && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>{t('settings.languageSectionTitle')}</Text>
              <Text style={styles.sectionText}>{t('settings.languageSectionText')}</Text>
              <TouchableOpacity
                style={styles.languageRow}
                onPress={() => setLanguageModalVisible(true)}
                disabled={savingLanguage}
                accessibilityLabel="Ouvrir la liste des langues"
              >
                <Text style={styles.languageFlag}>{LANGUAGES.find((l) => l.code === language)?.flag || '🌐'}</Text>
                <Text style={styles.languageName}>{LANGUAGES.find((l) => l.code === language)?.name || 'Français'}</Text>
                <Text style={styles.languageChevron}>{savingLanguage ? '...' : '›'}</Text>
              </TouchableOpacity>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      <LanguagePickerModal
        visible={languageModalVisible}
        currentCode={language}
        onSelect={handleSelectLanguage}
        onClose={() => setLanguageModalVisible(false)}
      />
    </SafeAreaView>
  );
}

const gradient = 'linear-gradient(90deg, #6d5cf6, #a855f7)';
const gradientStyle = Platform.select({ web: { backgroundImage: gradient }, default: { experimental_backgroundImage: gradient } });

const baseStyles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#0d1224' },
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 16, borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  backButton: { padding: 6 },
  backIcon: { color: '#fff', fontSize: 20 },
  headerTitle: { color: '#fff', fontWeight: '700', fontSize: 16 },
  content: { paddingHorizontal: 16, paddingBottom: 36 },
  section: { marginTop: 18, backgroundColor: '#171d33', borderRadius: 16, padding: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.05)' },
  sectionTitle: { color: '#fff', fontSize: 15, fontWeight: '700', marginBottom: 8 },
  sectionText: { color: '#9aa0b4', fontSize: 13, lineHeight: 20, marginBottom: 14 },
  fieldLabel: { color: '#c6c6ce', fontSize: 12, marginBottom: 8, fontWeight: '600' },
  input: { backgroundColor: '#0d1224', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, color: '#fff', marginBottom: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  primaryButton: { backgroundColor: '#7c5ce8', borderRadius: 14, paddingVertical: 14, alignItems: 'center', marginTop: 4 },
  primaryButtonText: { color: '#fff', fontWeight: '700' },
  secondaryButton: { backgroundColor: '#222a45', borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
  secondaryButtonText: { color: '#fff', fontWeight: '700' },
  dangerSection: { borderColor: 'rgba(255,90,110,0.35)' },
  dangerButton: { backgroundColor: '#a82c48', borderRadius: 12, paddingVertical: 14, paddingHorizontal: 14, alignItems: 'center', marginTop: 6 },
  dangerButtonText: { color: '#fff', fontWeight: '800', textAlign: 'center' },
  confirmRow: { gap: 10 },
  marginBottom: { marginBottom: 10 },
  tabRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', marginBottom: 18, gap: 8 },
  tabButton: { flex: 1, minWidth: 100, paddingVertical: 12, borderRadius: 14, backgroundColor: '#171d33', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', alignItems: 'center', marginBottom: 8 },
  activeTabButton: { backgroundColor: '#7c5ce8', borderColor: '#5b46c9' },
  tabButtonText: { color: '#fff', fontWeight: '600' },
  activeTabButtonText: { color: '#fff' },
  toggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12, borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.06)' },
  toggleTextGroup: { flex: 1, paddingRight: 12 },
  toggleLabel: { color: '#f0f0f2', fontSize: 14, fontWeight: '600' },
  toggleButton: { minWidth: 88, paddingVertical: 10, paddingHorizontal: 10, borderRadius: 14, alignItems: 'center' },
  toggleOn: { backgroundColor: '#7c5ce8' },
  toggleOff: { backgroundColor: '#222a45' },
  toggleButtonText: { color: '#fff', fontWeight: '700' },
  languageRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#0d1224', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  languageFlag: { fontSize: 24, marginRight: 12 },
  languageName: { color: '#fff', fontSize: 15, fontWeight: '600', flex: 1 },
  languageChevron: { color: '#9aa0b4', fontSize: 20 },
});

// Habillage de la refonte : seules les propriétés listées changent.
const overrides = StyleSheet.create({
  safeArea: { backgroundColor: '#0e101a' },
  container: { backgroundColor: '#0e101a' },
  backIcon: { color: '#fff', fontSize: 34 },
  headerTitle: { color: '#fff', fontSize: 20, fontWeight: '800' },
  section: { borderRadius: 18, borderWidth: 1, borderColor: '#262b3f', backgroundColor: '#161927' },
  sectionTitle: { color: '#fff', fontWeight: '800' },
  sectionText: { color: '#8f95a8' },
  fieldLabel: { color: '#fff', fontWeight: '600' },
  input: { color: '#fff', borderRadius: 12, borderWidth: 1, borderColor: '#2a2f44', backgroundColor: '#0e101a', outlineStyle: 'none' },
  primaryButton: { ...gradientStyle, borderRadius: 12, backgroundColor: '#8b5cf6' },
  secondaryButton: { borderRadius: 12, borderWidth: 1, borderColor: '#2f3550', backgroundColor: '#23273a' },
  tabButton: { borderRadius: 999, backgroundColor: 'transparent', borderColor: '#2a2f44' },
  activeTabButton: { ...gradientStyle, backgroundColor: '#7c5cf6', borderColor: 'transparent' },
  toggleOn: { backgroundColor: '#7c5cf6' },
  toggleOff: { backgroundColor: '#23273a' },
});
const styles = { ...baseStyles };
Object.keys(overrides).forEach((key) => { styles[key] = StyleSheet.flatten([baseStyles[key], overrides[key]]); });