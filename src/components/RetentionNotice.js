import { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import { I18nText as Text } from './I18nText';
import { backendGet } from '../services/backendApi';

/** Affiché seulement quand la suppression est réellement active côté serveur. */
export default function RetentionNotice({ posts }) {
  const [active, setActive] = useState(false);
  useEffect(() => {
    let mounted = true;
    backendGet('/retention/policy').then((p) => mounted && setActive(Boolean(posts ? p?.postsDays : p?.messagesHours))).catch(() => {});
    return () => { mounted = false; };
  }, [posts]);
  if (!active) return null;
  return <Text style={styles.text}>{posts ? 'Les publications sont supprimées après 30 jours.' : 'Les messages et médias sont supprimés après 3 jours.'}</Text>;
}

const styles = StyleSheet.create({ text: { textAlign: 'center', color: '#8f95a8', fontSize: 11, paddingVertical: 4 } });
