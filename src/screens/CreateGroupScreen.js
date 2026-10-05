import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, KeyboardAvoidingView, Platform, ScrollView, StatusBar, StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackIcon } from '../components/icons';
import { I18nText as Text, I18nTextInput as TextInput, I18nTouchableOpacity as TouchableOpacity } from '../components/I18nText';
import { getAvatarUri } from '../constants/assets';
import { useI18n } from '../i18n/I18nContext';
import { useI18nAlert } from '../i18n/useI18nAlert';
import { supabase } from '../lib/supabase';

const PAGE_SIZE = 30;
const MAX_TITLE = 60;
const MAX_SELECTION = 255;

/**
 * Deux modes :
 *  - création  : navigate('CreateGroupScreen')
 *  - ajout     : navigate('CreateGroupScreen', { mode: 'add', conversationId, existingMemberIds })
 * Les membres proposés sont les personnes que je suis ou qui me suivent.
 */
export default function CreateGroupScreen({ navigation, route }) {
  const localizedAlert = useI18nAlert();
  const { tFormat } = useI18n();
  const insets = useSafeAreaInsets();
  const addMode = route?.params?.mode === 'add';
  const conversationId = route?.params?.conversationId;
  const existingIds = useMemo(() => new Set(route?.params?.existingMemberIds || []), [route?.params?.existingMemberIds]);

  const [title, setTitle] = useState('');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState([]);
  const [selected, setSelected] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [saving, setSaving] = useState(false);

  const requestIdRef = useRef(0);
  const rawCountRef = useRef(0);
  const searchRef = useRef('');

  const selectedList = Object.values(selected);
  const selectedCount = selectedList.length;
  const canSubmit = !saving && selectedCount > 0 && (addMode || title.trim().length > 0);

  const load = useCallback(async (reset) => {
    const requestId = ++requestIdRef.current;
    if (reset) { setLoading(true); rawCountRef.current = 0; } else setLoadingMore(true);

    try {
      const { data, error } = await supabase.rpc('get_social_list', {
        p_tab: 'connections',
        p_search: searchRef.current.trim() || null,
        p_limit: PAGE_SIZE,
        p_offset: rawCountRef.current,
      });
      if (requestId !== requestIdRef.current) return;
      if (error) throw error;
      const page = data || [];
      rawCountRef.current += page.length;
      const visible = page.filter((entry) => !existingIds.has(entry.id));
      setItems((prev) => (reset
        ? visible
        : [...prev, ...visible.filter((entry) => !prev.some((existing) => existing.id === entry.id))]));
      setHasMore(page.length === PAGE_SIZE);
    } catch (error) {
      if (requestId === requestIdRef.current) console.error('Erreur chargement des membres :', error);
    } finally {
      if (requestId === requestIdRef.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, [existingIds]);

  useEffect(() => {
    searchRef.current = search;
    const timer = setTimeout(() => load(true), search ? 300 : 0);
    return () => clearTimeout(timer);
  }, [search, load]);

  const toggle = (item) => {
    setSelected((prev) => {
      const next = { ...prev };
      if (next[item.id]) {
        delete next[item.id];
      } else if (Object.keys(next).length < MAX_SELECTION) {
        next[item.id] = { id: item.id, name: item.name || item.username, avatar_url: item.avatar_url };
      }
      return next;
    });
  };

  const submit = async () => {
    if (!canSubmit) return;
    setSaving(true);
    const ids = selectedList.map((entry) => entry.id);

    try {
      if (addMode) {
        const { data, error } = await supabase.rpc('add_group_members', {
          p_conversation_id: conversationId,
          p_user_ids: ids,
        });
        if (error) throw error;
        if (typeof data === 'number' && data < ids.length) {
          localizedAlert('Ajout partiel', tFormat("{count} personne(s) ajoutée(s). Les autres n'ont pas pu être ajoutées.", { count: data }));
        }
        navigation.goBack();
        return;
      }

      const { data, error } = await supabase.rpc('create_group', {
        p_title: title.trim(),
        p_member_ids: ids,
      });
      if (error) throw error;
      const created = Array.isArray(data) ? data[0] : data;
      if (!created?.group_id) throw new Error('Création du groupe impossible.');
      if (created.skipped_count > 0) {
        localizedAlert('Groupe créé', tFormat("{count} personne(s) n'ont pas pu être ajoutées.", { count: created.skipped_count }));
      }
      navigation.replace('GroupChatScreen', { conversationId: created.group_id, title: title.trim() });
    } catch (error) {
      console.error('Erreur groupe :', error);
      localizedAlert('Erreur', error.message || 'Opération impossible.');
    } finally {
      setSaving(false);
    }
  };

  const renderItem = ({ item }) => {
    const checked = Boolean(selected[item.id]);
    return (
      <TouchableOpacity style={styles.row} onPress={() => toggle(item)}>
        <Image source={{ uri: getAvatarUri(item.avatar_url, item.name) }} style={styles.avatar} />
        <View style={styles.rowInfo}>
          <Text style={styles.rowName} numberOfLines={1} translate={false}>{item.name || item.username}</Text>
          <Text style={styles.rowSub} numberOfLines={1} translate={false}>{item.username}</Text>
        </View>
        <View style={[styles.checkbox, checked && styles.checkboxOn]}>
          {checked ? <Text style={styles.checkMark} translate={false}>✓</Text> : null}
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#0a0a0c" />

      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
          <BackIcon size={20} color="#ffffff" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{addMode ? 'Ajouter des membres' : 'Nouveau groupe'}</Text>
        <TouchableOpacity onPress={submit} disabled={!canSubmit} style={styles.headerAction}>
          <Text style={[styles.headerActionText, !canSubmit && styles.headerActionDisabled]}>
            {addMode ? 'Ajouter' : 'Créer'}
          </Text>
        </TouchableOpacity>
      </View>

      {!addMode ? (
        <View style={styles.titleBlock}>
          <TextInput
            style={styles.titleInput}
            value={title}
            onChangeText={setTitle}
            placeholder="Nom du groupe"
            placeholderTextColor="#7b7b89"
            maxLength={MAX_TITLE}
          />
          <Text style={styles.counter} translate={false}>{title.length}/{MAX_TITLE}</Text>
          <Text style={styles.ownerHint}>
            {"👑 Vous serez l'administrateur principal : vous pourrez ajouter ou retirer des membres et nommer d'autres administrateurs."}
          </Text>
        </View>
      ) : null}

      {selectedCount > 0 ? (
        <View style={styles.chipsWrap}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow} keyboardShouldPersistTaps="handled">
            {selectedList.map((entry) => (
              <TouchableOpacity key={entry.id} style={styles.chip} onPress={() => setSelected((prev) => { const next = { ...prev }; delete next[entry.id]; return next; })}>
                <Image source={{ uri: getAvatarUri(entry.avatar_url, entry.name) }} style={styles.chipAvatar} />
                <Text style={styles.chipName} numberOfLines={1} translate={false}>{entry.name}</Text>
                <Text style={styles.chipRemove} translate={false}>✕</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      ) : null}

      <View style={styles.searchWrap}>
        <TextInput
          style={styles.searchInput}
          value={search}
          onChangeText={setSearch}
          placeholder="Rechercher parmi vos abonnés et abonnements"
          placeholderTextColor="#7b7b89"
          autoCapitalize="none"
          autoCorrect={false}
        />
      </View>

      {loading && items.length === 0 ? (
        <View style={styles.centered}><ActivityIndicator color="#a613c4" /></View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          onEndReached={() => { if (!loading && !loadingMore && hasMore) load(false); }}
          onEndReachedThreshold={0.4}
          contentContainerStyle={{ paddingBottom: 100 + insets.bottom }}
          ListFooterComponent={loadingMore ? <ActivityIndicator color="#a613c4" style={styles.footerLoader} /> : null}
          ListEmptyComponent={
            <View style={styles.emptyWrap}>
              <Text style={styles.emptyText}>
                {search.trim()
                  ? 'Aucune personne trouvée.'
                  : 'Suivez des membres (ou laissez-les vous suivre) pour pouvoir les ajouter à un groupe.'}
              </Text>
              {!search.trim() ? (
                <TouchableOpacity style={styles.emptyButton} onPress={() => navigation.navigate('FriendsScreen')}>
                  <Text style={styles.emptyButtonText}>Trouver des membres</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          }
        />
      )}

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[styles.footer, { paddingBottom: 12 + insets.bottom }]}>
        <TouchableOpacity style={[styles.submitButton, !canSubmit && styles.submitDisabled]} onPress={submit} disabled={!canSubmit}>
          {saving
            ? <ActivityIndicator color="#fff" />
            : <Text style={styles.submitText}>
              {tFormat(addMode ? 'Ajouter ({count})' : 'Créer le groupe ({count})', { count: selectedCount })}
            </Text>}
        </TouchableOpacity>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0a0a0c' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.05)' },
  backButton: { padding: 4, width: 56 },
  headerTitle: { color: '#fff', fontSize: 17, fontWeight: '800' },
  headerAction: { width: 56, alignItems: 'flex-end', padding: 4 },
  headerActionText: { color: '#c77be0', fontWeight: '800', fontSize: 14 },
  headerActionDisabled: { color: '#4a4a5a' },
  titleBlock: { paddingHorizontal: 16, paddingTop: 14 },
  titleInput: { backgroundColor: '#141418', color: '#f5f5f7', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  counter: { color: '#6a6a7a', fontSize: 11, textAlign: 'right', marginTop: 4 },
  ownerHint: { color: '#c77be0', fontSize: 12, lineHeight: 17, marginTop: 6 },
  chipsWrap: { paddingTop: 10 },
  chipsRow: { paddingHorizontal: 16, gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#1d1d23', borderRadius: 999, paddingLeft: 4, paddingRight: 10, paddingVertical: 4, maxWidth: 170 },
  chipAvatar: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#0a0a0c' },
  chipName: { color: '#f0f0f2', fontSize: 12, fontWeight: '600', marginLeft: 6, flexShrink: 1 },
  chipRemove: { color: '#9a9aa8', fontSize: 11, marginLeft: 8, fontWeight: '700' },
  searchWrap: { paddingHorizontal: 16, paddingVertical: 12 },
  searchInput: { backgroundColor: '#141418', color: '#f5f5f7', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, fontSize: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10 },
  avatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#141418' },
  rowInfo: { flex: 1, marginLeft: 12 },
  rowName: { color: '#f0f0f2', fontWeight: '700', fontSize: 15 },
  rowSub: { color: '#8a8a9a', fontSize: 12, marginTop: 2 },
  checkbox: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: '#4a4a5a', alignItems: 'center', justifyContent: 'center' },
  checkboxOn: { backgroundColor: '#a613c4', borderColor: '#a613c4' },
  checkMark: { color: '#fff', fontSize: 13, fontWeight: '900' },
  footerLoader: { paddingVertical: 12 },
  emptyWrap: { alignItems: 'center', paddingHorizontal: 28, marginTop: 50 },
  emptyText: { color: '#6a6a7a', fontSize: 14, textAlign: 'center', lineHeight: 20 },
  emptyButton: { marginTop: 16, backgroundColor: '#a613c4', paddingHorizontal: 18, paddingVertical: 10, borderRadius: 12 },
  emptyButtonText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingTop: 10, backgroundColor: '#0a0a0c', borderTopWidth: 1, borderColor: 'rgba(255,255,255,0.05)' },
  submitButton: { backgroundColor: '#a613c4', borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
  submitDisabled: { opacity: 0.4 },
  submitText: { color: '#fff', fontWeight: '800', fontSize: 15 },
});
