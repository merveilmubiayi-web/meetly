import React from 'react';
import { Pressable, SafeAreaView, StatusBar, StyleSheet, Text, View } from 'react-native';
import MeetlyDrawerContent from '../components/MeetlyDrawerContent';
import { BackIcon } from '../components/icons';

export default function MeetlyAccountMenuScreen({ navigation }) {
  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="light-content" backgroundColor="#0a0a0c" />
      <View style={styles.header}>
        <Pressable onPress={() => navigation.goBack()} style={styles.back} accessibilityLabel="Retour">
          <BackIcon size={23} color="#fff" />
        </Pressable>
        <Text style={styles.brand}>MEETLY</Text>
        <View style={styles.back} />
      </View>
      <View style={styles.content}>
        <MeetlyDrawerContent navigation={navigation} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#0a0a0c' },
  header: { height: 56, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.08)' },
  back: { width: 42, height: 42, justifyContent: 'center' },
  brand: { color: '#fff', fontSize: 20, fontWeight: '900', letterSpacing: 1.3 },
  content: { flex: 1, minHeight: 0 },
});
