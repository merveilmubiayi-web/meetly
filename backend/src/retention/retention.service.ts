import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DatabaseService } from '../database/database.service';
import { MediaService } from '../media/media.service';

export const MESSAGE_TTL_MS = 72 * 60 * 60 * 1000;
const BATCH = 100;
const MAX_BATCHES = 20;

/** off (défaut) : rien. dry-run : compte sans effacer. delete : efface définitivement. */
export type RetentionMode = 'off' | 'dry-run' | 'delete';

@Injectable()
export class RetentionService {
  private readonly logger = new Logger(RetentionService.name);
  private running = false;

  constructor(
    private readonly db: DatabaseService,
    private readonly media: MediaService,
    private readonly config: ConfigService,
  ) {}

  mode(): RetentionMode {
    const value = this.config.get<string>('RETENTION_MESSAGES_MODE');
    return value === 'delete' || value === 'dry-run' ? value : 'off';
  }

  policy() {
    return { messagesHours: this.mode() === 'delete' ? MESSAGE_TTL_MS / 3_600_000 : null };
  }

  /** Conversations gelées (signalement, litige, obligation légale). */
  private held(): string[] {
    const ids = (this.config.get<string>('RETENTION_HOLD_CONVERSATION_IDS') ?? '').split(',').map((v) => v.trim()).filter(Boolean);
    // Une liste mal saisie doit bloquer la purge, pas être ignorée.
    if (ids.some((id) => !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))) {
      throw new Error('RETENTION_HOLD_CONVERSATION_IDS invalide');
    }
    return ids;
  }

  @Cron(CronExpression.EVERY_HOUR)
  async purgeMessages(now = new Date()) {
    const mode = this.mode();
    const result = { mode, messages: 0, files: 0, failed: 0 };
    if (mode === 'off' || this.running) return result;
    this.running = true;
    try {
      const where = {
        createdAt: { lt: new Date(now.getTime() - MESSAGE_TTL_MS) },
        conversationId: { notIn: this.held() },
      };
      if (mode === 'dry-run') {
        result.messages = await this.db.message.count({ where });
        result.files = await this.db.messageAttachment.count({ where: { message: where } });
      } else {
        const skip: string[] = [];
        for (let i = 0; i < MAX_BATCHES; i += 1) {
          const messages = await this.db.message.findMany({
            where: { ...where, id: { notIn: skip } },
            orderBy: { createdAt: 'asc' },
            take: BATCH,
            select: {
              id: true,
              attachments: {
                select: { storageKey: true, mediaAsset: { select: { id: true, postMedia: { select: { id: true } }, story: { select: { id: true } } } } },
              },
            },
          });
          if (!messages.length) break;
          const done: string[] = [];
          const assets: string[] = [];
          for (const message of messages) {
            try {
              // Le fichier d'abord : en cas d'échec, le message reste et sera repris.
              for (const file of message.attachments) {
                if (file.mediaAsset?.postMedia || file.mediaAsset?.story) continue;
                const shared = await this.db.messageAttachment.count({
                  where: { storageKey: file.storageKey, messageId: { not: message.id } },
                });
                if (shared) continue;
                await this.media.deleteObject(file.storageKey);
                result.files += 1;
                if (file.mediaAsset) assets.push(file.mediaAsset.id);
              }
              done.push(message.id);
            } catch (error) {
              result.failed += 1;
              skip.push(message.id);
              this.logger.warn(`Fichier non supprimé : ${(error as Error).message}`);
            }
          }
          if (!done.length) continue;
          await this.db.$transaction([
            this.db.contentTranslation.deleteMany({ where: { contentType: 'message', contentId: { in: done } } }),
            this.db.message.deleteMany({ where: { id: { in: done } } }),
            this.db.mediaAsset.deleteMany({ where: { id: { in: assets } } }),
          ]);
          result.messages += done.length;
        }
      }
      this.logger.log(`Purge des messages : ${JSON.stringify(result)}`);
      return result;
    } finally {
      this.running = false;
    }
  }
}
