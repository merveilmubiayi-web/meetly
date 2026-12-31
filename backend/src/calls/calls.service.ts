import {
  BadRequestException, ForbiddenException, Injectable, NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Interval } from '@nestjs/schedule';
import { randomUUID } from 'crypto';
import { DatabaseService } from '../database/database.service';
import { TranslationsService } from '../translations/translations.service';
import { CallsGateway } from './calls.gateway';

@Injectable()
export class CallsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly gateway: CallsGateway,
    private readonly translations: TranslationsService = {
      translateInterface: async (_userId: string, _targetLanguage: string, texts: string[]) => ({ translations: texts }),
    } as TranslationsService,
  ) {}

  private async participant(userId: string, callId: string) {
    const row = await this.db.callParticipant.findUnique({
      where: { callId_userId: { callId, userId } },
      include: { call: true },
    });
    if (!row) throw new NotFoundException('Call not found');
    return row;
  }

  private async assertParticipantsNotBlocked(userId: string, otherUserId: string) {
    const blocked = await this.db.userBlock.findFirst({
      where: {
        OR: [
          { blockerId: userId, blockedId: otherUserId },
          { blockerId: otherUserId, blockedId: userId },
        ],
      },
      select: { blockerId: true },
    });
    if (blocked) throw new ForbiddenException('Calls are unavailable between these users');
  }

  /** Appels reçus, du plus récent au plus ancien. */
  async listHistory(userId: string) {
    return this.db.call.findMany({
      where: { startedById: { not: userId }, participants: { some: { userId } } },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true, type: true, status: true, createdAt: true, startedById: true,
        startedBy: { select: { id: true, displayName: true, username: true, avatarUrl: true } },
      },
    });
  }

  async registerPushToken(userId: string, token: string, platform: string) {
    const validExpoToken = token?.startsWith('ExpoPushToken[') || token?.startsWith('ExponentPushToken[');
    if (!validExpoToken || !token.endsWith(']') || token.length > 512) {
      throw new BadRequestException('Invalid Expo push token');
    }
    const normalizedPlatform = ['ios', 'android'].includes(platform) ? platform : 'unknown';
    return this.db.pushToken.upsert({
      where: { token },
      create: { userId, token, platform: normalizedPlatform },
      update: { userId, platform: normalizedPlatform, updatedAt: new Date() },
      select: { id: true },
    });
  }

  async unregisterPushToken(userId: string, token: string) {
    if (!token || token.length > 512) throw new BadRequestException('Invalid push token');
    await this.db.pushToken.deleteMany({ where: { userId, token } });
    return { success: true };
  }

  private async sendIncomingCallPush(targetUserId: string, call: { id: string; type: 'AUDIO' | 'VIDEO'; startedBy?: { displayName?: string | null } }) {
    try {
      const registrations = await this.db.pushToken.findMany({
        where: { userId: targetUserId },
        select: { token: true },
        take: 50,
      });
      if (!registrations.length) return;
      const title = call.startedBy?.displayName || 'Meetly';
      const originalBody = call.type === 'VIDEO' ? 'Appel vidéo entrant' : 'Appel vocal entrant';
      const recipient = await this.db.user.findUnique({ where: { id: targetUserId }, select: { language: true } });
      let body = originalBody;
      if (recipient?.language && recipient.language !== 'fr') {
        try {
          const localized = await this.translations.translateInterface(targetUserId, recipient.language, [originalBody]);
          body = localized.translations?.[0] || originalBody;
        } catch {
          // Never delay or suppress a call alert because translation is unavailable.
        }
      }
      const messages = registrations.map(({ token }) => ({
        to: token,
        title,
        body,
        sound: 'default',
        priority: 'high',
        ttl: 45,
        channelId: 'calls',
        categoryId: 'incoming_call',
        data: { type: 'call', callId: call.id },
      }));
      for (let offset = 0; offset < messages.length; offset += 100) {
        const response = await fetch('https://exp.host/--/api/v2/push/send', {
          method: 'POST',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify(messages.slice(offset, offset + 100)),
        });
        if (!response.ok) {
          const detail = await response.text().catch(() => '');
          console.warn('Expo call push request failed:', response.status, detail.slice(0, 300));
        }
      }
    } catch (error) {
      // Push is best-effort; the live call state remains authoritative in the database.
      console.warn('Incoming call push could not be sent:', error instanceof Error ? error.message : error);
    }
  }

  async listIncoming(userId: string) {
    return this.db.call.findMany({
      where: {
        status: 'RINGING',
        expiresAt: { gt: new Date() },
        participants: { some: { userId, response: 'PENDING' } },
      },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: {
        id: true, type: true, status: true, roomName: true, expiresAt: true, createdAt: true,
        startedBy: { select: { id: true, displayName: true, username: true, avatarUrl: true } },
      },
    });
  }

  private async assertSupabaseFriends(userId: string, otherUserId: string, supabaseAccessToken?: string) {
    const supabaseUrl = this.config.get<string>('SUPABASE_URL');
    const anonKey = this.config.get<string>('SUPABASE_ANON_KEY');
    if (!supabaseUrl || !anonKey || !supabaseAccessToken) {
      throw new ForbiddenException('A valid Supabase session is required');
    }
    try {
      const authResponse = await fetch(new URL('/auth/v1/user', supabaseUrl), {
        headers: { apikey: anonKey, Authorization: 'Bearer ' + supabaseAccessToken },
      });
      if (!authResponse.ok) throw new Error('Invalid Supabase session');
      const authUser = await authResponse.json() as { id?: string };
      if (authUser.id !== userId) throw new Error('Session identity mismatch');
      const response = await fetch(new URL('/rest/v1/rpc/get_relationship_state', supabaseUrl), {
        method: 'POST',
        headers: {
          apikey: anonKey,
          Authorization: 'Bearer ' + supabaseAccessToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ p_other_user: otherUserId }),
      });
      if (!response.ok) throw new Error('Relationship status could not be verified');
      const state = await response.json() as { is_friend?: boolean };
      if (!state.is_friend) throw new ForbiddenException('Calls are available only between friends');
    } catch (error) {
      if (error instanceof ForbiddenException) throw error;
      throw new ForbiddenException('Could not verify friendship for this call');
    }
  }

  async create(userId: string, targetUserId: string, type: 'AUDIO' | 'VIDEO', supabaseAccessToken?: string) {
    if (userId === targetUserId) throw new BadRequestException('Cannot call yourself');
    const target = await this.db.user.findUnique({ where: { id: targetUserId }, select: { id: true } });
    if (!target) throw new NotFoundException('User not found');
    await this.assertParticipantsNotBlocked(userId, targetUserId);
    await this.assertSupabaseFriends(userId, targetUserId, supabaseAccessToken);

    const id = randomUUID();
    const roomName = `meetly-${id}`;
    const participantIds = [userId, targetUserId].sort();

    // Serialize call creation for both participants. Transaction-scoped advisory
    // locks close the race where concurrent requests both observe no active call.
    const created = await this.db.$transaction(async (tx) => {
      for (const participantId of participantIds) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${participantId}, 0))`;
      }

      // Libérer les appels orphelins (app fermée ou plantée pendant l'appel) :
      // sans cela « déjà en communication » bloque les utilisateurs indéfiniment.
      await tx.call.updateMany({
        where: {
          status: 'ACCEPTED',
          OR: [
            { acceptedAt: { lt: new Date(Date.now() - 60_000) }, participants: { some: { userId } } },
            { acceptedAt: { lt: new Date(Date.now() - 4 * 3_600_000) }, participants: { some: { userId: { in: participantIds } } } },
          ],
        },
        data: { status: 'ENDED', endedAt: new Date() },
      });

      const active = await tx.callParticipant.findFirst({
        where: {
          userId: { in: participantIds },
          call: { status: { in: ['RINGING', 'ACCEPTED'] } },
        },
        select: { callId: true },
      });
      if (active) throw new ForbiddenException('One participant is already in a call');

      return tx.call.create({
        data: {
          id, roomName, type, startedById: userId,
          expiresAt: new Date(Date.now() + 45_000),
          participants: { create: [{ userId }, { userId: targetUserId }] },
        },
        select: {
          id: true, type: true, status: true, roomName: true, expiresAt: true,
          createdAt: true,
          startedBy: { select: { id: true, displayName: true, username: true, avatarUrl: true } },
          participants: { select: { userId: true, response: true } },
        },
      });
    });
    this.gateway.emitToUser(targetUserId, 'call:incoming', created);
    await this.sendIncomingCallPush(targetUserId, created);
    return created;
  }

  async invite(userId: string, callId: string, targetUserId: string) {
    const member = await this.participant(userId, callId);
    if (member.call.startedById !== userId) throw new ForbiddenException('Only the caller can add people');
    if (member.call.type !== 'AUDIO' || member.call.status !== 'ACCEPTED') {
      throw new BadRequestException('People can only be added to an active audio call');
    }
    if (targetUserId === userId) throw new BadRequestException('Cannot invite yourself');
    await this.assertParticipantsNotBlocked(userId, targetUserId);
    const target = await this.db.user.findUnique({ where: { id: targetUserId }, select: { id: true } });
    if (!target) throw new NotFoundException('User not found');
    const existing = await this.db.callParticipant.findUnique({
      where: { callId_userId: { callId, userId: targetUserId } },
      select: { leftAt: true, response: true },
    });
    if (existing && !existing.leftAt) throw new BadRequestException('User is already invited');
    const count = await this.db.callParticipant.count({ where: { callId, leftAt: null } });
    if (count >= 5) throw new BadRequestException('Call is full');
    const invitation = existing
      ? await this.db.callParticipant.update({
          where: { callId_userId: { callId, userId: targetUserId } },
          data: { invitedAt: new Date(), joinedAt: null, leftAt: null, response: 'PENDING' },
        })
      : await this.db.callParticipant.create({ data: { callId, userId: targetUserId, response: 'PENDING' } });
    const call = await this.db.call.findUnique({ where: { id: callId }, select: { id: true, type: true, status: true, roomName: true, startedBy: { select: { id: true, displayName: true, username: true, avatarUrl: true } } } });
    this.gateway.emitToUser(targetUserId, 'call:incoming', { ...call, participants: [invitation] });
    await this.sendIncomingCallPush(targetUserId, { id: callId, type: 'AUDIO', startedBy: call?.startedBy });
    return { success: true, callId, userId: targetUserId };
  }

  async getForParticipant(userId: string, callId: string) {
    const call = await this.db.call.findFirst({
      where: { id: callId, participants: { some: { userId } } },
      select: {
        id: true, type: true, status: true, roomName: true,
        expiresAt: true, createdAt: true, acceptedAt: true, endedAt: true,
        startedBy: { select: { id: true, displayName: true, username: true, avatarUrl: true } },
        participants: { select: { userId: true, response: true, joinedAt: true, leftAt: true } },
      },
    });
    if (!call) throw new NotFoundException('Call not found');
    return call;
  }

  async respond(userId: string, callId: string, response: 'ACCEPTED' | 'REJECTED', supabaseAccessToken?: string) {
    const member = await this.participant(userId, callId);
    if (member.call.status !== 'RINGING' || member.call.expiresAt <= new Date()) {
      throw new BadRequestException('Call is no longer available');
    }
    if (member.call.startedById === userId) throw new ForbiddenException('Caller cannot accept their own call');
    await this.assertParticipantsNotBlocked(userId, member.call.startedById);
    await this.assertSupabaseFriends(userId, member.call.startedById, supabaseAccessToken);
    const now = new Date();
    const result = await this.db.$transaction(async (tx) => {
      const changed = await tx.call.updateMany({
        where: { id: callId, status: 'RINGING', expiresAt: { gt: now } },
        data: response === 'ACCEPTED'
          ? { status: 'ACCEPTED', acceptedAt: now }
          : { status: 'REJECTED', endedAt: now },
      });
      if (!changed.count) throw new BadRequestException('Call is no longer available');
      await tx.callParticipant.update({
        where: { callId_userId: { callId, userId } },
        data: { response, ...(response === 'ACCEPTED' ? { joinedAt: now } : { leftAt: now }) },
      });
      if (response === 'ACCEPTED') {
        await tx.callParticipant.updateMany({
          where: {
            callId,
            userId: member.call.startedById,
            response: 'PENDING',
          },
          data: { response: 'ACCEPTED' },
        });
      }
      return tx.call.findUnique({
        where: { id: callId },
        select: { id: true, status: true, acceptedAt: true, endedAt: true, participants: { select: { userId: true } } },
      });
    });
    for (const participant of result?.participants ?? []) {
      this.gateway.emitToUser(participant.userId, response === 'ACCEPTED' ? 'call:accepted' : 'call:rejected', {
        callId, status: result?.status, acceptedAt: result?.acceptedAt, endedAt: result?.endedAt,
      });
    }
    return result;
  }

  async finish(userId: string, callId: string, status: 'CANCELLED' | 'ENDED') {
    const member = await this.participant(userId, callId);
    if (!['RINGING', 'ACCEPTED'].includes(member.call.status)) {
      throw new BadRequestException('Call is already finished');
    }
    if (status === 'CANCELLED' && member.call.status !== 'RINGING') {
      throw new BadRequestException('Only a ringing call can be cancelled');
    }
    if (status === 'CANCELLED' && member.call.startedById !== userId) {
      throw new ForbiddenException('Only the caller can cancel a ringing call');
    }
    const now = new Date();
    if (status === 'ENDED' && member.call.status === 'ACCEPTED') {
      const remaining = await this.db.callParticipant.count({
        where: { callId, leftAt: null, response: 'ACCEPTED', userId: { not: userId } },
      });
      if (remaining > 1) {
        await this.db.callParticipant.updateMany({
          where: { callId, userId, leftAt: null },
          data: { leftAt: now },
        });
        this.gateway.emitToUser(userId, 'call:ended', { callId, status: 'ENDED', endedAt: now });
        return { id: callId, status: 'ACCEPTED', endedAt: null, participants: [] };
      }
    }
    const result = await this.db.$transaction(async (tx) => {
      const changed = await tx.call.updateMany({
        where: { id: callId, status: { in: ['RINGING', 'ACCEPTED'] } },
        data: { status, endedAt: now },
      });
      if (!changed.count) throw new BadRequestException('Call is already finished');
      await tx.callParticipant.updateMany({
        where: { callId, leftAt: null },
        data: { leftAt: now },
      });
      return tx.call.findUnique({
        where: { id: callId },
        select: { id: true, status: true, endedAt: true, participants: { select: { userId: true } } },
      });
    });
    for (const participant of result?.participants ?? []) {
      this.gateway.emitToUser(participant.userId, 'call:ended', {
        callId, status: result?.status, endedAt: result?.endedAt,
      });
    }
    return result;
  }

  @Interval(15_000)
  async expireStaleCalls(): Promise<void> {
    const now = new Date();
    const stale = await this.db.call.findMany({
      where: { status: 'RINGING', expiresAt: { lte: now } },
      take: 100,
      select: { id: true, participants: { select: { userId: true } } },
    });
    for (const call of stale) {
      const changed = await this.db.call.updateMany({
        where: { id: call.id, status: 'RINGING', expiresAt: { lte: now } },
        data: { status: 'MISSED', endedAt: now },
      });
      if (!changed.count) continue;
      await this.db.callParticipant.updateMany({
        where: { callId: call.id, leftAt: null },
        data: { leftAt: now },
      });
      for (const participant of call.participants) {
        this.gateway.emitToUser(participant.userId, 'call:missed', { callId: call.id, status: 'MISSED', endedAt: now });
      }
    }
  }

  async liveStreamToken(userId: string, roomName: string, isHost: boolean, supabaseAccessToken?: string) {
    const supabaseUrl = this.config.get<string>('SUPABASE_URL');
    const anonKey = this.config.get<string>('SUPABASE_ANON_KEY');
    if (!supabaseUrl || !anonKey || !supabaseAccessToken) {
      throw new ForbiddenException('A valid Supabase session is required for live access');
    }

    const headers = { apikey: anonKey, Authorization: 'Bearer ' + supabaseAccessToken };
    const authResponse = await fetch(new URL('/auth/v1/user', supabaseUrl), { headers });
    if (!authResponse.ok) throw new ForbiddenException('Supabase session is invalid');
    const supabaseUser = await authResponse.json() as { id?: string };
    if (supabaseUser.id !== userId) throw new ForbiddenException('Session identity mismatch');

    const endpoint = new URL('/rest/v1/call_sessions', supabaseUrl);
    endpoint.searchParams.set('room_name', 'eq.' + roomName);
    endpoint.searchParams.set('status', 'eq.started');
    endpoint.searchParams.set('call_type', 'eq.live');
    endpoint.searchParams.set('expires_at', 'gt.' + new Date().toISOString());
    endpoint.searchParams.set('select', 'id,room_name,initiated_by,status,call_type,expires_at');
    const liveResponse = await fetch(endpoint, { headers });
    if (!liveResponse.ok) throw new ForbiddenException('Live access could not be verified');
    const rows = await liveResponse.json() as Array<{ room_name: string; initiated_by: string; status: string }>;
    const live = rows.find((row) => row.room_name === roomName && row.status === 'started');
    if (!live) throw new NotFoundException('Live room is no longer active');
    if (isHost && live.initiated_by !== userId) {
      throw new ForbiddenException('Only the live owner can publish');
    }

    const apiKey = this.config.get<string>('LIVEKIT_API_KEY');
    const secret = this.config.get<string>('LIVEKIT_API_SECRET');
    const serverUrl = this.config.get<string>('LIVEKIT_URL');
    if (!apiKey || !secret || !serverUrl) throw new BadRequestException('LiveKit is not configured');
    const token = await this.jwt.signAsync({
      iss: apiKey,
      sub: userId,
      video: { roomJoin: true, room: roomName, canPublish: isHost, canSubscribe: true, canPublishData: true },
    }, {
      secret, algorithm: 'HS256', expiresIn: '2h',
      header: { typ: 'JWT', alg: 'HS256' },
    });
    return { serverUrl, token, expiresIn: 7200 };
  }

  /** L'hôte fait monter ou descendre un spectateur (5 invités au plus, soit 6 avec l'hôte). */
  async setLiveGuest(hostId: string, roomName: string, guestId: string, allow: boolean, supabaseAccessToken?: string) {
    // Vérifie la session et que l'appelant est bien le propriétaire du live.
    const { serverUrl } = await this.liveStreamToken(hostId, roomName, true, supabaseAccessToken);
    if (guestId === hostId) throw new BadRequestException('The host is already on stage');
    const admin = await this.jwt.signAsync(
      { iss: this.config.get<string>('LIVEKIT_API_KEY'), video: { roomAdmin: true, room: roomName } },
      { secret: this.config.get<string>('LIVEKIT_API_SECRET'), algorithm: 'HS256', expiresIn: '1m' },
    );
    const roomService = async (method: string, body: object): Promise<unknown> => {
      const url = new URL(`/twirp/livekit.RoomService/${method}`, serverUrl.replace(/^ws/, 'http'));
      const response = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${admin}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new BadRequestException('LiveKit refused the request');
      return response.json();
    };
    if (allow) {
      const { participants = [] } = await roomService('ListParticipants', { room: roomName }) as {
        participants?: Array<{ identity: string; permission?: { canPublish?: boolean; can_publish?: boolean } }>;
      };
      const guests = participants.filter((p) => p.identity !== hostId && p.identity !== guestId
        && (p.permission?.canPublish ?? p.permission?.can_publish));
      if (guests.length >= 5) throw new BadRequestException('Stage is full (5 guests)');
    }
    await roomService('UpdateParticipant', {
      room: roomName,
      identity: guestId,
      permission: { canSubscribe: true, canPublish: allow, canPublishData: true },
    });
    return { identity: guestId, onStage: allow };
  }

  async token(userId: string, callId: string, supabaseAccessToken?: string) {
    const member = await this.participant(userId, callId);
    if (member.call.status !== 'ACCEPTED' || member.response !== 'ACCEPTED') {
      throw new ForbiddenException('Call has not been accepted');
    }
    const otherParticipant = await this.db.callParticipant.findFirst({
      where: { callId, userId: { not: userId } },
      select: { userId: true },
    });
    if (!otherParticipant) throw new NotFoundException('Call participant not found');
    await this.assertParticipantsNotBlocked(userId, otherParticipant.userId);
    await this.assertSupabaseFriends(userId, otherParticipant.userId, supabaseAccessToken);

    const apiKey = this.config.get<string>('LIVEKIT_API_KEY');
    const secret = this.config.get<string>('LIVEKIT_API_SECRET');
    const serverUrl = this.config.get<string>('LIVEKIT_URL');
    if (!apiKey || !secret || !serverUrl) throw new BadRequestException('LiveKit is not configured');
    const token = await this.jwt.signAsync({
      iss: apiKey,
      sub: userId,
      video: { roomJoin: true, room: member.call.roomName, canPublish: true, canSubscribe: true },
    }, {
      secret, algorithm: 'HS256', expiresIn: '5m',
      header: { typ: 'JWT', alg: 'HS256' },
    });
    return { serverUrl, token, expiresIn: 300 };
  }
}
