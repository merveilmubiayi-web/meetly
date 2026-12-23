import { useEffect, useState } from 'react';
import { Image, ScrollView, StyleSheet, View } from 'react-native';
import { I18nText as Text, I18nTouchableOpacity as TouchableOpacity } from "./I18nText";
import { supabase } from '../lib/supabase';
import { resolveMediaReference } from '../services/privateMedia';
import { getAvatarUri } from '../constants/assets';

export default function StoriesBar({ navigation }) {
  const [stories, setStories] = useState([]);
  useEffect(() => {
    let active = true;
    const load = async () => {
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { data, error } = await supabase.from('stories').select('*').gte('created_at', since).order('created_at', { ascending: false });
      if (error) {
        console.error('Chargement des stories impossible :', error.message);
        if (active) setStories([]);
        return;
      }
      const authorIds = [...new Set((data || []).map((story) => story.author_id).filter(Boolean))];
      const { data: profiles, error: profilesError } = authorIds.length
        ? await supabase.from('profiles').select('id, name, avatar_url').in('id', authorIds)
        : { data: [], error: null };
      if (profilesError) console.warn('Profils des stories indisponibles :', profilesError.message);
      const profileById = new Map((profiles || []).map((profile) => [profile.id, profile]));
      const resolved = await Promise.all((data || []).map(async (story) => {
        const author = profileById.get(story.author_id);
        return {
          ...story,
          author_name: author?.name || story.author_name || 'Story',
          resolvedAvatar: await resolveMediaReference(author?.avatar_url || null).catch(() => null),
        };
      }));
      if (active) setStories(resolved);
    };
    load();
    return () => { active = false; };
  }, []);

  return <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.content}>
    <TouchableOpacity style={styles.item} onPress={() => navigation.navigate('StudioPostScreen', { type: 'story' })}><View style={styles.add}><Text style={styles.plus}>+</Text></View><Text style={styles.label}>Ajouter</Text></TouchableOpacity>
    {stories.map((story, index) => <TouchableOpacity key={story.id} style={styles.item} onPress={() => navigation.navigate('StoryViewer', { startIndex: index })}><Image source={{ uri: getAvatarUri(story.resolvedAvatar, story.author_name || 'Story') }} style={styles.avatar} /><Text style={styles.label} numberOfLines={1}>{story.author_name || 'Story'}</Text></TouchableOpacity>)}
  </ScrollView>;
}

const styles = StyleSheet.create({ content: { paddingHorizontal: 16, gap: 14 }, item: { width: 64, alignItems: 'center' }, avatar: { width: 56, height: 56, borderRadius: 28, borderWidth: 2, borderColor: '#7c5ce8' }, add: { width: 56, height: 56, borderRadius: 28, backgroundColor: '#222a45', borderWidth: 2, borderColor: '#7c5ce8', alignItems: 'center', justifyContent: 'center' }, plus: { color: '#fff', fontSize: 26 }, label: { color: '#cfcfd8', fontSize: 11, marginTop: 5 }, });
