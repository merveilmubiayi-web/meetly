import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  ConnectedSocket,
  MessageBody,
} from '@nestjs/websockets';
import { JwtService } from '@nestjs/jwt';
import { Server, Socket } from 'socket.io';
import { DatabaseService } from '../database/database.service';

type AuthSocket = Socket & { data: { userId?: string; sessionId?: string } };

@WebSocketGateway({
  namespace: '/messaging',
  cors: {
    origin: (process.env.CORS_ORIGINS ?? '').split(',').map((value) => value.trim()).filter(Boolean),
    credentials: true,
  },
})
export class MessagingGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly jwt: JwtService,
    private readonly database: DatabaseService,
  ) {}

  async handleConnection(client: AuthSocket): Promise<void> {
    const token = client.handshake.auth?.token as string | undefined;
    if (!token) {
      client.disconnect(true);
      return;
    }
    try {
      const payload = await this.jwt.verifyAsync<{ sub: string; sid: string; typ: string }>(token, {
        algorithms: ['HS256'],
      });
      if (payload.typ !== 'access' || !payload.sub || !payload.sid) {
        client.disconnect(true);
        return;
      }
      const session = await this.database.userSession.findFirst({
        where: {
          id: payload.sid,
          userId: payload.sub,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        select: { id: true },
      });
      if (!session) {
        client.disconnect(true);
        return;
      }
      client.data.userId = payload.sub;
      client.data.sessionId = payload.sid;
      await client.join(`user:${payload.sub}`);
    } catch {
      client.disconnect(true);
    }
  }

  handleDisconnect(): void {
    // Socket.IO automatically removes the socket from all rooms.
  }

  @SubscribeMessage('conversation:join')
  async joinConversation(
    @ConnectedSocket() client: AuthSocket,
    @MessageBody() payload: { conversationId?: string },
  ): Promise<{ joined: boolean }> {
    const userId = client.data.userId;
    const conversationId = payload?.conversationId;
    if (!userId || !conversationId) return { joined: false };

    const member = await this.database.conversationMember.findFirst({
      where: { conversationId, userId, leftAt: null },
      select: {
        conversationId: true,
        conversation: {
          select: {
            type: true,
            members: {
              where: { leftAt: null },
              select: { userId: true },
            },
          },
        },
      },
    });
    if (!member) return { joined: false };

    // A direct conversation must stop broadcasting immediately after either
    // participant blocks the other, including already-authenticated sockets.
    if (member.conversation.type === 'DIRECT') {
      const otherIds = member.conversation.members
        .map((item) => item.userId)
        .filter((id) => id !== userId);
      if (otherIds.length !== 1) return { joined: false };
      const blocked = await this.database.userBlock.findFirst({
        where: {
          OR: [
            { blockerId: userId, blockedId: otherIds[0] },
            { blockerId: otherIds[0], blockedId: userId },
          ],
        },
        select: { blockerId: true },
      });
      if (blocked) return { joined: false };
    }

    await client.join(`conversation:${conversationId}`);
    return { joined: true };
  }

  removeUserFromConversation(conversationId: string, userId: string): void {
    this.server?.in(`user:${userId}`).socketsLeave(`conversation:${conversationId}`);
  }

  emitNewMessage(conversationId: string, message: unknown): void {
    this.server?.to(`conversation:${conversationId}`).emit('message:new', message);
  }

  emitMessageUpdated(conversationId: string, message: unknown): void {
    this.server?.to(`conversation:${conversationId}`).emit('message:updated', message);
  }

  emitReceipt(conversationId: string, receipt: unknown): void {
    this.server?.to(`conversation:${conversationId}`).emit('message:receipt', receipt);
  }
}
