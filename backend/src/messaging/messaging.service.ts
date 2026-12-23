import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { MessagingGateway } from './messaging.gateway';
import { CreateGroupConversationDto } from './dto/create-group-conversation.dto';
import { SendMessageDto } from './dto/send-message.dto';

const safeUser = {
  id: true,
  displayName: true,
  username: true,
  avatarUrl: true,
  isVerified: true,
} as const;

@Injectable()
export class MessagingService {
  constructor(
    private readonly database: DatabaseService,
    private readonly gateway: MessagingGateway,
  ) {}

  private async getRelationshipState(userId: string, otherUserId: string, supabaseAccessToken?: string): Promise<{ is_friend: boolean; outgoing_pending: boolean; incoming_pending: boolean }> {
    const supabaseUrl = process.env.SUPABASE_URL;
    const anonKey = process.env.SUPABASE_ANON_KEY;
    if (!supabaseUrl || !anonKey || !supabaseAccessToken) {
      throw new ForbiddenException('A valid Supabase session is required to verify relationship permissions');
    }
    try {
      const authResponse = await fetch(new URL('/auth/v1/user', supabaseUrl), {
        headers: { apikey: anonKey, Authorization: 'Bearer ' + supabaseAccessToken },
      });
      if (!authResponse.ok) throw new Error('Invalid Supabase session');
      const authUser = await authResponse.json() as { id?: string };
      if (authUser.id !== userId) throw new Error('Session identity mismatch');
      const rpcHeaders = {
        apikey: anonKey,
        Authorization: 'Bearer ' + supabaseAccessToken,
        'Content-Type': 'application/json',
      };
      // Blocking is checked against Neon by assertNoBlock/assertMember before this
      // relationship lookup. Do not call a second Supabase RPC here: older projects
      // may not expose is_blocked_between to authenticated clients, which previously
      // caused every otherwise-valid friendship check to fail closed.
      const response = await fetch(new URL('/rest/v1/rpc/get_relationship_state', supabaseUrl), {
        method: 'POST',
        headers: rpcHeaders,
        body: JSON.stringify({ p_other_user: otherUserId }),
      });
      if (!response.ok) throw new Error('Relationship status could not be verified');
      return await response.json() as { is_friend: boolean; outgoing_pending: boolean; incoming_pending: boolean };
    } catch {
      throw new ForbiddenException('Could not verify relationship permissions');
    }
  }

  private parseLimit(rawLimit?: string): number {
    const limit = rawLimit === undefined ? 30 : Number(rawLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
      throw new BadRequestException('Limit must be an integer between 1 and 50');
    }
    return limit;
  }

  private async assertNoBlock(userIds: string[]): Promise<void> {
    const uniqueIds = [...new Set(userIds)];
    if (uniqueIds.length < 2) return;
    const blocked = await this.database.userBlock.findFirst({
      where: {
        OR: uniqueIds.flatMap((userId, index) =>
          uniqueIds.slice(index + 1).flatMap((otherId) => [
            { blockerId: userId, blockedId: otherId },
            { blockerId: otherId, blockedId: userId },
          ]),
        ),
      },
      select: { blockerId: true },
    });
    if (blocked) throw new NotFoundException('Conversation not found');
  }

  private async assertMember(userId: string, conversationId: string) {
    const membership = await this.database.conversationMember.findFirst({
      where: { userId, conversationId, leftAt: null },
      select: {
        role: true,
        conversation: {
          select: {
            id: true,
            type: true,
            title: true,
            createdById: true,
            members: {
              where: { leftAt: null },
              select: { userId: true },
            },
          },
        },
      },
    });
    if (!membership) throw new NotFoundException('Conversation not found');
    if (membership.conversation.type === 'DIRECT') {
      await this.assertNoBlock(membership.conversation.members.map((member) => member.userId));
    }
    return membership;
  }

  private serializeMessage(message: {
    [key: string]: unknown;
    attachments?: Array<{ [key: string]: unknown; sizeBytes: bigint | number | string }>;
  }): Record<string, unknown> {
    return {
      ...message,
      attachments: (message.attachments ?? []).map(({ sizeBytes, ...attachment }) => ({
        ...attachment,
        sizeBytes: String(sizeBytes),
      })),
    };
  }

  private messageSelect() {
    return {
      id: true,
      conversationId: true,
      senderId: true,
      clientMessageId: true,
      type: true,
      body: true,
      replyToId: true,
      createdAt: true,
      editedAt: true,
      deletedAt: true,
      sender: { select: safeUser },
      attachments: {
        select: {
          id: true,
          storageKey: true,
          fileName: true,
          mimeType: true,
          sizeBytes: true,
        },
      },
      receipts: {
        select: { userId: true, deliveredAt: true, readAt: true },
      },
    } as const;
  }

  async createDirect(userId: string, targetUserId: string, supabaseAccessToken?: string) {
    if (userId === targetUserId) throw new BadRequestException('Cannot message yourself');
    const target = await this.database.user.findUnique({
      where: { id: targetUserId },
      select: { id: true },
    });
    if (!target) throw new NotFoundException('User not found');
    await this.assertNoBlock([userId, targetUserId]);
    const relationship = await this.getRelationshipState(userId, targetUserId, supabaseAccessToken);
    const directKey = [userId, targetUserId].sort().join(':');
    const selectConversation = {
      id: true,
      type: true,
      createdAt: true,
      members: {
        where: { leftAt: null },
        select: { user: { select: safeUser }, role: true },
      },
    } as const;
    const existingConversation = await this.database.conversation.findUnique({
      where: { directKey },
      select: selectConversation,
    });
    // The recipient may open an existing first-contact thread to read the request,
    // but cannot create a new thread or reply until accepting the request.
    if (existingConversation) {
      if (!relationship.is_friend && !relationship.outgoing_pending && !relationship.incoming_pending) {
        throw new ForbiddenException('Send a follow request before starting a message');
      }
      return existingConversation;
    }
    if (!relationship.is_friend && !relationship.outgoing_pending) {
      throw new ForbiddenException('Send a follow request before starting a message');
    }
    return this.database.conversation.upsert({
      where: { directKey },
      create: {
        type: 'DIRECT',
        directKey,
        createdById: userId,
        members: {
          create: [
            { userId, role: 'ADMIN' },
            { userId: targetUserId, role: 'MEMBER' },
          ],
        },
      },
      update: {},
      select: selectConversation,
    });
  }

  async createGroup(userId: string, input: CreateGroupConversationDto) {
    const memberIds = [...new Set([userId, ...input.memberIds])];
    if (memberIds.length < 3) {
      throw new BadRequestException('A group must contain at least three members');
    }
    if (memberIds.length > 50) throw new BadRequestException('A group cannot exceed 50 members');
    const users = await this.database.user.findMany({
      where: { id: { in: memberIds } },
      select: { id: true },
    });
    if (users.length !== memberIds.length) throw new NotFoundException('One or more users were not found');
    await this.assertNoBlock(memberIds);
    return this.database.conversation.create({
      data: {
        type: 'GROUP',
        title: input.title.trim(),
        createdById: userId,
        members: {
          create: memberIds.map((memberId) => ({
            userId: memberId,
            role: memberId === userId ? 'ADMIN' : 'MEMBER',
          })),
        },
      },
      select: {
        id: true,
        type: true,
        title: true,
        createdAt: true,
        members: {
          select: { user: { select: safeUser }, role: true },
        },
      },
    });
  }

  async listConversations(userId: string, cursor?: string, rawLimit?: string, rawSearch?: string, rawFilter?: string) {
    const limit = this.parseLimit(rawLimit);
    const search = rawSearch?.trim();
    if (search && search.length > 100) throw new BadRequestException('Search must be 100 characters or fewer');
    const filter = rawFilter ?? 'inbox';
    if (!['inbox', 'unread', 'groups'].includes(filter)) throw new BadRequestException('Invalid conversation filter');
    if (cursor) {
      const membership = await this.database.conversationMember.findFirst({
        where: { userId, conversationId: cursor, leftAt: null, archivedAt: null },
        select: { conversationId: true },
      });
      if (!membership) throw new BadRequestException('Invalid conversation cursor');
    }
    const rows = await this.database.conversation.findMany({
      where: {
        AND: [
          { members: { some: { userId, leftAt: null, archivedAt: null } } },
          ...(filter === 'groups' ? [{ type: 'GROUP' as const }] : []),
          ...(filter === 'unread' ? [{
            messages: {
              some: {
                deletedAt: null,
                senderId: { not: userId },
                receipts: { some: { userId, readAt: null } },
              },
            },
          }] : []),
          ...(search ? [{
            OR: [
              { title: { contains: search, mode: 'insensitive' as const } },
              { members: { some: { leftAt: null, userId: { not: userId }, user: {
                OR: [
                  { displayName: { contains: search, mode: 'insensitive' as const } },
                  { username: { contains: search, mode: 'insensitive' as const } },
                ],
              } } } },
              { messages: { some: { deletedAt: null, body: { contains: search, mode: 'insensitive' as const } } } },
            ],
          }] : []),
        ],
      },
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      take: limit + 1,
      orderBy: [{ lastMessageAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        type: true,
        title: true,
        createdAt: true,
        lastMessageAt: true,
        members: {
          where: { leftAt: null },
          select: { role: true, user: { select: safeUser } },
        },
        messages: {
          where: { deletedAt: null },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { id: true, body: true, senderId: true, createdAt: true, type: true },
        },
        _count: {
          select: {
            messages: {
              where: {
                deletedAt: null,
                senderId: { not: userId },
                receipts: { some: { userId, readAt: null } },
              },
            },
          },
        },
      },
    });
    const hasMore = rows.length > limit;
    const visible = rows.slice(0, limit);
    const directIds = visible
      .filter((conversation) => conversation.type === 'DIRECT')
      .flatMap((conversation) => conversation.members.map((member) => member.user.id));
    const blocked = directIds.length > 1
      ? await this.database.userBlock.findMany({
          where: {
            OR: [
              { blockerId: userId, blockedId: { in: directIds.filter((id) => id !== userId) } },
              { blockedId: userId, blockerId: { in: directIds.filter((id) => id !== userId) } },
            ],
          },
          select: { blockerId: true, blockedId: true },
        })
      : [];
    const blockedIds = new Set(blocked.flatMap((item) => [item.blockerId, item.blockedId]));
    const items = visible.filter((conversation) =>
      conversation.type !== 'DIRECT' ||
      !conversation.members.some((member) => member.user.id !== userId && blockedIds.has(member.user.id)),
    );
    return { items, nextCursor: hasMore ? visible[visible.length - 1]?.id ?? null : null };
  }

  async getConversation(userId: string, conversationId: string) {
    await this.assertMember(userId, conversationId);
    return this.database.conversation.findUnique({
      where: { id: conversationId },
      select: {
        id: true,
        type: true,
        title: true,
        createdById: true,
        createdAt: true,
        lastMessageAt: true,
        members: {
          where: { leftAt: null },
          select: {
            role: true,
            joinedAt: true,
            lastReadAt: true,
            user: { select: safeUser },
          },
        },
      },
    });
  }

  async listMessages(userId: string, conversationId: string, cursor?: string, rawLimit?: string) {
    await this.assertMember(userId, conversationId);
    const limit = this.parseLimit(rawLimit);
    if (cursor) {
      const exists = await this.database.message.findFirst({
        where: { id: cursor, conversationId, deletedAt: null },
        select: { id: true },
      });
      if (!exists) throw new BadRequestException('Invalid message cursor');
    }
    const rows = await this.database.message.findMany({
      where: { conversationId, deletedAt: null },
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      take: limit + 1,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: this.messageSelect(),
    });
    const hasMore = rows.length > limit;
    const items = rows.slice(0, limit);
    return { items: items.map((message) => this.serializeMessage(message)), nextCursor: hasMore ? items[items.length - 1]?.id ?? null : null };
  }

  async sendMessage(userId: string, conversationId: string, input: SendMessageDto, supabaseAccessToken?: string) {
    const membership = await this.assertMember(userId, conversationId);
    const body = input.body.trim();
    if (!body) throw new BadRequestException('Message cannot be empty');
    if (input.clientMessageId) {
      const existing = await this.database.message.findFirst({
        where: { senderId: userId, clientMessageId: input.clientMessageId },
        select: { id: true, conversationId: true },
      });
      if (existing) {
        if (existing.conversationId !== conversationId) {
          throw new BadRequestException('clientMessageId has already been used');
        }
        const existingMessage = await this.database.message.findUnique({
          where: { id: existing.id },
          select: this.messageSelect(),
        });
        return existingMessage ? this.serializeMessage(existingMessage) : existingMessage;
      }
    }
    let initialRequestMessage = false;
    if (membership.conversation.type === 'DIRECT') {
      const otherUserId = membership.conversation.members.find((member) => member.userId !== userId)?.userId;
      if (!otherUserId) throw new ForbiddenException('Direct conversation participant is unavailable');
      const relationship = await this.getRelationshipState(userId, otherUserId, supabaseAccessToken);
      if (!relationship.is_friend) {
        if (!relationship.outgoing_pending) {
          throw new ForbiddenException('Accept the follow request before continuing this conversation');
        }
        let parsedBody: unknown = null;
        if (body.startsWith('{')) {
          try { parsedBody = JSON.parse(body); } catch { parsedBody = null; }
        }
        const isPollPayload = Boolean(
          parsedBody && typeof parsedBody === 'object' &&
          Array.isArray((parsedBody as { options?: unknown }).options),
        );
        if (input.mediaAssetId || input.replyToId || isPollPayload) {
          throw new ForbiddenException('Only one initial text message is allowed until the request is accepted');
        }
        // The final one-message check is repeated under a transaction-scoped
        // lock below, so simultaneous requests cannot both become first contact.
        initialRequestMessage = true;
      }
    }
    const attachment = input.mediaAssetId
      ? await this.database.mediaAsset.findFirst({
          where: { id: input.mediaAssetId, ownerId: userId, status: 'READY' },
          select: { id: true, storageKey: true, originalName: true, mimeType: true, sizeBytes: true },
        })
      : null;
    if (input.mediaAssetId && !attachment) {
      throw new NotFoundException('Uploaded attachment not found');
    }
    if (input.replyToId) {
      const parent = await this.database.message.findFirst({
        where: { id: input.replyToId, conversationId, deletedAt: null },
        select: { id: true },
      });
      if (!parent) throw new NotFoundException('Reply target not found');
    }
    const memberRows = await this.database.conversationMember.findMany({
      where: { conversationId, leftAt: null, userId: { not: userId } },
      select: { userId: true },
    });
    const message = await this.database.$transaction(async (tx) => {
      if (initialRequestMessage) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${conversationId}, 0))`;
        const existingCount = await tx.message.count({
          where: { conversationId, deletedAt: null },
        });
        if (existingCount > 0) {
          throw new ForbiddenException('Only one initial message is allowed until the request is accepted');
        }
      }
      const created = await tx.message.create({
        data: {
          conversationId,
          senderId: userId,
          body,
          clientMessageId: input.clientMessageId,
          replyToId: input.replyToId,
          ...(attachment ? {
            attachments: {
              create: {
                storageKey: attachment.storageKey,
                fileName: attachment.originalName,
                mimeType: attachment.mimeType,
                sizeBytes: attachment.sizeBytes,
                mediaAssetId: attachment.id,
              },
            },
          } : {}),
          receipts: {
            create: memberRows.map((member) => ({ userId: member.userId })),
          },
        },
        select: this.messageSelect(),
      });
      await tx.conversation.update({
        where: { id: conversationId },
        data: { lastMessageAt: created.createdAt },
      });
      return created;
    });
    const serialized = this.serializeMessage(message);
    this.gateway.emitNewMessage(conversationId, serialized);
    return serialized;
  }

  async editMessage(userId: string, conversationId: string, messageId: string, rawBody: string) {
    await this.assertMember(userId, conversationId);
    const body = rawBody?.trim();
    if (!body || body.length > 5000) throw new BadRequestException('Message must contain 1 to 5000 characters');
    const result = await this.database.message.updateMany({
      where: { id: messageId, conversationId, senderId: userId, deletedAt: null },
      data: { body, editedAt: new Date() },
    });
    if (!result.count) throw new NotFoundException('Message not found');
    const message = await this.database.message.findUnique({
      where: { id: messageId },
      select: this.messageSelect(),
    });
    const serialized = message ? this.serializeMessage(message) : message;
    this.gateway.emitMessageUpdated(conversationId, serialized);
    return serialized;
  }

  async votePoll(userId: string, conversationId: string, messageId: string, optionId: string) {
    await this.assertMember(userId, conversationId);
    if (!optionId?.trim() || optionId.length > 128) {
      throw new BadRequestException('Invalid poll option');
    }

    // Compare-and-swap prevents concurrent votes from silently overwriting each other.
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const message = await this.database.message.findFirst({
        where: { id: messageId, conversationId, deletedAt: null },
        select: { id: true, body: true },
      });
      if (!message) throw new NotFoundException('Poll not found');

      let poll: { options?: Array<{ id?: string; votes?: string[] }>; [key: string]: unknown };
      try {
        poll = JSON.parse(message.body) as typeof poll;
      } catch {
        throw new BadRequestException('Message is not a poll');
      }
      if (!Array.isArray(poll.options) || !poll.options.some((option) => option.id === optionId)) {
        throw new BadRequestException('Poll option not found');
      }

      const selectedOption = poll.options.find((option) => option.id === optionId)!;
      const alreadyVoted = (selectedOption.votes ?? []).includes(userId);
      const options = poll.options.map((option) => {
        const votes = option.votes ?? [];
        if (option.id === optionId) {
          return {
            ...option,
            votes: alreadyVoted ? votes.filter((id) => id !== userId) : [...votes.filter((id) => id !== userId), userId],
          };
        }
        return { ...option, votes: votes.filter((id) => id !== userId) };
      });
      const body = JSON.stringify({ ...poll, options });
      const updated = await this.database.message.updateMany({
        where: { id: messageId, conversationId, deletedAt: null, body: message.body },
        data: { body, editedAt: new Date() },
      });
      if (!updated.count) continue;

      const saved = await this.database.message.findUnique({
        where: { id: messageId },
        select: this.messageSelect(),
      });
      const serialized = saved ? this.serializeMessage(saved) : saved;
      this.gateway.emitMessageUpdated(conversationId, serialized);
      return serialized;
    }

    throw new ConflictException('Poll changed too often; please try again');
  }

  async deleteMessage(userId: string, conversationId: string, messageId: string) {
    await this.assertMember(userId, conversationId);
    const result = await this.database.message.updateMany({
      where: { id: messageId, conversationId, senderId: userId, deletedAt: null },
      data: { body: '', deletedAt: new Date() },
    });
    if (!result.count) throw new NotFoundException('Message not found');
    const message = await this.database.message.findUnique({
      where: { id: messageId },
      select: this.messageSelect(),
    });
    this.gateway.emitMessageUpdated(conversationId, message ? this.serializeMessage(message) : message);
    return { deleted: true };
  }

  async markRead(userId: string, conversationId: string) {
    await this.assertMember(userId, conversationId);
    const now = new Date();
    const result = await this.database.$transaction(async (tx) => {
      const receipts = await tx.messageReceipt.updateMany({
        where: {
          userId,
          readAt: null,
          message: { conversationId, senderId: { not: userId }, deletedAt: null },
        },
        data: { deliveredAt: now, readAt: now },
      });
      await tx.conversationMember.update({
        where: { conversationId_userId: { conversationId, userId } },
        data: { lastReadAt: now },
      });
      return receipts.count;
    });
    this.gateway.emitReceipt(conversationId, { userId, readAt: now, updatedCount: result });
    return { readAt: now, updatedCount: result };
  }

  async addMember(actorId: string, conversationId: string, newUserId: string) {
    const membership = await this.assertMember(actorId, conversationId);
    if (membership.conversation.type !== 'GROUP' ||
        (membership.role !== 'ADMIN' && membership.conversation.createdById !== actorId)) {
      throw new ForbiddenException('Only group admins can add members');
    }
    const target = await this.database.user.findUnique({ where: { id: newUserId }, select: { id: true } });
    if (!target) throw new NotFoundException('User not found');
    const current = membership.conversation.members.map((member) => member.userId);
    if (!current.includes(newUserId) && current.length >= 50) {
      throw new BadRequestException('A group cannot exceed 50 members');
    }
    const existingMembership = await this.database.conversationMember.findFirst({
      where: { conversationId, userId: newUserId },
      select: { leftAt: true, archivedAt: true },
    });
    if (existingMembership && existingMembership.leftAt === null && existingMembership.archivedAt === null) {
      return { added: true };
    }
    await this.assertNoBlock([...current, newUserId]);
    await this.database.conversationMember.upsert({
      where: { conversationId_userId: { conversationId, userId: newUserId } },
      create: { conversationId, userId: newUserId, role: 'MEMBER' },
      // Rejoining members must not regain an old ADMIN role automatically.
      update: { role: 'MEMBER', leftAt: null, archivedAt: null, joinedAt: new Date() },
    });
    return { added: true };
  }

  async renameGroup(actorId: string, conversationId: string, title: string) {
    const membership = await this.assertMember(actorId, conversationId);
    if (membership.conversation.type !== 'GROUP') throw new BadRequestException('Not a group conversation');
    if (membership.role !== 'ADMIN' && membership.conversation.createdById !== actorId) {
      throw new ForbiddenException('Only group admins can rename the group');
    }
    const normalized = title?.trim();
    if (!normalized || normalized.length > 60) throw new BadRequestException('Group title must contain 1 to 60 characters');
    return this.database.conversation.update({
      where: { id: conversationId },
      data: { title: normalized },
      select: { id: true, title: true, updatedAt: true },
    });
  }

  async setGroupAdmin(actorId: string, conversationId: string, targetUserId: string, isAdmin: boolean) {
    if (typeof isAdmin !== 'boolean') throw new BadRequestException('isAdmin must be a boolean');
    const membership = await this.assertMember(actorId, conversationId);
    if (membership.conversation.type !== 'GROUP' || membership.conversation.createdById !== actorId) {
      throw new ForbiddenException('Only the group owner can manage administrators');
    }
    if (targetUserId === actorId) throw new BadRequestException('The owner role cannot be changed');
    const target = await this.database.conversationMember.findFirst({
      where: { conversationId, userId: targetUserId, leftAt: null },
      select: { role: true },
    });
    if (!target) throw new NotFoundException('Member not found');
    await this.database.conversationMember.update({
      where: { conversationId_userId: { conversationId, userId: targetUserId } },
      data: { role: isAdmin ? 'ADMIN' : 'MEMBER' },
    });
    return { updated: true, role: isAdmin ? 'ADMIN' : 'MEMBER' };
  }

  async leaveGroup(userId: string, conversationId: string) {
    const membership = await this.assertMember(userId, conversationId);
    if (membership.conversation.type !== 'GROUP') throw new BadRequestException('Not a group conversation');
    const now = new Date();
    const result = await this.database.$transaction(async (tx) => {
      const active = await tx.conversationMember.findMany({
        where: { conversationId, leftAt: null, userId: { not: userId } },
        orderBy: { joinedAt: 'asc' },
        select: { userId: true, role: true },
      });
      if (membership.conversation.createdById === userId && active.length > 0) {
        const successor = [...active].sort((a, b) => (a.role === 'ADMIN' ? 0 : 1) - (b.role === 'ADMIN' ? 0 : 1))[0];
        await tx.conversation.update({ where: { id: conversationId }, data: { createdById: successor.userId } });
        await tx.conversationMember.update({
          where: { conversationId_userId: { conversationId, userId: successor.userId } },
          data: { role: 'ADMIN' },
        });
      }
      await tx.conversationMember.update({
        where: { conversationId_userId: { conversationId, userId } },
        data: { leftAt: now },
      });
      if (membership.conversation.createdById === userId && active.length === 0) {
        await tx.conversation.delete({ where: { id: conversationId } });
        return { left: true, deleted: true };
      }
      return { left: true, deleted: false };
    });
    this.gateway.removeUserFromConversation(conversationId, userId);
    return result;
  }

  async deleteGroup(actorId: string, conversationId: string) {
    const membership = await this.assertMember(actorId, conversationId);
    if (membership.conversation.type !== 'GROUP' || membership.conversation.createdById !== actorId) {
      throw new ForbiddenException('Only the group owner can delete the group');
    }
    await this.database.conversation.delete({ where: { id: conversationId } });
    for (const member of membership.conversation.members) {
      this.gateway.removeUserFromConversation(conversationId, member.userId);
    }
    return { deleted: true };
  }

  async removeMember(actorId: string, conversationId: string, targetUserId: string) {
    const membership = await this.assertMember(actorId, conversationId);
    if (membership.conversation.type !== 'GROUP') {
      throw new BadRequestException('Direct conversation members cannot be removed');
    }
    const isOwner = membership.conversation.createdById === actorId;
    if (targetUserId === membership.conversation.createdById && actorId !== targetUserId) {
      throw new ForbiddenException('The group owner cannot be removed');
    }
    const targetMembership = await this.database.conversationMember.findFirst({
      where: { conversationId, userId: targetUserId, leftAt: null },
      select: { role: true },
    });
    if (!targetMembership) throw new NotFoundException('Member not found');
    if (actorId !== targetUserId && !isOwner && (membership.role !== 'ADMIN' || targetMembership.role === 'ADMIN')) {
      throw new ForbiddenException('Insufficient permissions to remove this member');
    }
    if (actorId === targetUserId) return this.leaveGroup(actorId, conversationId);
    const target = await this.database.conversationMember.updateMany({
      where: { conversationId, userId: targetUserId, leftAt: null },
      data: { leftAt: new Date() },
    });
    if (!target.count) throw new NotFoundException('Member not found');
    this.gateway.removeUserFromConversation(conversationId, targetUserId);
    return { removed: true };
  }
}
