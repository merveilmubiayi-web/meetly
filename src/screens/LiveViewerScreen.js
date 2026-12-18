import { useEffect } from 'react';
import { View } from 'react-native';

// Point d'entrée des spectateurs (ActiveLivesBar, liens /live/:room) :
// on ouvre directement le panneau de live, plus d'écran intermédiaire "Rejoindre".
export default function LiveViewerScreen({ route, navigation }) {
  const room = route.params?.room;
  useEffect(() => {
    navigation.replace('LiveRoomScreen', { room, callSessionId: route.params?.callSessionId || null, isHost: false });
  }, [navigation, room]);
  return <View style={{ flex: 1, backgroundColor: '#000' }} />;
}
