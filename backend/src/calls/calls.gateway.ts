import { OnGatewayConnection, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import { JwtService } from '@nestjs/jwt';
import { Server, Socket } from 'socket.io';
import { DatabaseService } from '../database/database.service';

type AuthSocket = Socket & { data: { userId?: string; sessionId?: string } };

@WebSocketGateway({
  namespace: '/calls',
  cors: {
    origin: (process.env.CORS_ORIGINS ?? '').split(',').map((value) => value.trim()).filter(Boolean),
    credentials: true,
  },
})
export class CallsGateway implements OnGatewayConnection {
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

  emitToUser(userId: string, event: string, payload: unknown): void {
    this.server?.to(`user:${userId}`).emit(event, payload);
  }
}
