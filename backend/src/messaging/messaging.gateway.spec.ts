import { MessagingGateway } from './messaging.gateway';

describe('MessagingGateway', () => {
  const jwt = { verifyAsync: jest.fn() };
  const database = {
    userSession: { findFirst: jest.fn() },
    conversationMember: { findFirst: jest.fn() },
    userBlock: { findFirst: jest.fn() },
  };
  let gateway: MessagingGateway;

  beforeEach(() => {
    jest.clearAllMocks();
    gateway = new MessagingGateway(jwt as never, database as never);
  });

  it('does not join a conversation for a non-member', async () => {
    database.conversationMember.findFirst.mockResolvedValue(null);
    const client = {
      data: { userId: 'outsider' },
      join: jest.fn(),
    };
    await expect(gateway.joinConversation(client as never, { conversationId: 'conversation' }))
      .resolves.toEqual({ joined: false });
    expect(client.join).not.toHaveBeenCalled();
  });

  it('refuses a direct conversation after either participant blocks the other', async () => {
    database.conversationMember.findFirst.mockResolvedValue({
      conversationId: 'conversation',
      conversation: {
        type: 'DIRECT',
        members: [{ userId: 'alice' }, { userId: 'bob' }],
      },
    });
    database.userBlock.findFirst.mockResolvedValue({ blockerId: 'bob' });
    const client = {
      data: { userId: 'alice' },
      join: jest.fn(),
    };
    await expect(gateway.joinConversation(client as never, { conversationId: 'conversation' }))
      .resolves.toEqual({ joined: false });
    expect(client.join).not.toHaveBeenCalled();
  });

  it('allows a direct conversation when neither participant has blocked the other', async () => {
    database.conversationMember.findFirst.mockResolvedValue({
      conversationId: 'conversation',
      conversation: {
        type: 'DIRECT',
        members: [{ userId: 'alice' }, { userId: 'bob' }],
      },
    });
    database.userBlock.findFirst.mockResolvedValue(null);
    const client = {
      data: { userId: 'alice' },
      join: jest.fn().mockResolvedValue(undefined),
    };
    await expect(gateway.joinConversation(client as never, { conversationId: 'conversation' }))
      .resolves.toEqual({ joined: true });
    expect(client.join).toHaveBeenCalledWith('conversation:conversation');
  });
});
