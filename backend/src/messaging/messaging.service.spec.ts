import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { MessagingService } from './messaging.service';

describe('MessagingService', () => {
  const database = {
    user: { findUnique: jest.fn(), findMany: jest.fn() },
    userBlock: { findFirst: jest.fn(), findMany: jest.fn() },
    mediaAsset: { findFirst: jest.fn() },
    conversation: { upsert: jest.fn(), create: jest.fn(), findMany: jest.fn(), findUnique: jest.fn(), update: jest.fn(), delete: jest.fn() },
    conversationMember: { findFirst: jest.fn(), findMany: jest.fn(), upsert: jest.fn(), updateMany: jest.fn(), update: jest.fn() },
    message: { findFirst: jest.fn(), findMany: jest.fn(), findUnique: jest.fn(), create: jest.fn(), updateMany: jest.fn() },
    messageReceipt: { updateMany: jest.fn() },
    $transaction: jest.fn(),
  };
  const gateway = {
    emitNewMessage: jest.fn(),
    emitMessageUpdated: jest.fn(),
    emitReceipt: jest.fn(),
    removeUserFromConversation: jest.fn(),
  };
  let service: MessagingService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new MessagingService(database as never, gateway as never);
    database.userBlock.findFirst.mockResolvedValue(null);
    database.mediaAsset.findFirst.mockResolvedValue(null);
  });

  it('rejects direct messages to oneself', async () => {
    await expect(service.createDirect('same-id', 'same-id')).rejects.toBeInstanceOf(BadRequestException);
    expect(database.conversation.upsert).not.toHaveBeenCalled();
  });

  it('does not create a direct conversation when either user blocked the other', async () => {
    database.user.findUnique.mockResolvedValue({ id: 'target' });
    database.userBlock.findFirst.mockResolvedValue({ blockerId: 'target' });
    await expect(service.createDirect('viewer', 'target')).rejects.toBeInstanceOf(NotFoundException);
    expect(database.conversation.upsert).not.toHaveBeenCalled();
  });

  it('rejects messages from non-members', async () => {
    database.conversationMember.findFirst.mockResolvedValue(null);
    await expect(service.sendMessage('outsider', 'conversation', { body: 'hello' }))
      .rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects empty message bodies', async () => {
    database.conversationMember.findFirst.mockResolvedValue({
      role: 'MEMBER',
      conversation: { id: 'conversation', type: 'GROUP', members: [{ userId: 'sender' }] },
    });
    await expect(service.sendMessage('sender', 'conversation', { body: '   ' }))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects an attachment that is not READY or owned by the sender', async () => {
    database.conversationMember.findFirst.mockResolvedValue({
      role: 'MEMBER',
      conversation: { id: 'conversation', type: 'GROUP', members: [{ userId: 'sender' }] },
    });
    database.mediaAsset.findFirst.mockResolvedValue(null);
    await expect(service.sendMessage('sender', 'conversation', {
      body: 'Photo', mediaAssetId: '00000000-0000-4000-8000-000000000001',
    })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('creates a Tigris attachment only from a READY asset owned by the sender', async () => {
    database.conversationMember.findMany.mockResolvedValue([{ userId: 'recipient' }]);
    database.conversationMember.findFirst.mockResolvedValue({
      role: 'MEMBER',
      conversation: { id: 'conversation', type: 'GROUP', members: [{ userId: 'sender' }] },
    });
    database.mediaAsset.findFirst.mockResolvedValue({
      id: 'asset-123',
      storageKey: 'users/sender/photo.jpg',
      originalName: 'photo.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: BigInt(1024),
    });
    const createdMessage = {
      id: 'message-123',
      conversationId: 'conversation',
      attachments: [{ id: 'attachment-123', storageKey: 'users/sender/photo.jpg', sizeBytes: BigInt(1024) }],
    };
    const tx = {
      message: { create: jest.fn().mockResolvedValue(createdMessage) },
      conversation: { update: jest.fn().mockResolvedValue({}) },
    };
    database.$transaction.mockImplementation(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx));

    const response = await service.sendMessage('sender', 'conversation', {
      body: 'Photo', mediaAssetId: 'asset-123', clientMessageId: 'client-123',
    });
    expect(response).toEqual({
      ...createdMessage,
      attachments: [{ id: 'attachment-123', storageKey: 'users/sender/photo.jpg', sizeBytes: '1024' }],
    });
    expect(() => JSON.stringify(response)).not.toThrow();
    expect(gateway.emitNewMessage).toHaveBeenCalledWith('conversation', expect.objectContaining({
      attachments: [expect.objectContaining({ sizeBytes: '1024' })],
    }));
    expect(tx.message.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        attachments: { create: expect.objectContaining({
          storageKey: 'users/sender/photo.jpg',
          fileName: 'photo.jpg',
          mimeType: 'image/jpeg',
          mediaAssetId: 'asset-123',
        }) },
      }),
    }));
  });

  it('lets a conversation member vote on a Neon poll with a conflict-safe update', async () => {
    const initialPoll = {
      question: 'Choix ?',
      options: [
        { id: 'option-a', text: 'A', votes: [] },
        { id: 'option-b', text: 'B', votes: [] },
      ],
    };
    const updatedPoll = {
      ...initialPoll,
      options: [
        { id: 'option-a', text: 'A', votes: ['voter'] },
        { id: 'option-b', text: 'B', votes: [] },
      ],
    };
    database.conversationMember.findFirst.mockResolvedValue({
      role: 'MEMBER',
      conversation: { id: 'conversation', type: 'DIRECT', members: [{ userId: 'voter' }, { userId: 'author' }] },
    });
    database.message.findFirst.mockResolvedValue({ id: 'poll-1', body: JSON.stringify(initialPoll) });
    database.message.updateMany.mockResolvedValue({ count: 1 });
    database.message.findUnique.mockResolvedValue({
      id: 'poll-1',
      conversationId: 'conversation',
      body: JSON.stringify(updatedPoll),
      attachments: [],
    });

    const result = await service.votePoll('voter', 'conversation', 'poll-1', 'option-a');

    expect(result).toEqual(expect.objectContaining({ id: 'poll-1', body: JSON.stringify(updatedPoll) }));
    expect(database.message.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'poll-1', body: JSON.stringify(initialPoll) }),
      data: expect.objectContaining({ body: JSON.stringify(updatedPoll) }),
    }));
    expect(gateway.emitMessageUpdated).toHaveBeenCalledWith('conversation', expect.objectContaining({
      id: 'poll-1',
    }));
  });

  it('moves a member vote from one poll option to another', async () => {
    const initialPoll = {
      question: 'Choix ?',
      options: [
        { id: 'option-a', text: 'A', votes: ['voter'] },
        { id: 'option-b', text: 'B', votes: [] },
      ],
    };
    const updatedPoll = {
      ...initialPoll,
      options: [
        { id: 'option-a', text: 'A', votes: [] },
        { id: 'option-b', text: 'B', votes: ['voter'] },
      ],
    };
    database.conversationMember.findFirst.mockResolvedValue({
      role: 'MEMBER',
      conversation: { id: 'conversation', type: 'DIRECT', members: [{ userId: 'voter' }, { userId: 'author' }] },
    });
    database.message.findFirst.mockResolvedValue({ id: 'poll-1', body: JSON.stringify(initialPoll) });
    database.message.updateMany.mockResolvedValue({ count: 1 });
    database.message.findUnique.mockResolvedValue({
      id: 'poll-1', conversationId: 'conversation', body: JSON.stringify(updatedPoll), attachments: [],
    });

    await service.votePoll('voter', 'conversation', 'poll-1', 'option-b');

    expect(database.message.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ body: JSON.stringify(updatedPoll) }),
    }));
  });

  it('rejects a vote for an option that does not exist', async () => {
    database.conversationMember.findFirst.mockResolvedValue({
      role: 'MEMBER',
      conversation: { id: 'conversation', type: 'DIRECT', members: [{ userId: 'voter' }, { userId: 'author' }] },
    });
    database.message.findFirst.mockResolvedValue({
      id: 'poll-1',
      body: JSON.stringify({ options: [{ id: 'option-a', votes: [] }] }),
    });

    await expect(service.votePoll('voter', 'conversation', 'poll-1', 'missing'))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(database.message.updateMany).not.toHaveBeenCalled();
  });

  it('rejects group member management by non-admins', async () => {
    database.conversationMember.findFirst.mockResolvedValue({
      role: 'MEMBER',
      conversation: { id: 'conversation', type: 'GROUP', members: [{ userId: 'member' }] },
    });
    await expect(service.addMember('member', 'conversation', 'new-user'))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it('allows the group owner to add members even if their member role is not ADMIN', async () => {
    database.conversationMember.findFirst.mockResolvedValue({
      role: 'MEMBER',
      conversation: { id: 'conversation', type: 'GROUP', createdById: 'owner', members: [{ userId: 'owner' }] },
    });
    database.user.findUnique.mockResolvedValue({ id: 'new-user' });
    database.conversationMember.upsert.mockResolvedValue({});
    await expect(service.addMember('owner', 'conversation', 'new-user')).resolves.toEqual({ added: true });
    expect(database.conversationMember.upsert).toHaveBeenCalled();
  });

  it('allows a group admin to add members directly', async () => {
    database.conversationMember.findFirst.mockResolvedValue({
      role: 'ADMIN',
      conversation: { id: 'conversation', type: 'GROUP', createdById: 'owner', members: [{ userId: 'admin' }] },
    });
    database.user.findUnique.mockResolvedValue({ id: 'new-user' });
    database.conversationMember.upsert.mockResolvedValue({});
    await expect(service.addMember('admin', 'conversation', 'new-user')).resolves.toEqual({ added: true });
    expect(database.conversationMember.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { conversationId_userId: { conversationId: 'conversation', userId: 'new-user' } },
    }));
  });

  it('restores a former group member as MEMBER instead of restoring stale admin privileges', async () => {
    database.conversationMember.findFirst
      .mockResolvedValueOnce({
        role: 'ADMIN',
        conversation: { id: 'conversation', type: 'GROUP', createdById: 'owner', members: [{ userId: 'owner' }] },
      })
      .mockResolvedValueOnce({ leftAt: new Date(), archivedAt: null });
    database.user.findUnique.mockResolvedValue({ id: 'former-admin' });
    database.conversationMember.upsert.mockResolvedValue({});
    await expect(service.addMember('owner', 'conversation', 'former-admin')).resolves.toEqual({ added: true });
    expect(database.conversationMember.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ role: 'MEMBER' }),
      update: expect.objectContaining({ role: 'MEMBER', leftAt: null, archivedAt: null }),
    }));
  });

  it('enforces the 50-member limit when adding a group member', async () => {
    database.conversationMember.findFirst.mockResolvedValue({
      role: 'ADMIN',
      conversation: {
        id: 'conversation',
        type: 'GROUP',
        createdById: 'owner',
        members: Array.from({ length: 50 }, (_, index) => ({ userId: `member-${index}` })),
      },
    });
    database.user.findUnique.mockResolvedValue({ id: 'new-user' });
    await expect(service.addMember('owner', 'conversation', 'new-user'))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(database.conversationMember.upsert).not.toHaveBeenCalled();
  });

  it('prevents a regular member from renaming a group', async () => {
    database.conversationMember.findFirst.mockResolvedValue({
      role: 'MEMBER',
      conversation: { id: 'conversation', type: 'GROUP', createdById: 'owner', title: 'Old', members: [{ userId: 'member' }] },
    });
    await expect(service.renameGroup('member', 'conversation', 'New name'))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(database.conversation.update).not.toHaveBeenCalled();
  });

  it('allows the group owner to rename even if their member role is not ADMIN', async () => {
    database.conversationMember.findFirst.mockResolvedValue({
      role: 'MEMBER',
      conversation: { id: 'conversation', type: 'GROUP', createdById: 'owner', title: 'Old', members: [{ userId: 'owner' }] },
    });
    database.conversation.update.mockResolvedValue({ id: 'conversation', title: 'New name' });
    await expect(service.renameGroup('owner', 'conversation', 'New name'))
      .resolves.toEqual({ id: 'conversation', title: 'New name' });
  });

  it('transfers ownership to an active admin when the owner leaves', async () => {
    database.conversationMember.findFirst.mockResolvedValue({
      role: 'ADMIN',
      conversation: { id: 'conversation', type: 'GROUP', createdById: 'owner', members: [{ userId: 'owner' }] },
    });
    const tx = {
      conversationMember: {
        findMany: jest.fn().mockResolvedValue([
          { userId: 'ordinary-member', role: 'MEMBER' },
          { userId: 'admin-successor', role: 'ADMIN' },
        ]),
        update: jest.fn().mockResolvedValue({}),
      },
      conversation: { update: jest.fn().mockResolvedValue({}), delete: jest.fn() },
    };
    database.$transaction.mockImplementation(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx));
    await expect(service.leaveGroup('owner', 'conversation')).resolves.toEqual({ left: true, deleted: false });
    expect(tx.conversation.update).toHaveBeenCalledWith({
      where: { id: 'conversation' }, data: { createdById: 'admin-successor' },
    });
    expect(tx.conversationMember.update).toHaveBeenCalled();
    expect(tx.conversation.delete).not.toHaveBeenCalled();
  });

  it('allows only the owner to delete a group', async () => {
    database.conversationMember.findFirst.mockResolvedValue({
      role: 'ADMIN',
      conversation: { id: 'conversation', type: 'GROUP', createdById: 'owner', members: [{ userId: 'admin' }] },
    });
    await expect(service.deleteGroup('admin', 'conversation')).rejects.toBeInstanceOf(ForbiddenException);
    expect(database.conversation.delete).not.toHaveBeenCalled();
  });

  it('rejects unsupported chat list filters', async () => {
    await expect(service.listConversations('viewer', undefined, '30', undefined, 'received_calls'))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(database.conversation.findMany).not.toHaveBeenCalled();
  });

  it('bounds chat list search input', async () => {
    await expect(service.listConversations('viewer', undefined, '30', 'x'.repeat(101), 'inbox'))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(database.conversation.findMany).not.toHaveBeenCalled();
  });

  it('applies group and text search filters to chat list queries', async () => {
    database.conversation.findMany.mockResolvedValue([]);
    await service.listConversations('viewer', undefined, '30', 'alice', 'groups');
    expect(database.conversation.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        AND: expect.arrayContaining([
          { type: 'GROUP' },
          expect.objectContaining({ OR: expect.arrayContaining([
            { title: { contains: 'alice', mode: 'insensitive' } },
          ]) }),
        ]),
      }),
    }));
  });



  describe('relationship authorization', () => {
    const response = (payload: unknown, ok = true) => ({
      ok,
      json: async () => payload,
    }) as Response;

    afterEach(() => jest.restoreAllMocks());

    it('verifies identity and reciprocal friendship before direct messaging', async () => {
      process.env.SUPABASE_URL = 'https://meetly-test.supabase.co';
      process.env.SUPABASE_ANON_KEY = 'test-anon-key';
      jest.spyOn(global, 'fetch')
        .mockResolvedValueOnce(response({ id: 'viewer' }))
        .mockResolvedValueOnce(response({
          is_friend: true,
          outgoing_pending: false,
          incoming_pending: false,
        }));

      const internal = service as unknown as {
        getRelationshipState: (userId: string, otherUserId: string, token?: string) => Promise<{
          is_friend: boolean; outgoing_pending: boolean; incoming_pending: boolean;
        }>;
      };
      await expect(internal.getRelationshipState('viewer', 'recipient', 'valid-token')).resolves.toEqual({
        is_friend: true,
        outgoing_pending: false,
        incoming_pending: false,
      });
      expect(global.fetch).toHaveBeenCalledTimes(2);
    });

;
  });

  it('bounds message pagination', async () => {
    database.conversationMember.findFirst.mockResolvedValue({
      role: 'MEMBER',
      conversation: { id: 'conversation', type: 'GROUP', members: [{ userId: 'member' }] },
    });
    await expect(service.listMessages('member', 'conversation', undefined, '100'))
      .rejects.toBeInstanceOf(BadRequestException);
  });
});
