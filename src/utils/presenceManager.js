/**
 * Gestionnaire de présence centralisé — niveau production WhatsApp
 * Un seul canal Supabase Realtime pour TOUTE l'app
 * Évite les N canaux presence redondants qui créent des fuites mémoire
 */

import { AppState } from 'react-native';
import { supabase } from '../lib/supabase';
import { useCallback, useSyncExternalStore } from 'react';

const PRESENCE_SHARD_COUNT = 64;
const OFFLINE_PRESENCE = Object.freeze({ online: false, lastSeen: null });

function getPresenceShard(userId) {
  let hash = 2166136261;
  for (let index = 0; index < userId.length; index += 1) {
    hash = Math.imul(hash ^ userId.charCodeAt(index), 16777619);
  }
  return (hash >>> 0) % PRESENCE_SHARD_COUNT;
}

class PresenceManager {
  constructor() {
    this._channels = new Map();
    this._presenceMap = new Map(); // userId → { online, lastSeen }
    this._watchers = new Map();
    this._currentUserId = null;
    this._heartbeatInterval = null;
    this._initialized = false;
    this._lastSeenPersistedAt = 0;
    this._appStateSubscription = null;
  }

  /**
   * Initialise la présence globale — à appeler une seule fois au login
   */
  async initialize(userId) {
    if (!userId || typeof userId !== 'string' || !userId.trim()) {
      this._initialized = false;
      this._currentUserId = null;
      return;
    }

    if (this._initialized && this._currentUserId === userId) return;
    await this._stopChannels();

    this._currentUserId = userId;
    this._lastSeenPersistedAt = 0;
    this._initialized = true;

    const watchedShards = new Set([...this._watchers.keys()].map(getPresenceShard));
    watchedShards.add(getPresenceShard(userId));
    watchedShards.forEach((shard) => this._ensureChannel(shard));

    this._appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        this._trackCurrentUser();
      } else {
        const userId = this._currentUserId;
        this._persistLastSeen(true).finally(() => {
          if (!userId || this._currentUserId !== userId) return;
          const ownChannel = this._channels.get(getPresenceShard(userId));
          ownChannel?.untrack().catch(() => {});
          this._setPresence(userId, { online: false, lastSeen: new Date().toISOString() });
        });
      }
    });
    this._heartbeatInterval = setInterval(() => {
      this._trackCurrentUser();
      this._persistLastSeen(false);
    }, 30_000);
  }

  _ensureChannel(shard) {
    if (!this._initialized || this._channels.has(shard)) return;
    const channel = supabase.channel(`presence-v1-${shard}`, {
      config: { presence: { key: this._currentUserId } },
    });
    this._channels.set(shard, channel);

    channel
      .on('presence', { event: 'sync' }, () => this._syncShard(shard, channel))
      .on('presence', { event: 'join' }, ({ key, newPresences }) => {
        const latest = newPresences[newPresences.length - 1];
        this._setPresence(key, { online: true, lastSeen: latest?.last_seen || new Date().toISOString() });
      })
      .on('presence', { event: 'leave' }, ({ key }) => {
        const remaining = channel.presenceState()[key];
        const latest = remaining?.[remaining.length - 1];
        this._setPresence(key, latest
          ? { online: true, lastSeen: latest.last_seen || new Date().toISOString() }
          : { online: false, lastSeen: new Date().toISOString() });
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED' && shard === getPresenceShard(this._currentUserId)) {
          this._trackCurrentUser();
        }
      });
  }

  _syncShard(shard, channel) {
    for (const userId of this._presenceMap.keys()) {
      if (getPresenceShard(userId) === shard) this._presenceMap.delete(userId);
    }
    const state = channel.presenceState();
    for (const [userId, presences] of Object.entries(state)) {
      const latest = presences[presences.length - 1];
      this._setPresence(userId, { online: true, lastSeen: latest?.last_seen || new Date().toISOString() });
    }
    this._notifyShardWatchers(shard);
  }

  _setPresence(userId, presence) {
    this._presenceMap.set(userId, presence);
    this._notifyUser(userId);
  }

  async _persistLastSeen(force = false) {
    const userId = this._currentUserId;
    if (!userId) return;
    const now = Date.now();
    if (!force && now - this._lastSeenPersistedAt < 5 * 60_000) return;
    const lastSeen = new Date(now).toISOString();
    const { error } = await supabase.from('profiles').update({ last_seen: lastSeen }).eq('id', userId);
    if (!error) this._lastSeenPersistedAt = now;
    else console.warn('Last-seen timestamp could not be saved:', error.message);
  }

  _trackCurrentUser() {
    if (!this._currentUserId || AppState.currentState !== 'active') return;
    const channel = this._channels.get(getPresenceShard(this._currentUserId));
    if (!channel) return;
    const lastSeen = new Date().toISOString();
    channel.track({ user_id: this._currentUserId, last_seen: lastSeen, online: true }).catch(() => {});
    this._setPresence(this._currentUserId, { online: true, lastSeen });
  }

  _notifyUser(userId) {
    const presence = this.getPresence(userId);
    for (const listener of this._watchers.get(userId) || []) listener(presence);
  }

  _notifyShardWatchers(shard) {
    for (const userId of this._watchers.keys()) {
      if (getPresenceShard(userId) === shard) this._notifyUser(userId);
    }
  }

  async _removeChannel(shard) {
    const channel = this._channels.get(shard);
    if (!channel) return;
    this._channels.delete(shard);
    await supabase.removeChannel(channel).catch(() => {});
    for (const userId of this._presenceMap.keys()) {
      if (getPresenceShard(userId) === shard) this._presenceMap.delete(userId);
    }
    this._notifyShardWatchers(shard);
  }

  async _stopChannels() {
    this._appStateSubscription?.remove?.();
    this._appStateSubscription = null;
    if (this._heartbeatInterval) {
      clearInterval(this._heartbeatInterval);
      this._heartbeatInterval = null;
    }
    await Promise.all([...this._channels.keys()].map((shard) => this._removeChannel(shard)));
    this._presenceMap.clear();
    this._notifyShardWatchers(-1);
    this._currentUserId = null;
    this._initialized = false;
  }

  /**
   * Vérifie si un utilisateur est en ligne
   */
  isOnline(userId) {
    if (!userId || typeof userId !== 'string') return false;
    return this._presenceMap.get(userId)?.online === true;
  }

  /**
   * Retourne la dernière vue d'un utilisateur
   */
  getLastSeen(userId) {
    if (!userId || typeof userId !== 'string') return null;
    return this.getPresence(userId).lastSeen;
  }

  getPresence(userId) {
    if (!userId || typeof userId !== 'string') return OFFLINE_PRESENCE;
    return this._presenceMap.get(userId) || OFFLINE_PRESENCE;
  }

  /**
   * Retourne la map complète (pour les listes)
   */
  getPresenceMap() {
    return new Map(this._presenceMap);
  }

  watch(userId, callback) {
    if (!userId || typeof userId !== 'string' || !userId.trim()) return () => {};
    let watchers = this._watchers.get(userId);
    if (!watchers) {
      watchers = new Set();
      this._watchers.set(userId, watchers);
    }
    watchers.add(callback);
    this._ensureChannel(getPresenceShard(userId));
    return () => {
      watchers.delete(callback);
      if (watchers.size) return;
      this._watchers.delete(userId);
      const shard = getPresenceShard(userId);
      if (shard !== getPresenceShard(this._currentUserId) && ![...this._watchers.keys()].some((id) => getPresenceShard(id) === shard)) {
        this._removeChannel(shard);
      }
    };
  }

  async destroy() {
    if (!this._currentUserId) {
      this._presenceMap.clear();
      this._watchers.clear();
      this._initialized = false;
      return;
    }

    await this._persistLastSeen(true);
    const ownChannel = this._channels.get(getPresenceShard(this._currentUserId));
    if (ownChannel) await ownChannel.untrack().catch(() => {});
    await this._stopChannels();
  }
}

export const presenceManager = new PresenceManager();

/**
 * Hook React pour la présence d'un utilisateur spécifique
 */
export function usePresence(userId) {
  const subscribe = useCallback((listener) => presenceManager.watch(userId, listener), [userId]);
  const getSnapshot = useCallback(() => presenceManager.getPresence(userId), [userId]);
  return useSyncExternalStore(subscribe, getSnapshot, () => OFFLINE_PRESENCE);
}

/**
 * Formater la dernière vue en texte lisible
 */
export function formatLastSeen(lastSeen) {
  if (!lastSeen) return '';
  const d = new Date(lastSeen);
  if (isNaN(d.getTime())) return '';
  const diffMs = Math.max(0, Date.now() - d.getTime());
  const diffMins = Math.floor(diffMs / 60000);
  if (diffMins < 1) return "à l'instant";
  if (diffMins < 60) return `il y a ${diffMins} min`;
  const diffH = Math.floor(diffMins / 60);
  if (diffH < 24) return `il y a ${diffH} h`;
  const diffDays = Math.floor(diffH / 24);
  if (diffDays < 31) return `il y a ${diffDays} ${diffDays === 1 ? 'jour' : 'jours'}`;
  return d.toLocaleDateString([], { day: '2-digit', month: 'short', year: d.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined });
}

