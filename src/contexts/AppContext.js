import { AppState } from 'react-native';
import { messagingApi } from '../services/messagingApi';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from './AuthContext';

const AppContext = createContext(null);

async function countUnreadMessagesForUser(userId) {
  if (!userId) return 0;

  try {
    // Les messages sont dans le backend (Neon), pas dans les anciennes tables Supabase.
    const result = await messagingApi.listConversations({ filter: 'unread', limit: 50 });
    return (result.items || []).length;
  } catch {
    return 0;
  }
}

export function AppProvider({ children }) {
  const { user } = useAuth();
  const [unreadCounts, setUnreadCounts] = useState({ messages: 0, notifications: 0 });

  const refreshUnreadCounts = useCallback(async () => {
    if (!user) {
      setUnreadCounts({ messages: 0, notifications: 0 });
      return;
    }

    const [{ count: notifications }, messagesCount] = await Promise.all([
      supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('recipient_id', user.id).is('read_at', null),
      countUnreadMessagesForUser(user.id),
    ]);

    setUnreadCounts({ messages: messagesCount || 0, notifications: notifications || 0 });
  }, [user]);

  useEffect(() => {
    let active = true;
    let notificationChannel;
    let membershipChannel;

    const loadCounts = async () => {
      if (!user) {
        if (active) setUnreadCounts({ messages: 0, notifications: 0 });
        return;
      }

      const [{ count: notifications }, messagesCount] = await Promise.all([
        supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('recipient_id', user.id).is('read_at', null),
        countUnreadMessagesForUser(user.id),
      ]);

      if (active) setUnreadCounts({ messages: messagesCount || 0, notifications: notifications || 0 });
    };

    loadCounts();
    // Les nouveaux messages ne déclenchent aucun événement Supabase : actualisation périodique.
    const timer = setInterval(() => { if (AppState.currentState === 'active') loadCounts(); }, 60_000);
    const appState = AppState.addEventListener('change', (state) => { if (state === 'active') loadCounts(); });
    if (user) {
      notificationChannel = supabase
        .channel(`app-notifications-${user.id}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `recipient_id=eq.${user.id}` }, loadCounts)
        .subscribe();

      membershipChannel = supabase
        .channel(`app-conversations-${user.id}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'conversation_members', filter: `user_id=eq.${user.id}` }, loadCounts)
        .subscribe();
    }
    return () => {
      active = false;
      clearInterval(timer);
      appState.remove();
      if (notificationChannel) supabase.removeChannel(notificationChannel).catch(() => {});
      if (membershipChannel) supabase.removeChannel(membershipChannel).catch(() => {});
    };
  }, [user, refreshUnreadCounts]);

  const value = useMemo(() => ({ currentUser: user, unreadCounts, refreshUnreadCounts }), [refreshUnreadCounts, unreadCounts, user]);
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const context = useContext(AppContext);
  if (!context) throw new Error('useApp must be used inside AppProvider');
  return context;
}
