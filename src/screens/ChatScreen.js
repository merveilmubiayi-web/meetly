import * as DocumentPicker from 'expo-document-picker';
import { DOCUMENT_EXTENSIONS, DOCUMENT_TYPES } from '../constants/documentTypes';
import React, { useEffect, useRef, useState } from 'react';
import * as Crypto from 'expo-crypto';
import { FlatList, Image, KeyboardAvoidingView, Modal, Platform, SafeAreaView, StatusBar, StyleSheet, View, Linking } from 'react-native';
import { useI18n } from '../i18n/I18nContext';
import { useI18nAlert } from '../i18n/useI18nAlert';
import { I18nText as Text, I18nTextInput as TextInput, I18nTouchableOpacity as TouchableOpacity } from "../components/I18nText";
import * as ImagePicker from 'expo-image-picker';
import * as Clipboard from 'expo-clipboard';
import Video from 'react-native-video';

import SkeletonLoader from '../components/SkeletonLoader';
import VoiceNotePlayer from '../components/VoiceNotePlayer';
import VoiceRecorderBar from '../components/VoiceRecorderBar';
import TranslatedContent from '../components/TranslatedContent';
import {
  BackIcon,
  PhoneIcon,
  VideoIcon,
  SendIcon,
  PaperclipIcon,
  MicIcon,
  CheckIcon,
  DoubleCheckIcon,
  ClockIcon,
  AlertCircleIcon,
  CameraIcon,
  DocumentIcon,
  PollIcon,
  LocationIcon,
  ZapIcon,
} from '../components/icons';
import { createCall } from '../services/callsApi';
import { messagingApi, connectMessagingSocket } from '../services/messagingApi';
import { getAvatarUri } from '../constants/assets';
import { supabase } from '../lib/supabase';
import { createAudioRecorder } from '../utils/audioRecorder';
import { usePresence, formatLastSeen } from '../utils/presenceManager';
import { uploadPrivateMedia, getPrivateMediaDownloadUrl, resolveMediaReference } from '../services/privateMedia';
import { uniqueChannelName } from '../utils/realtime';
import RetentionNotice from '../components/RetentionNotice';

const formatMessageTime = (dateStr, language) => {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' });
};

const formatMessageDateSeparator = (dateStr, language) => {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '';
  const now = new Date();
  const isToday =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear();

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    d.getDate() === yesterday.getDate() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getFullYear() === yesterday.getFullYear();

  if (isToday) return 'Aujourd’hui';
  if (isYesterday) return 'Hier';
  return d.toLocaleDateString(language, { day: 'numeric', month: 'long', year: d.getFullYear() !== now.getFullYear() ? 'numeric' : undefined });
};

const QUICK_REPLIES = [
  'Je suis en route ! 🚗',
  'D’accord, parfait ! 👍',
  'Rappelle-moi plus tard 📞',
  'Merci beaucoup 🙏',
  'À tout à l’heure ! 👋',
  'Je suis occupé pour le moment ⏳',
];

const makeTempId = (prefix = 'temp') => `${prefix}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
const getIsoNow = () => new Date().toISOString();
const reconcileOptimisticMessage = (messages, temporaryId, serverId, patch = {}) => {
  const existingServerMessage = messages.some((message) => message.id === serverId);
  if (existingServerMessage) {
    return messages
      .filter((message) => message.id !== temporaryId)
      .map((message) => message.id === serverId
        ? { ...messages.find((item) => item.id === temporaryId), ...message, ...patch, id: serverId, status: 'sent' }
        : message);
  }
  return messages.map((message) => message.id === temporaryId
    ? { ...message, ...patch, id: serverId, status: 'sent' }
    : message);
};

export default function ChatScreen({ navigation, route }) {
  const localizedAlert = useI18nAlert();
  const { tText, tFormat, language } = useI18n();
  const { chatId, recipientId } = route.params || {};

  const [messages, setMessages] = useState([]);
  const [inputText, setInputText] = useState('');
  const [loading, setLoading] = useState(true);
  const [recordDuration, setRecordDuration] = useState(0);
  const [isRecordingActive, setIsRecordingActive] = useState(false);
  const [currentPlayingId, setCurrentPlayingId] = useState(null);
  const [currentUser, setCurrentUser] = useState(null);
  const [relationship, setRelationship] = useState({ userId: null, recipientId: null, is_friend: false, outgoing_pending: false, incoming_pending: false });
  const [recipientProfile, setRecipientProfile] = useState(null);
  const [isRecipientTyping, setIsRecipientTyping] = useState(false);
  const [attachModalVisible, setAttachModalVisible] = useState(false);
  const [quickRepliesVisible, setQuickRepliesVisible] = useState(false);
  const [pollModalVisible, setPollModalVisible] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState(['', '']);
  const [selectedMessageAction, setSelectedMessageAction] = useState(null);
  const recipientPresence = usePresence(recipientId);
  const recipientIsOnline = recipientPresence.online;
  const recipientLastSeen = recipientPresence.lastSeen || recipientProfile?.last_seen || recipientProfile?.lastSeen || null;
  const currentRelationship = relationship.userId === currentUser?.id && relationship.recipientId === recipientId
    ? relationship
    : { is_friend: false, outgoing_pending: false, incoming_pending: false };
  const isFriend = Boolean(currentRelationship.is_friend);
  const canSendInitialMessage = Boolean(currentRelationship.outgoing_pending && !loading && messages.length === 0);
  const canSendText = isFriend || canSendInitialMessage;

  const flatListRef = useRef();
  const audioRecorderRef = useRef(null);
  const recordTimerRef = useRef(null);
  const typingTimeoutRef = useRef(null);
  const broadcastChannelRef = useRef(null);
  const lastMarkedReadRef = useRef(null);

  // 1. Charger utilisateur
  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setCurrentUser(data.user || null));
  }, []);

  // Relationship permissions refresh after the recipient accepts the request.
  useEffect(() => {
    if (!currentUser?.id || !recipientId) return undefined;
    let active = true;
    const refreshRelationship = async () => {
      const { data, error } = await supabase.rpc('get_relationship_state', { p_other_user: recipientId });
      if (!active) return;
      if (error) {
        console.warn('Relationship state unavailable:', error.message);
        setRelationship({ userId: currentUser.id, recipientId, is_friend: false, outgoing_pending: false, incoming_pending: false });
        return;
      }
      setRelationship({ userId: currentUser.id, recipientId, ...(data || { is_friend: false, outgoing_pending: false, incoming_pending: false }) });
    };
    refreshRelationship();
    const channel = supabase
      .channel(uniqueChannelName(`chat-relationship-${currentUser.id}-${recipientId}`))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'follows', filter: `follower_id=eq.${currentUser.id}` }, refreshRelationship)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'follows', filter: `following_id=eq.${currentUser.id}` }, refreshRelationship)
      .subscribe();
    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [currentUser, recipientId]);

  // 2. Profil destinataire
  useEffect(() => {
    if (!recipientId) return;
    let active = true;
    supabase
      .from('profiles')
      .select('*')
      .eq('id', recipientId)
      .maybeSingle()
      .then(async ({ data }) => {
        if (!active || !data) return;
        const avatar = await resolveMediaReference(data.avatar_url || null).catch(() => null);
        if (active) setRecipientProfile({ ...data, avatar_url: avatar, photoURL: avatar });
      });
    return () => {
      active = false;
    };
  }, [recipientId]);

  // 3. Realtime typing (presence is managed globally)
  useEffect(() => {
    if (!chatId || !currentUser) return;
    const channel = supabase
      .channel(`chat-events-${chatId}`)
      .on('broadcast', { event: 'typing' }, (payload) => {
        if (payload?.payload?.userId !== currentUser.id) {
          setIsRecipientTyping(true);
          if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
          typingTimeoutRef.current = setTimeout(() => {
            setIsRecipientTyping(false);
          }, 3000);
        }
      })
      .subscribe();

    broadcastChannelRef.current = channel;
    return () => {
      supabase.removeChannel(channel);
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    };
  }, [chatId, currentUser, recipientId]);

  // 4. Appels entrants : gérés globalement par CallAndPushHost (AppNavigator)

  // 5. Charger les messages Neon et écouter les événements Socket.IO
  useEffect(() => {
    if (!chatId || !currentUser?.id) return undefined;
    let active = true;
    let connection = null;

    const loadMessages = async () => {
      try {
        const firstPage = await messagingApi.listMessages(chatId, { limit: 50 });
        let rows = [...(firstPage.items || [])];
        if (firstPage.nextCursor) {
          const secondPage = await messagingApi.listMessages(chatId, {
            limit: 50,
            cursor: firstPage.nextCursor,
          });
          rows = [...rows, ...(secondPage.items || [])];
        }
        rows.reverse();
        const serverMessages = await Promise.all(rows.map(async (msg) => {
          const attachment = msg.attachments?.[0] || null;
          const mimeType = attachment?.mimeType || '';
          const mediaType = mimeType.startsWith('image/') ? 'image'
            : mimeType.startsWith('video/') ? 'video'
            : mimeType.startsWith('audio/') ? 'audio'
            : attachment ? 'file'
            : 'text';
          let mediaUrl = attachment?.storageKey ? `tigris://${attachment.storageKey}` : null;
          if (attachment?.storageKey) {
            try {
              mediaUrl = await getPrivateMediaDownloadUrl(attachment.storageKey);
            } catch (mediaError) {
              console.warn('Aperçu de pièce jointe indisponible :', mediaError?.message || mediaError);
            }
          }
          let pollData = null;
          if (msg.body?.startsWith('{')) {
            try { pollData = JSON.parse(msg.body); } catch { pollData = null; }
          }
          const otherReceipt = (msg.receipts || []).find((receipt) => receipt.userId !== currentUser.id);
          const readAt = otherReceipt?.readAt || null;
          return {
            id: msg.id,
            senderId: msg.senderId,
            mediaType: pollData ? 'poll' : mediaType,
            mediaUrl,
            storageKey: attachment?.storageKey || null,
            fileName: attachment?.fileName || null,
            timestamp: msg.createdAt,
            text: msg.body,
            readAt,
            status: readAt ? 'read' : otherReceipt?.deliveredAt ? 'delivered' : 'sent',
            pollData,
          };
        }));
        if (!active) return;

        setMessages((prev) => {
          const pendingLocals = prev.filter((message) => message.status === 'sending' || message.status === 'failed');
          const serverIds = new Set(serverMessages.map((message) => message.id));
          return [...serverMessages, ...pendingLocals.filter((message) => !serverIds.has(message.id))];
        });
        setLoading(false);

        const lastIncoming = [...serverMessages].reverse().find((message) => message.senderId !== currentUser.id);
        if (lastIncoming && lastIncoming.id !== lastMarkedReadRef.current) {
          lastMarkedReadRef.current = lastIncoming.id;
          messagingApi.markRead(chatId).catch((error) => {
            console.warn('Accusé de lecture non confirmé :', error?.message || error);
          });
        }
        setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 100);
      } catch (error) {
        if (!active) return;
        console.error('Erreur flux messages Neon :', error);
        setLoading(false);
      }
    };

    const refreshIfCurrentConversation = (message) => {
      if (message?.conversationId && message.conversationId !== chatId) return;
      loadMessages();
    };

    loadMessages();
    connectMessagingSocket({
      onError: (error) => console.warn('Socket messagerie :', error?.message || error),
    }).then((connected) => {
      if (!active) {
        connected.disconnect();
        return;
      }
      connection = connected;
      connection.joinConversation(chatId);
      connection.socket.on('message:new', refreshIfCurrentConversation);
      connection.socket.on('message:updated', refreshIfCurrentConversation);
      connection.socket.on('message:receipt', refreshIfCurrentConversation);
    }).catch((error) => {
      console.warn('Connexion temps réel impossible :', error?.message || error);
    });

    return () => {
      active = false;
      connection?.disconnect();
    };
  }, [chatId, currentUser]);

  // 6. Nettoyage enregistrement au démontage
  useEffect(() => {
    return () => {
      if (recordTimerRef.current) clearInterval(recordTimerRef.current);
      if (audioRecorderRef.current) {
        audioRecorderRef.current.cancel().catch(() => {});
      }
    };
  }, []);

  const handleInputChange = (text) => {
    setInputText(text);
    if (broadcastChannelRef.current && currentUser) {
      broadcastChannelRef.current.send({
        type: 'broadcast',
        event: 'typing',
        payload: { userId: currentUser.id },
      });
    }
  };

  const persistAttachmentMessage = async ({ uri, mimeType, fileName, text }) => {
    const uploaded = await uploadPrivateMedia(uri, { fileName, mimeType });
    const message = await messagingApi.sendMessage(chatId, {
      body: (text || '').trim() || 'Pièce jointe',
      clientMessageId: Crypto.randomUUID(),
      mediaAssetId: uploaded.mediaAssetId,
    });
    let mediaUrl = `tigris://${uploaded.key}`;
    try { mediaUrl = await getPrivateMediaDownloadUrl(uploaded.key); } catch {}
    return {
      id: message.id,
      created_at: message.createdAt,
      mediaUrl,
      storageKey: uploaded.key,
      mediaType: uploaded.mimeType.startsWith('image/') ? 'image' : uploaded.mimeType.startsWith('video/') ? 'video' : uploaded.mimeType.startsWith('audio/') ? 'audio' : 'file',
    };
  };

  // ─── ENVOI OPTIMISTE VIA L'API NEON ───
  const sendOptimisticPayload = async ({ text, mediaType = 'text', mediaUrl = null, pollData = null }) => {
    if (!currentUser || !chatId) return;
    const tempId = makeTempId('temp');
    const nowIso = getIsoNow();
    const optimisticMessage = {
      id: tempId, senderId: currentUser.id, mediaType, mediaUrl,
      timestamp: nowIso, text, pollData, readAt: null, status: 'sending',
    };
    setMessages((prev) => [...prev, optimisticMessage]);
    setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 50);

    try {
      const message = await messagingApi.sendMessage(chatId, {
        body: pollData ? JSON.stringify(pollData) : text,
        clientMessageId: Crypto.randomUUID(),
      });
      setMessages((prev) => reconcileOptimisticMessage(prev, tempId, message.id, {
        timestamp: message.createdAt,
      }));
    } catch (error) {
      console.error('Erreur envoi message Neon :', error);
      setMessages((prev) => prev.map((msg) => msg.id === tempId ? { ...msg, status: 'failed' } : msg));
    }
  };

  const handleSendMessage = async () => {
    if (!inputText.trim()) return;
    const text = inputText.trim();
    setInputText('');
    await sendOptimisticPayload({ text, mediaType: 'text' });
  };

  const handleRetryMessage = async (failedMsg) => {
    if (!failedMsg || !currentUser || !chatId) return;
    setMessages((prev) => prev.map((m) => m.id === failedMsg.id ? { ...m, status: 'sending' } : m));
    try {
      let data;
      if (failedMsg.mediaUrl && /^(file|content|blob):/i.test(failedMsg.mediaUrl)) {
        const mimeType = failedMsg.mediaType === 'audio' ? (failedMsg.mimeType || 'audio/mp4')
          : failedMsg.mediaType === 'video' ? 'video/mp4' : 'image/jpeg';
        data = await persistAttachmentMessage({
          uri: failedMsg.mediaUrl,
          mimeType,
          fileName: `retry_${failedMsg.id}.${mimeType === 'audio/mp4' ? 'm4a' : mimeType === 'audio/webm' ? 'webm' : mimeType === 'video/mp4' ? 'mp4' : 'jpg'}`,
          text: failedMsg.text || 'Média',
        });
      } else {
        const result = await messagingApi.sendMessage(chatId, {
          body: failedMsg.text || 'Message',
          clientMessageId: Crypto.randomUUID(),
        });
        data = { id: result.id, created_at: result.createdAt };
      }
      setMessages((prev) => reconcileOptimisticMessage(prev, failedMsg.id, data.id, {
        mediaUrl: data.mediaUrl || failedMsg.mediaUrl,
        storageKey: data.storageKey || null,
        timestamp: data.created_at,
      }));
    } catch (err) {
      console.error('Retry failed:', err);
      setMessages((prev) => prev.map((m) => m.id === failedMsg.id ? { ...m, status: 'failed' } : m));
    }
  };

  // ─── 🎙️ ENREGISTREMENT AUDIO (CROSS-PLATFORM) ───
  const startRecording = async () => {
    if (!chatId || !currentUser) return;

    try {
      const recorder = createAudioRecorder();
      audioRecorderRef.current = recorder;
      await recorder.start();

      setRecordDuration(0);
      setIsRecordingActive(true);

      if (recordTimerRef.current) clearInterval(recordTimerRef.current);
      recordTimerRef.current = setInterval(() => {
        setRecordDuration((prev) => prev + 1);
      }, 1000);
    } catch (error) {
      console.error('Démarrage audio échoué :', error);
      localizedAlert('Microphone', error.message || 'Impossible d’accéder au microphone.');
    }
  };

  const cancelRecording = async () => {
    if (recordTimerRef.current) clearInterval(recordTimerRef.current);
    setIsRecordingActive(false);
    setRecordDuration(0);
    if (audioRecorderRef.current) {
      await audioRecorderRef.current.cancel().catch(() => {});
      audioRecorderRef.current = null;
    }
  };

  const stopAndSendRecording = async () => {
    if (!audioRecorderRef.current) return;
    if (recordTimerRef.current) clearInterval(recordTimerRef.current);
    setIsRecordingActive(false);
    try {
      const { uri, duration, mimeType } = await audioRecorderRef.current.stop();
      audioRecorderRef.current = null;
      if (!uri || duration < 0.8) return;
      const tempId = makeTempId('temp_voice');
      setMessages((prev) => [...prev, {
        id: tempId, senderId: currentUser.id, mediaType: 'audio', mediaUrl: uri,
        timestamp: getIsoNow(), text: 'Note vocale', readAt: null, status: 'sending', mimeType,
      }]);
      const data = await persistAttachmentMessage({
        uri,
        mimeType,
        fileName: `voice_${chatId}_${Date.now()}.${mimeType === 'audio/webm' ? 'webm' : 'm4a'}`,
        text: 'Note vocale',
      });
      setMessages((prev) => reconcileOptimisticMessage(prev, tempId, data.id, {
        mediaUrl: data.mediaUrl,
        storageKey: data.storageKey,
        timestamp: data.created_at,
      }));
    } catch (error) {
      console.error('Erreur envoi note vocale :', error);
      setMessages((prev) => prev.map((m) => m.id.startsWith('temp_voice_') ? { ...m, status: 'failed' } : m));
    }
  };

  // ─── 📎 GESTION DES PIÈCES JOINTES ENRICHIES ───
  const handlePickMedia = async (type = 'gallery') => {
    setAttachModalVisible(false);
    if (!chatId || !currentUser) return;
    try {
      let result;
      if (type === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          localizedAlert('Permission requise', 'L’accès à la caméra est nécessaire.');
          return;
        }
        result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images', 'videos'], allowsEditing: false, quality: 0.8 });
      } else {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          localizedAlert('Permission requise', 'L’accès à la galerie est nécessaire.');
          return;
        }
        result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], allowsEditing: false, quality: 0.8 });
      }
      if (result.canceled || !result.assets?.length) return;
      const asset = result.assets[0];
      if (!asset.uri) return;
      const isVideo = asset.type === 'video' || /\.(mp4|mov|webm)$/i.test(asset.uri);
      const mimeType = isVideo ? 'video/mp4' : 'image/jpeg';
      const tempId = `temp_media_${Date.now()}`;
      const label = isVideo ? 'Vidéo' : 'Photo';
      setMessages((prev) => [...prev, {
        id: tempId, senderId: currentUser.id, mediaType: isVideo ? 'video' : 'image',
        mediaUrl: asset.uri, timestamp: getIsoNow(), text: label, readAt: null, status: 'sending',
      }]);
      const data = await persistAttachmentMessage({
        uri: asset.uri,
        mimeType,
        fileName: `chat_media_${Date.now()}.${isVideo ? 'mp4' : 'jpg'}`,
        text: label,
      });
      setMessages((prev) => reconcileOptimisticMessage(prev, tempId, data.id, {
        mediaUrl: data.mediaUrl,
        timestamp: data.created_at,
      }));
    } catch (error) {
      console.error('Erreur média :', error);
      localizedAlert('Envoi du média', error?.message || 'Le média n’a pas pu être envoyé.');
      setMessages((prev) => prev.map((m) => m.id.startsWith('temp_media_') ? { ...m, status: 'failed' } : m));
    }
  };

  // 📄 Partage de document
  const handlePickDocument = async () => {
    setAttachModalVisible(false);
    if (!currentUser || !chatId) return;
    const tempId = `temp_file_${Date.now()}`;
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: DOCUMENT_TYPES, copyToCacheDirectory: true });
      if (result.canceled || !result.assets?.length) return;
      const asset = result.assets[0];
      const fileName = asset.name || 'document';
      setMessages((prev) => [...prev, {
        id: tempId, senderId: currentUser.id, mediaType: 'file', fileName,
        mediaUrl: asset.uri, timestamp: getIsoNow(), text: fileName, readAt: null, status: 'sending',
      }]);
      const extension = fileName.split('.').pop().toLowerCase();
      const data = await persistAttachmentMessage({
        uri: asset.uri,
        mimeType: DOCUMENT_EXTENSIONS[extension] || asset.mimeType,
        fileName,
        text: fileName,
      });
      setMessages((prev) => reconcileOptimisticMessage(prev, tempId, data.id, {
        mediaUrl: data.mediaUrl,
        storageKey: data.storageKey,
        timestamp: data.created_at,
      }));
    } catch (error) {
      console.error('Erreur document :', error);
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      localizedAlert('Documents', error?.message || 'Le document n’a pas pu être envoyé.');
    }
  };

  const openDocument = async (item) => {
    if (!item.storageKey) return;
    // Sur le web, ouvrir l'onglet avant l'attente évite le bloqueur de fenêtres.
    const tab = Platform.OS === 'web' ? window.open('', '_blank') : null;
    try {
      const url = await getPrivateMediaDownloadUrl(item.storageKey);
      if (tab) tab.location = url;
      else await Linking.openURL(url);
    } catch (error) {
      tab?.close();
      localizedAlert('Documents', error?.message || 'Impossible d’ouvrir le document.');
    }
  };

  // 📍 Partage de localisation GPS
  const handleShareLocation = async () => {
    setAttachModalVisible(false);
    await sendOptimisticPayload({
      text: '📍 Position actuelle partagée\nhttps://maps.google.com/?q=-4.4419,15.2663',
      mediaType: 'location',
      mediaUrl: 'https://maps.google.com/?q=-4.4419,15.2663',
    });
  };

  // ⚡ Envoi de réponse rapide
  const handleSendQuickReply = async (replyText) => {
    setQuickRepliesVisible(false);
    await sendOptimisticPayload({ text: replyText, mediaType: 'text' });
  };

  // 📊 Création de sondage
  const handleCreatePoll = async () => {
    if (!pollQuestion.trim() || pollOptions.filter((o) => o.trim()).length < 2) {
      localizedAlert('Sondage incomplet', 'Renseigne une question et au moins 2 options.');
      return;
    }
    const cleanOptions = pollOptions.filter((o) => o.trim()).map((text, index) => ({
      id: `opt_${index}`,
      text: text.trim(),
      votes: [],
    }));

    const pollData = {
      question: pollQuestion.trim(),
      options: cleanOptions,
      creatorId: currentUser?.id,
    };

    setPollModalVisible(false);
    setPollQuestion('');
    setPollOptions(['', '']);

    await sendOptimisticPayload({
      text: `📊 Sondage : ${pollQuestion.trim()}`,
      mediaType: 'poll',
      pollData,
    });
  };

  const handleVotePoll = async (messageItem, optionId) => {
    if (!currentUser || !messageItem.pollData) return;
    const currentPoll = messageItem.pollData;
    const userId = currentUser.id;

    const updatedOptions = currentPoll.options.map((opt) => {
      const alreadyVoted = opt.votes.includes(userId);
      if (opt.id === optionId) {
        return {
          ...opt,
          votes: alreadyVoted ? opt.votes.filter((id) => id !== userId) : [...opt.votes, userId],
        };
      }
      return {
        ...opt,
        votes: opt.votes.filter((id) => id !== userId),
      };
    });

    const updatedPoll = { ...currentPoll, options: updatedOptions };

    setMessages((prev) =>
      prev.map((m) => (m.id === messageItem.id ? { ...m, pollData: updatedPoll } : m))
    );

    try {
      await messagingApi.votePoll(chatId, messageItem.id, optionId);
    } catch (error) {
      setMessages((prev) =>
        prev.map((message) => (message.id === messageItem.id ? { ...message, pollData: currentPoll } : message))
      );
      localizedAlert('Sondage', error.message || 'Impossible d’enregistrer votre vote.');
    }
  };

  // ─── 📞 APPELS LIVEKIT FLUIDES ET RÉSISTANTS ───
  // ─── 📞 APPELS LIVEKIT — NIVEAU PRODUCTION ───────────────────
  const initiateCall = async (mode /* 'audio' | 'video' */) => {
    if (!chatId || !currentUser?.id || !recipientId) {
      localizedAlert('Appel indisponible', 'La conversation ou le destinataire n’est pas prêt.');
      return;
    }
    try {
      const call = await createCall(recipientId, mode);
      navigation.navigate('LiveCallScreen', {
        room: call.roomName,
        callId: call.id,
        expiresAt: call.expiresAt,
        conversationId: chatId,
        mode,
        autoJoin: false,
        recipientId,
        recipientName: recipientProfile?.displayName || recipientProfile?.name,
        recipientAvatar: recipientProfile?.photoURL || recipientProfile?.avatar_url,
      });
    } catch (error) {
      console.warn('Call startup failed:', error);
      localizedAlert('Appel indisponible', error?.message || 'Impossible de démarrer cet appel.');
    }
  };

  // ─── RENDU DU STATUT DU MESSAGE ───
  const renderMessageStatus = (item) => {
    if (item.status === 'failed') {
      return (
        <TouchableOpacity
          style={styles.failedStatusBtn}
          onPress={() => handleRetryMessage(item)}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <AlertCircleIcon size={14} color="#ef4444" />
          <Text style={styles.retryText}>Réessayer</Text>
        </TouchableOpacity>
      );
    }

    if (item.status === 'sending') {
      return <ClockIcon size={12} color="rgba(255, 255, 255, 0.6)" style={styles.statusIcon} />;
    }

    if (item.status === 'read' || Boolean(item.readAt)) {
      return <DoubleCheckIcon size={15} color="#38bdf8" style={styles.statusIcon} />;
    }

    return <CheckIcon size={14} color="rgba(255, 255, 255, 0.6)" style={styles.statusIcon} />;
  };

  // ─── RENDU D'UN MESSAGE ───
  const renderMessageItem = ({ item, index }) => {
    const isMe = item.senderId === currentUser?.id;
    const mediaType = item.mediaType || 'text';
    const prevMsg = index > 0 ? messages[index - 1] : null;

    const showDateSeparator =
      !prevMsg ||
      formatMessageDateSeparator(item.timestamp, language) !== formatMessageDateSeparator(prevMsg.timestamp, language);

    return (
      <View>
        {showDateSeparator && (
          <View style={styles.dateSeparatorWrapper}>
            <View style={styles.dateSeparatorBadge}>
              <Text style={styles.dateSeparatorText}>
                {formatMessageDateSeparator(item.timestamp, language)}
              </Text>
            </View>
          </View>
        )}

        <View style={[styles.messageRow, isMe ? styles.myRow : styles.theirRow]}>
          {!isMe ? <Image source={{ uri: getAvatarUri(recipientProfile?.photoURL || recipientProfile?.avatar_url, recipientProfile?.name) }} style={styles.bubbleAvatar} /> : null}
          <TouchableOpacity
            activeOpacity={0.9}
            onLongPress={() => setSelectedMessageAction(item)}
            style={[
              styles.bubble,
              isMe ? styles.myBubble : styles.theirBubble,
              isMe && gradientStyle,
              item.status === 'failed' && styles.failedBubbleBorder,
            ]}
          >
            {mediaType === 'audio' ? (
              <VoiceNotePlayer
                uri={item.mediaUrl}
                storageKey={item.storageKey}
                isMe={isMe}
                messageId={item.id}
                currentPlayingId={currentPlayingId}
                onPlayStart={(id) => setCurrentPlayingId(id)}
                onPlayStop={() => setCurrentPlayingId(null)}
              />
            ) : mediaType === 'image' ? (
              <View style={styles.imageWrapper}>
                <Image source={{ uri: item.mediaUrl }} style={styles.imageContent} resizeMode="cover" />
              </View>
            ) : mediaType === 'video' ? (
              <View style={styles.videoWrapper}>
                <Video source={{ uri: item.mediaUrl }} style={styles.videoPlayer} controls resizeMode="contain" paused />
              </View>
            ) : mediaType === 'file' ? (
              <TouchableOpacity onPress={() => openDocument(item)}>
                <Text translate={false} style={{ color: '#ffffff', fontWeight: '700', textDecorationLine: 'underline' }}>📄 {item.fileName || item.text || 'Document'}</Text>
              </TouchableOpacity>
            ) : mediaType === 'poll' && item.pollData ? (
              <View style={styles.pollContainer}>
                <TranslatedContent text={item.pollData.question} contentType="poll" contentId={item.id} textStyle={styles.pollQuestion} showToggle={false} />
                {item.pollData.options.map((opt) => {
                  const hasVoted = opt.votes?.includes(currentUser?.id);
                  const totalVotes = item.pollData.options.reduce((acc, o) => acc + (o.votes?.length || 0), 0);
                  const percent = totalVotes > 0 ? Math.round(((opt.votes?.length || 0) / totalVotes) * 100) : 0;
                  return (
                    <TouchableOpacity
                      key={opt.id}
                      style={[styles.pollOptionBtn, hasVoted && styles.pollOptionBtnActive]}
                      onPress={() => handleVotePoll(item, opt.id)}
                    >
                      <View style={[styles.pollProgressBar, { width: `${percent}%` }]} />
                      <TranslatedContent text={opt.text} contentType="poll" contentId={item.id} textStyle={styles.pollOptionText} showToggle={false} />
                      <Text style={styles.pollOptionCount}>{opt.votes?.length || 0} ({percent}%)</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : (
              item.id ? (
                <TranslatedContent text={item.text || ''} contentType="message" contentId={item.id} textStyle={[styles.messageText, isMe ? styles.myMessageText : styles.theirMessageText]} />
              ) : (
                <Text translate={false} style={[styles.messageText, isMe ? styles.myMessageText : styles.theirMessageText]}>{item.text || ''}</Text>
              )
            )}

            <View style={[styles.metaRow, isMe ? styles.myMetaRow : styles.theirMetaRow]}>
              <Text style={[styles.timeText, isMe ? styles.myTimeText : styles.theirTimeText]}>
                {formatMessageTime(item.timestamp, language)}
              </Text>
              {isMe && renderMessageStatus(item)}
            </View>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#0d1224" />

      {/* ─── HEADER WHATSAPP / META ─── */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
          <BackIcon size={20} color="#ffffff" />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.headerUserPress}
          onPress={() => recipientId && navigation.navigate('ProfileScreen', { userId: recipientId })}
          activeOpacity={0.7}
        >
          <Image
            source={{ uri: getAvatarUri(recipientProfile?.photoURL || recipientProfile?.avatar_url, recipientProfile?.name) }}
            style={styles.headerAvatar}
          />

          <View style={styles.headerInfo}>
            <Text translate={false} style={styles.recipientName} numberOfLines={1}>
              {recipientProfile?.name ||
                (recipientProfile?.username
                  ? `@${recipientProfile.username}`
                  : tFormat('Membre #{id}', { id: recipientId?.substring(0, 5) || 'user' }))}
            </Text>
            <Text
              style={[
                styles.statusText,
                (recipientIsOnline || isRecipientTyping) && styles.statusOnline,
              ]}
              numberOfLines={1}
            >
              {isRecipientTyping
                ? 'En train d’écrire...'
                : recipientIsOnline
                ? 'En ligne'
                : recipientLastSeen
                ? `Était en ligne ${formatLastSeen(recipientLastSeen)}`
                : 'Hors ligne'}
            </Text>
          </View>
        </TouchableOpacity>

        {isFriend ? (
          <View style={styles.headerActions}>
            <TouchableOpacity
              style={styles.callHeaderBtn}
              onPress={() => initiateCall('audio')}
              accessibilityLabel="Appel vocal"
            >
              <PhoneIcon size={20} color="#ffffff" />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.callHeaderBtn}
              onPress={() => initiateCall('video')}
              accessibilityLabel="Appel vidéo"
            >
              <VideoIcon size={21} color="#ffffff" />
            </TouchableOpacity>
          </View>
        ) : null}
      </View>

      <RetentionNotice />

      {/* ─── LISTE DES MESSAGES ─── */}
      {loading ? (
        <View style={styles.centerLoading}>
          <SkeletonLoader style={styles.skeletonSmall} />
          <SkeletonLoader style={styles.skeletonLarge} />
          <SkeletonLoader style={styles.skeletonSmall} />
          <SkeletonLoader style={styles.skeletonLarge} />
        </View>
      ) : (
        <FlatList
          ref={flatListRef}
          data={messages}
          keyExtractor={(item) => item.id}
          renderItem={renderMessageItem}
          contentContainerStyle={styles.messagesList}
          showsVerticalScrollIndicator={false}
          onContentSizeChange={() =>
            messages.length > 0 && flatListRef.current?.scrollToEnd({ animated: true })
          }
        />
      )}

      {/* ─── BARRE DE SAISIE WHATSAPP ─── */}
      <KeyboardAvoidingView
        style={styles.inputKeyboardWrapper}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 10 : 0}
      >
        <View style={styles.inputContainer}>
          {isRecordingActive ? (
            <VoiceRecorderBar
              duration={recordDuration}
              onCancel={cancelRecording}
              onSend={stopAndSendRecording}
            />
          ) : (
            <>
              {isFriend ? (
                <TouchableOpacity style={styles.attachButton} onPress={() => setAttachModalVisible(true)} accessibilityLabel="Pièces jointes">
                  <Text style={styles.plus} translate={false}>＋</Text>
                </TouchableOpacity>
              ) : null}

              <View style={styles.inputBox}>
                <TextInput
                  style={styles.input}
                  placeholder={canSendText ? 'Écrire un message…' : 'Accepte la demande pour répondre'}
                  placeholderTextColor="#8f95a8"
                  value={inputText}
                  onChangeText={handleInputChange}
                  editable={canSendText}
                  multiline
                />
                {isFriend ? (
                  <TouchableOpacity style={styles.micButton} onPress={startRecording} accessibilityLabel="Note vocale">
                    <MicIcon size={20} color="#b8bccd" />
                  </TouchableOpacity>
                ) : null}
              </View>

              <TouchableOpacity
                style={[styles.sendButton, gradientStyle, !(inputText.trim() && canSendText) && styles.sendDisabled]}
                onPress={handleSendMessage}
                disabled={!(inputText.trim() && canSendText)}
                accessibilityLabel="Envoyer"
              >
                <SendIcon size={18} color="#ffffff" />
              </TouchableOpacity>
            </>
          )}
        </View>
      </KeyboardAvoidingView>

      {/* ─── MENU SÉLECTEUR DE PIÈCES JOINTES ENRICHI ─── */}
      <Modal
        visible={attachModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setAttachModalVisible(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setAttachModalVisible(false)}
        >
          <View style={styles.attachSheet}>
            <View style={styles.attachSheetHandle} />
            <Text style={styles.attachSheetTitle}>Partager</Text>

            <View style={styles.attachGrid}>
              <TouchableOpacity style={styles.gridOption} onPress={() => handlePickMedia('camera')}>
                <View style={[styles.gridIconCircle, { backgroundColor: '#7c5ce8' }]}>
                  <CameraIcon size={22} color="#ffffff" />
                </View>
                <Text style={styles.gridOptionLabel}>Caméra</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.gridOption} onPress={() => handlePickMedia('gallery')}>
                <View style={[styles.gridIconCircle, { backgroundColor: '#2563eb' }]}>
                  <PaperclipIcon size={22} color="#ffffff" />
                </View>
                <Text style={styles.gridOptionLabel}>Galerie</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.gridOption} onPress={handlePickDocument}>
                <View style={[styles.gridIconCircle, { backgroundColor: '#7c5ce8' }]}>
                  <DocumentIcon size={22} color="#ffffff" />
                </View>
                <Text style={styles.gridOptionLabel}>Document</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.gridOption}
                onPress={() => {
                  setAttachModalVisible(false);
                  setQuickRepliesVisible(true);
                }}
              >
                <View style={[styles.gridIconCircle, { backgroundColor: '#f59e0b' }]}>
                  <ZapIcon size={22} color="#ffffff" />
                </View>
                <Text style={styles.gridOptionLabel}>Réponses</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.gridOption}
                onPress={() => {
                  setAttachModalVisible(false);
                  setPollModalVisible(true);
                }}
              >
                <View style={[styles.gridIconCircle, { backgroundColor: '#10b981' }]}>                  <PollIcon size={22} color="#ffffff" />
                </View>
                <Text style={styles.gridOptionLabel}>Sondage</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.gridOption} onPress={handleShareLocation}>
                <View style={[styles.gridIconCircle, { backgroundColor: '#ef4444' }]}>
                  <LocationIcon size={22} color="#ffffff" />
                </View>
                <Text style={styles.gridOptionLabel}>Position</Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity style={styles.cancelAttachBtn} onPress={() => setAttachModalVisible(false)}>
              <Text style={styles.cancelAttachText}>Annuler</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* ─── MODALE RÉPONSES RAPIDES ─── */}
      <Modal visible={quickRepliesVisible} transparent animationType="slide" onRequestClose={() => setQuickRepliesVisible(false)}>
        <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={() => setQuickRepliesVisible(false)}>
          <View style={styles.attachSheet}>
            <View style={styles.attachSheetHandle} />
            <Text style={styles.attachSheetTitle}>⚡ Réponses rapides</Text>
            {QUICK_REPLIES.map((reply, idx) => (
              <TouchableOpacity key={idx} style={styles.quickReplyRow} onPress={() => handleSendQuickReply(tText(reply))}>
                <Text style={styles.quickReplyText}>{reply}</Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity style={styles.cancelAttachBtn} onPress={() => setQuickRepliesVisible(false)}>
              <Text style={styles.cancelAttachText}>Fermer</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* ─── MODALE CRÉATION DE SONDAGE ─── */}
      <Modal visible={pollModalVisible} transparent animationType="slide" onRequestClose={() => setPollModalVisible(false)}>
        <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={() => setPollModalVisible(false)}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.attachSheet}>
            <View style={styles.attachSheetHandle} />
            <Text style={styles.attachSheetTitle}>📊 Créer un sondage</Text>
            <TextInput
              style={styles.pollInput}
              placeholder="Pose une question..."
              placeholderTextColor="#9aa0b4"
              value={pollQuestion}
              onChangeText={setPollQuestion}
            />
            {pollOptions.map((opt, i) => (
              <TextInput
                key={i}
                style={styles.pollInput}
                placeholder={tFormat('Option {n}', { n: i + 1 })}
                placeholderTextColor="#9aa0b4"
                value={opt}
                onChangeText={(text) => {
                  const copy = [...pollOptions];
                  copy[i] = text;
                  setPollOptions(copy);
                }}
              />
            ))}
            {pollOptions.length < 5 && (
              <TouchableOpacity style={styles.addOptionBtn} onPress={() => setPollOptions([...pollOptions, ''])}>
                <Text style={styles.addOptionText}>+ Ajouter une option</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity style={styles.primaryPollBtn} onPress={handleCreatePoll}>
              <Text style={styles.primaryPollText}>Créer et envoyer</Text>
            </TouchableOpacity>
          </KeyboardAvoidingView>
        </TouchableOpacity>
      </Modal>

      {/* ─── MODALE D'ACTIONS SUR UN MESSAGE ─── */}
      <Modal visible={Boolean(selectedMessageAction)} transparent animationType="fade" onRequestClose={() => setSelectedMessageAction(null)}>
        <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={() => setSelectedMessageAction(null)}>
          <View style={styles.actionMenuSheet}>
            <View style={styles.attachSheetHandle} />
            {selectedMessageAction?.status === 'failed' && (
              <TouchableOpacity
                style={styles.messageActionRow}
                onPress={() => {
                  const target = selectedMessageAction;
                  setSelectedMessageAction(null);
                  handleRetryMessage(target);
                }}
              >
                <AlertCircleIcon size={18} color="#ef4444" />
                <Text style={[styles.messageActionText, { color: '#ef4444' }]}>Réessayer l’envoi</Text>
              </TouchableOpacity>
            )}
            {Boolean(selectedMessageAction?.text) && (
              <TouchableOpacity
                style={styles.messageActionRow}
                onPress={async () => {
                  await Clipboard.setStringAsync(selectedMessageAction.text);
                  setSelectedMessageAction(null);
                  // Copie silencieuse.
                }}
              >
                <Text style={styles.messageActionEmoji}>📋</Text>
                <Text style={styles.messageActionText}>Copier le texte</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={styles.messageActionRow}
              onPress={() => {
                setMessages((prev) => prev.filter((m) => m.id !== selectedMessageAction.id));
                setSelectedMessageAction(null);
              }}
            >
              <Text style={styles.messageActionEmoji}>🗑️</Text>
              <Text style={[styles.messageActionText, { color: '#ff3b30' }]}>Supprimer pour moi</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.cancelAttachBtn} onPress={() => setSelectedMessageAction(null)}>
              <Text style={styles.cancelAttachText}>Fermer</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
}

const gradient = 'linear-gradient(120deg, #5b5bd6, #9b4de0)';
const gradientStyle = Platform.select({ web: { backgroundImage: gradient }, default: { experimental_backgroundImage: gradient } });

const baseStyles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0d1224' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.06)',
    backgroundColor: '#0d1224',
  },
  backButton: { padding: 6 },
  headerUserPress: { flex: 1, flexDirection: 'row', alignItems: 'center', marginLeft: 4 },
  headerAvatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#171d33' },
  headerInfo: { marginLeft: 10, flex: 1 },
  recipientName: { color: '#ffffff', fontWeight: '700', fontSize: 15 },
  statusText: { color: '#9aa0b4', fontSize: 11, fontWeight: '500', marginTop: 1 },
  statusOnline: { color: '#34d399', fontWeight: '600' },
  headerActions: { flexDirection: 'row', alignItems: 'center' },
  callHeaderBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 6,
  },
  centerLoading: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 20 },
  skeletonSmall: { width: '45%', height: 40, borderRadius: 16, backgroundColor: '#171d33', alignSelf: 'flex-start', marginBottom: 12 },
  skeletonLarge: { width: '65%', height: 50, borderRadius: 16, backgroundColor: '#171d33', alignSelf: 'flex-end', marginBottom: 12 },
  messagesList: { paddingHorizontal: 12, paddingVertical: 14 },
  dateSeparatorWrapper: { alignItems: 'center', marginVertical: 12 },
  dateSeparatorBadge: { backgroundColor: 'rgba(255, 255, 255, 0.08)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  dateSeparatorText: { color: '#9aa0b4', fontSize: 11, fontWeight: '600' },
  messageRow: { flexDirection: 'row', marginBottom: 8, width: '100%' },
  myRow: { justifyContent: 'flex-end' },
  theirRow: { justifyContent: 'flex-start' },
  bubble: { maxWidth: '82%', paddingHorizontal: 12, paddingTop: 8, paddingBottom: 6, borderRadius: 16 },
  myBubble: { backgroundColor: '#7c5ce8', borderBottomRightRadius: 4 },
  theirBubble: { backgroundColor: '#171d33', borderBottomLeftRadius: 4, borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.05)' },
  failedBubbleBorder: { borderWidth: 1, borderColor: '#ef4444' },
  messageText: { fontSize: 14.5, lineHeight: 20 },
  myMessageText: { color: '#ffffff' },
  theirMessageText: { color: '#f0f0f2' },
  metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', marginTop: 3 },
  myMetaRow: { alignSelf: 'flex-end' },
  theirMetaRow: { alignSelf: 'flex-start' },
  timeText: { fontSize: 10, marginRight: 3 },
  myTimeText: { color: 'rgba(255, 255, 255, 0.75)' },
  theirTimeText: { color: '#9aa0b4' },
  statusIcon: { marginLeft: 2 },
  failedStatusBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 4,
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  retryText: { color: '#ef4444', fontSize: 10, fontWeight: '700', marginLeft: 3 },
  imageWrapper: { width: 220, height: 160, borderRadius: 12, overflow: 'hidden', backgroundColor: '#000', marginBottom: 4 },
  imageContent: { width: '100%', height: '100%' },
  videoWrapper: { width: 220, height: 160, borderRadius: 12, overflow: 'hidden', backgroundColor: '#000', marginBottom: 4 },
  videoPlayer: { width: '100%', height: '100%' },
  pollContainer: { minWidth: 200, paddingVertical: 4 },
  pollQuestion: { color: '#fff', fontWeight: '700', fontSize: 15, marginBottom: 8 },
  pollOptionBtn: {
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
    marginBottom: 6,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  pollOptionBtnActive: { borderColor: '#34d399', borderWidth: 1 },
  pollProgressBar: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: 'rgba(52, 211, 153, 0.25)' },
  pollOptionText: { color: '#fff', fontSize: 13, fontWeight: '600', zIndex: 1 },
  pollOptionCount: { color: 'rgba(255,255,255,0.7)', fontSize: 11, zIndex: 1 },
  inputKeyboardWrapper: { width: '100%' },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.05)',
    backgroundColor: '#0d1224',
  },
  attachButton: { width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center' },
  input: {
    flex: 1,
    backgroundColor: '#171d33',
    color: '#ffffff',
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: 9,
    marginHorizontal: 8,
    maxHeight: 110,
    fontSize: 14.5,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.06)',
  },
  sendButton: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#7c5ce8', justifyContent: 'center', alignItems: 'center' },
  micButton: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#7c5ce8', justifyContent: 'center', alignItems: 'center' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.65)', justifyContent: 'flex-end' },
  attachSheet: {
    backgroundColor: '#171d33',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: 32,
    borderTopWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  attachSheetHandle: { width: 36, height: 4, borderRadius: 2, backgroundColor: '#2f3858', alignSelf: 'center', marginBottom: 16 },
  attachSheetTitle: { color: '#ffffff', fontSize: 16, fontWeight: '700', marginBottom: 16 },
  attachGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 14 },
  gridOption: { width: '30%', alignItems: 'center', marginBottom: 10 },
  gridIconCircle: { width: 52, height: 52, borderRadius: 26, justifyContent: 'center', alignItems: 'center', marginBottom: 6 },
  gridOptionLabel: { color: '#f0f0f2', fontSize: 12, fontWeight: '600', textAlign: 'center' },
  quickReplyRow: { paddingVertical: 12, borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.04)' },
  quickReplyText: { color: '#ffffff', fontSize: 14, fontWeight: '500' },
  pollInput: { backgroundColor: '#0d1224', color: '#fff', borderRadius: 12, padding: 12, marginBottom: 10, borderWidth: 1, borderColor: 'rgba(255,255,255,0.06)' },
  addOptionBtn: { paddingVertical: 8, alignItems: 'center', marginBottom: 14 },
  addOptionText: { color: '#7c5ce8', fontWeight: '700', fontSize: 13 },
  primaryPollBtn: { backgroundColor: '#7c5ce8', borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  primaryPollText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  cancelAttachBtn: { marginTop: 14, paddingVertical: 12, alignItems: 'center', backgroundColor: '#222a45', borderRadius: 14 },
  cancelAttachText: { color: '#ffffff', fontSize: 14, fontWeight: '700' },
  actionMenuSheet: { backgroundColor: '#171d33', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 32 },
  messageActionRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, borderBottomWidth: 1, borderColor: 'rgba(255, 255, 255, 0.04)' },
  messageActionEmoji: { fontSize: 18, marginRight: 12 },
  messageActionText: { color: '#f0f0f2', fontSize: 15, fontWeight: '600' },
});

// Habillage de la refonte (maquette « Discussion privée »).
const styles = { ...baseStyles, ...StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0e101a' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingVertical: 10, borderBottomWidth: 1, borderColor: '#1f2333' },
  headerAvatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#222a45' },
  recipientName: { color: '#fff', fontSize: 17, fontWeight: '800' },
  statusText: { color: '#8f95a8', fontSize: 12 },
  statusOnline: { color: '#4ade80' },
  callHeaderBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.07)' },
  messageRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginBottom: 10 },
  myRow: { justifyContent: 'flex-end' },
  theirRow: { justifyContent: 'flex-start' },
  bubbleAvatar: { width: 30, height: 30, borderRadius: 15, backgroundColor: '#222a45' },
  bubble: { maxWidth: '80%', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18 },
  myBubble: { backgroundColor: '#7c5cf6', borderBottomRightRadius: 6 },
  theirBubble: { backgroundColor: '#1d2132', borderBottomLeftRadius: 6 },
  inputContainer: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 12, paddingVertical: 10, borderTopWidth: 1, borderColor: '#1f2333', backgroundColor: '#0e101a' },
  attachButton: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  plus: { color: '#b8bccd', fontSize: 26, width: 32, height: 32, lineHeight: 30, textAlign: 'center', borderRadius: 16, borderWidth: 1.5, borderColor: '#6f7691' },
  inputBox: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', borderRadius: 22, borderWidth: 1, borderColor: '#2a2f44', backgroundColor: '#171a28' },
  input: { flex: 1, minWidth: 0, minHeight: 44, maxHeight: 110, color: '#fff', fontSize: 15, paddingHorizontal: 16, paddingVertical: 11, outlineStyle: 'none' },
  micButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  sendButton: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: '#8b5cf6' },
  sendDisabled: { opacity: 0.55 },
}) };