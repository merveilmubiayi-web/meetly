import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DatabaseService } from '../database/database.service';
import { MediaService } from '../media/media.service';
import type { RetentionMode } from './retention.service';

export const POST_TTL_MS = 30 * 86_400_000;
const BATCH = 100;
const MAX_BATCHES = 10;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MEDIA = /^tigris:\/\/(users\/([0-9a-f-]{36})\/[0-9a-f-]{36}\.[a-z0-9]{2,5})$/i;

interface StoryRow { id: string; author_id: string; media_url: string | null; }

interface Row {
  id: string;
  author_id: string;
  media_url: string | null;
  thumbnail_url: string | null;
  post_media: { url: string | null }[];
  comments: { id: string; author_id: string; media_url: string | null }[];
}

/** Publications de plus de 30 jours (Supabase) et leurs fichiers (Tigris). Les publications épinglées sont gardées. */
@Injectable()
export class PostRetentionService {
  private readonly logger = new Logger(PostRetentionService.name);
  private running = false;

  constructor(
    private readonly db: DatabaseService,
    private readonly media: MediaService,
    private readonly config: ConfigService,
  ) {}

  mode(): RetentionMode {
    const value = this.config.get<string>('RETENTION_POSTS_MODE');
    return value === 'delete' || value === 'dry-run' ? value : 'off';
  }

  private held(): string[] {
    const ids = (this.config.get<string>('RETENTION_HOLD_POST_IDS') ?? '').split(',').map((v) => v.trim()).filter(Boolean);
    if (ids.some((id) => !UUID.test(id))) throw new Error('RETENTION_HOLD_POST_IDS invalide');
    return ids;
  }

  private async rest<T>(path: string, method: 'GET' | 'DELETE' = 'GET'): Promise<T> {
    const url = this.config.get<string>('SUPABASE_URL');
    const key = this.config.get<string>('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !key) throw new Error('SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont requis');
    const response = await fetch(`${url}/rest/v1/${path}`, {
      method,
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(20_000),
    });
    // Toute lecture ratée arrête la purge : on n'efface jamais sans avoir vérifié.
    if (!response.ok) throw new Error(`Supabase ${method} ${response.status}`);
    return (method === 'GET' ? await response.json() : null) as T;
  }

  @Cron(CronExpression.EVERY_HOUR)
  async purgePosts(now = new Date()) {
    const mode = this.mode();
    const result = { mode, posts: 0, stories: 0, files: 0, failed: 0 };
    if (mode === 'off' || this.running) return result;
    this.running = true;
    try {
      const skip = this.held();
      const cutoff = new Date(now.getTime() - POST_TTL_MS).toISOString();
      for (let i = 0; i < MAX_BATCHES; i += 1) {
        const exclude = skip.length ? `&id=not.in.(${skip.join(',')})` : '';
        const rows = await this.rest<Row[]>(
          `posts?select=id,author_id,media_url,thumbnail_url,post_media(url),comments(id,author_id,media_url)`
          + `&created_at=lt.${cutoff}&is_pinned=not.is.true${exclude}&order=created_at.asc&limit=${BATCH}`,
        );
        if (!rows.length) break;
        if (mode === 'dry-run') {
          result.posts = rows.length; // premier lot seulement
          result.files = rows.reduce((n, row) => n + this.files(row).size, 0);
          break;
        }
        for (const row of rows) {
          skip.push(row.id);
          try {
            for (const [url, key] of this.files(row)) {
              if (await this.usedElsewhere(row.id, url, key)) continue;
              await this.media.deleteObject(key);
              await this.db.mediaAsset.deleteMany({ where: { storageKey: key } });
              result.files += 1;
            }
            const comments = row.comments.map((c) => c.id);
            await this.db.contentTranslation.deleteMany({
              where: { contentId: { in: [row.id, ...comments] }, contentType: { in: ['post', 'comment'] } },
            });
            await this.rest(`posts?id=eq.${row.id}`, 'DELETE');
            result.posts += 1;
          } catch (error) {
            result.failed += 1;
            this.logger.warn(`Publication ${row.id} conservée : ${(error as Error).message}`);
          }
        }
      }
      const stories = await this.purgeStories(now, mode);
      result.stories = stories.stories;
      result.files += stories.files;
      result.failed += stories.failed;
      this.logger.log(`Purge des publications et stories : ${JSON.stringify(result)}`);
      return result;
    } finally {
      this.running = false;
    }
  }

  private async purgeStories(now: Date, mode: RetentionMode) {
    const result = { stories: 0, files: 0, failed: 0 };
    const cutoff = new Date(now.getTime() - POST_TTL_MS).toISOString();
    const skip: string[] = [];
    for (let batch = 0; batch < MAX_BATCHES; batch += 1) {
      const exclude = skip.length ? `&id=not.in.(${skip.join(',')})` : '';
      const rows = await this.rest<StoryRow[]>(
        `stories?select=id,author_id,media_url&created_at=lt.${cutoff}`
        + `&order=created_at.asc&limit=${BATCH}${exclude}`,
      );
      if (!rows.length) break;
      if (mode === 'dry-run') {
        result.stories = rows.length;
        result.files = rows.filter((row) => {
          const match = row.media_url?.match(MEDIA);
          return Boolean(match && match[2].toLowerCase() === row.author_id.toLowerCase());
        }).length;
        break;
      }
      for (const row of rows) {
        skip.push(row.id);
        try {
          const match = row.media_url?.match(MEDIA);
          if (match && match[2].toLowerCase() === row.author_id.toLowerCase()) {
            if (!(await this.usedElsewhere(row.id, row.media_url!, match[1]))) {
              await this.media.deleteObject(match[1]);
              await this.db.mediaAsset.deleteMany({ where: { storageKey: match[1] } });
              result.files += 1;
            }
          }
          await this.rest(`stories?id=eq.${row.id}`, 'DELETE');
          result.stories += 1;
        } catch (error) {
          result.failed += 1;
          this.logger.warn(`Story ${row.id} conservée : ${(error as Error).message}`);
        }
      }
    }
    return result;
  }

  /** Seuls les fichiers rangés au nom de l'auteur sont concernés : personne ne fait effacer ceux d'un autre. */
  private files(row: Row): Map<string, string> {
    const found = new Map<string, string>();
    const add = (url: string | null, owner: string) => {
      const match = url?.match(MEDIA);
      if (match && match[2].toLowerCase() === owner.toLowerCase()) found.set(url!, match[1]);
    };
    [row.media_url, row.thumbnail_url, ...row.post_media.map((m) => m.url)].forEach((u) => add(u, row.author_id));
    row.comments.forEach((c) => add(c.media_url, c.author_id));
    return found;
  }

  private async usedElsewhere(postId: string, url: string, key: string): Promise<boolean> {
    const value = encodeURIComponent(`"${url}"`);
    const checks = [
      `posts?select=id&id=neq.${postId}&or=(media_url.eq.${value},thumbnail_url.eq.${value})`,
      `post_media?select=id&post_id=neq.${postId}&url=eq.${value}`,
      `comments?select=id&post_id=neq.${postId}&media_url=eq.${value}`,
      `stories?select=id&media_url=eq.${value}&expires_at=gt.${new Date().toISOString()}`,
      `profiles?select=id&or=(avatar_url.eq.${value},cover_url.eq.${value})`,
    ];
    for (const path of checks) {
      if ((await this.rest<unknown[]>(`${path}&limit=1`)).length) return true;
    }
    return (await this.db.messageAttachment.count({ where: { storageKey: key } })) > 0;
  }
}
