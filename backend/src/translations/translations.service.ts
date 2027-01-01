import { createHash } from 'node:crypto';
import { BadGatewayException, BadRequestException, ForbiddenException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DatabaseService } from '../database/database.service';
import { RedisService } from '../redis/redis.service';
import { TranslateTextDto } from './dto/translate-text.dto';

type DeepLLanguage = { language: string; name: string; supportsTarget: boolean };
type DeepLResponse = { translations?: Array<{ detected_source_language?: string; text?: string }> };
const CACHE_TTL_SECONDS = 60 * 60 * 24 * 30;
const LANGUAGES_CACHE_KEY = 'meetly:translations:deepl:languages:v1';
const LANGUAGE_CODES: Record<string, string> = { fr: 'FR', en: 'EN-US', es: 'ES', pt: 'PT-PT', de: 'DE', it: 'IT', ar: 'AR', zh: 'ZH-HANS' };

@Injectable()
export class TranslationsService {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly supabaseUrl: string;
  private readonly supabaseAnonKey: string;
  constructor(config: ConfigService, private readonly database: DatabaseService, private readonly redis: RedisService) {
    this.apiKey = config.get<string>('DEEPL_AUTH_KEY', '');
    const configuredSupabaseUrl = config.get<string>('SUPABASE_URL', '');
    this.supabaseUrl = configuredSupabaseUrl.endsWith('/') ? configuredSupabaseUrl.slice(0, -1) : configuredSupabaseUrl;
    this.supabaseAnonKey = config.get<string>('SUPABASE_ANON_KEY', '');
    const configuredBaseUrl = config.get<string>('DEEPL_API_BASE_URL', '');
    const defaultBaseUrl = this.apiKey.endsWith(':fx') ? 'https://api-free.deepl.com' : 'https://api.deepl.com';
    const baseUrl = configuredBaseUrl || defaultBaseUrl;
    this.baseUrl = baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl;
  }

  private hash(text: string): string { return createHash('sha256').update(text, 'utf8').digest('hex'); }

  private async assertSupabaseContentAccess(userId: string, input: TranslateTextDto, supabaseAccessToken?: string): Promise<void> {
    if (!supabaseAccessToken || !this.supabaseUrl || !this.supabaseAnonKey) {
      throw new ForbiddenException('Content translation is not permitted');
    }
    const headers = {
      apikey: this.supabaseAnonKey,
      Authorization: 'Bearer ' + supabaseAccessToken,
      Accept: 'application/json',
    };
    let authResponse: Response;
    try {
      authResponse = await fetch(this.supabaseUrl + '/auth/v1/user', { headers, signal: AbortSignal.timeout(8000) });
    } catch {
      throw new ServiceUnavailableException('Content permissions could not be verified');
    }
    if (!authResponse.ok) throw new ForbiddenException('Content translation is not permitted');
    const authUser = await authResponse.json() as { id?: string };
    if (authUser.id !== userId) throw new ForbiddenException('Content translation is not permitted');

    const tableByType: Record<string, string> = {
      message: 'messages',
      post: 'posts',
      comment: 'comments',
      story: 'stories',
      live_comment: 'live_comments',
      profile: 'profiles',
      notification: 'notifications',
    };
    const selectByType: Record<string, string> = {
      message: 'id,body,deleted_at,sender_id',
      post: 'id,text,caption,deleted_at,is_story',
      comment: 'id,text,body,deleted_at',
      story: 'id,caption,expires_at',
      live_comment: 'id,body,deleted_at',
      profile: 'id,bio',
      notification: 'id,message,recipient_id',
    };
    const table = tableByType[input.contentType];
    if (!table) throw new BadRequestException('Unsupported content type');
    const query = new URLSearchParams({ id: 'eq.' + input.contentId, select: selectByType[input.contentType] });
    let response: Response;
    try {
      response = await fetch(this.supabaseUrl + '/rest/v1/' + table + '?' + query.toString(), {
        headers,
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      throw new ServiceUnavailableException('Content permissions could not be verified');
    }
    if (!response.ok) throw new ServiceUnavailableException('Content permissions could not be verified');
    const rows = await response.json() as Array<Record<string, unknown>>;
    const row = rows[0];
    if (!row || row.deleted_at) throw new ForbiddenException('Content translation is not permitted');
    const matchesText = input.contentType === 'post'
      ? row.text === input.text || row.caption === input.text
      : input.contentType === 'comment'
        ? row.text === input.text || row.body === input.text
        : input.contentType === 'story'
          ? row.caption === input.text && new Date(String(row.expires_at)).getTime() > Date.now()
          : input.contentType === 'profile'
            ? row.bio === input.text
            : input.contentType === 'notification'
              ? row.message === input.text && row.recipient_id === userId
              : row.body === input.text;
    if (!matchesText || (input.contentType === 'post' && row.is_story === true)) {
      throw new ForbiddenException('Content translation is not permitted');
    }
  }

  private async assertContentAccess(userId: string, input: TranslateTextDto, supabaseAccessToken?: string): Promise<void> {
    if (!input.contentId) throw new BadRequestException('contentId is required for protected content');

    const authorNotBlocked = {
      NOT: [
        { author: { blocksInitiated: { some: { blockedId: userId } } } },
        { author: { blocksReceived: { some: { blockerId: userId } } } },
      ],
    };
    const visiblePost = {
      OR: [
        { authorId: userId },
        { visibility: 'PUBLIC' as const, author: { isPublic: true } },
        { visibility: 'FOLLOWERS' as const, author: { followers: { some: { followerId: userId, status: 'ACCEPTED' as const } } } },
      ],
    };

    if (input.contentType === 'message' || input.contentType === 'poll') {
      const isPoll = input.contentType === 'poll';
      const message = await this.database.message.findFirst({
        where: {
          id: input.contentId,
          ...(!isPoll ? { body: input.text } : {}),
          deletedAt: null,
          conversation: { members: { some: { userId, leftAt: null } } },
        },
        select: { id: true, senderId: true, ...(isPoll ? { body: true } : {}) },
      });
      if (!message) {
        if (isPoll) throw new ForbiddenException('Poll translation is not permitted');
        return this.assertSupabaseContentAccess(userId, input, supabaseAccessToken);
      }
      if (isPoll) {
        let pollData: { question?: string; options?: Array<{ text?: string }> } | null = null;
        try {
          pollData = JSON.parse(String((message as { body?: string }).body || '')) as { question?: string; options?: Array<{ text?: string }> };
        } catch { pollData = null; }
        const options = Array.isArray(pollData?.options) ? pollData.options : [];
        const pollTexts = [pollData?.question, ...options.map((option) => option.text)]
          .filter((value): value is string => typeof value === 'string');
        if (!pollTexts.includes(input.text)) throw new ForbiddenException('Poll translation is not permitted');
      }
      if (message.senderId !== userId) {
        const blocked = await this.database.userBlock.findFirst({
          where: {
            OR: [
              { blockerId: userId, blockedId: message.senderId },
              { blockerId: message.senderId, blockedId: userId },
            ],
          },
          select: { blockerId: true },
        });
        if (blocked) throw new ForbiddenException('Message translation is not permitted');
      }
      return;
    }

    if (input.contentType === 'live_comment' || input.contentType === 'profile' || input.contentType === 'notification') return this.assertSupabaseContentAccess(userId, input, supabaseAccessToken);

    if (input.contentType === 'post') {
      const post = await this.database.post.findFirst({
        where: { id: input.contentId, text: input.text, deletedAt: null, AND: [visiblePost, authorNotBlocked] },
        select: { id: true },
      });
      if (!post) return this.assertSupabaseContentAccess(userId, input, supabaseAccessToken);
      return;
    }

    if (input.contentType === 'comment') {
      const comment = await this.database.comment.findFirst({
        where: {
          id: input.contentId,
          text: input.text,
          deletedAt: null,
          AND: [authorNotBlocked],
          post: { deletedAt: null, AND: [visiblePost, authorNotBlocked] },
        },
        select: { id: true },
      });
      if (!comment) return this.assertSupabaseContentAccess(userId, input, supabaseAccessToken);
      return;
    }

    const story = await this.database.story.findFirst({
      where: {
        id: input.contentId,
        caption: input.text,
        expiresAt: { gt: new Date() },
        AND: [visiblePost, authorNotBlocked],
      },
      select: { id: true },
    });
    if (!story) return this.assertSupabaseContentAccess(userId, input, supabaseAccessToken);
  }

  async getSupportedLanguageCodes(): Promise<string[]> {
    const languages = await this.getLanguages();
    return Object.entries(LANGUAGE_CODES)
      .filter(([, code]) => languages.some((item) => item.supportsTarget && (item.language.toUpperCase() === code || item.language.toUpperCase().startsWith(code + '-'))))
      .map(([appCode]) => appCode);
  }

  private async getLanguages(): Promise<DeepLLanguage[]> {
    const cached = await this.redis.getJson<DeepLLanguage[]>(LANGUAGES_CACHE_KEY);
    if (cached?.length) return cached;
    if (!this.apiKey) throw new ServiceUnavailableException('Translation service is not configured');
    const response = await fetch(this.baseUrl + '/v3/languages?resource=translate_text', { headers: { Authorization: 'DeepL-Auth-Key ' + this.apiKey } });
    if (!response.ok) throw new ServiceUnavailableException('Translation language catalog is temporarily unavailable');
    const rows = await response.json() as Array<{ lang?: string; name?: string; usable_as_target?: boolean }>;
    const languages = rows.filter((row) => row.lang && row.name).map((row) => ({ language: row.lang!, name: row.name!, supportsTarget: row.usable_as_target === true }));
    await this.redis.setJson(LANGUAGES_CACHE_KEY, languages, 6 * 60 * 60);
    return languages;
  }

  async translate(userId: string, input: TranslateTextDto, supabaseAccessToken?: string) {
    const text = input.text.trim();
    if (!text) throw new BadRequestException('Text cannot be empty');
    const rate = await this.redis.incrementRateLimit('content-translation:' + userId, 60_000, 120, 60_000);
    if (rate?.isBlocked) throw new ServiceUnavailableException('Translation rate limit reached');
    await this.assertContentAccess(userId, { ...input, text }, supabaseAccessToken);
    const target = LANGUAGE_CODES[input.targetLanguage.split('-')[0]];
    if (!target) throw new BadRequestException('Unsupported target language');
    const languages = await this.getLanguages();
    const targetEntry = languages.find((item) => item.language.toUpperCase() === target || item.language.toUpperCase().startsWith(target + '-'));
    if (!targetEntry?.supportsTarget) throw new BadRequestException('This language is not currently available in the configured DeepL API plan');
    const sourceHash = this.hash(input.contentType === 'message' ? 'message:' + input.contentId + ':' + text : input.contentType + ':' + text);
    const ttlSeconds = (input.contentType === 'message' || input.contentType === 'notification') ? 60 * 60 * 24 * 7 : (input.contentType === 'story' || input.contentType === 'live_comment') ? 60 * 60 * 24 : CACHE_TTL_SECONDS;
    const redisKey = 'meetly:translation:v1:' + sourceHash + ':' + targetEntry.language;
    const redisCached = await this.redis.getJson<{ translatedText: string; sourceLanguage: string | null }>(redisKey);
    if (redisCached) return { ...redisCached, targetLanguage: targetEntry.language, provider: 'deepl', cached: true };
    const cached = (input.contentType === 'message' || input.contentType === 'notification') ? null : await this.database.contentTranslation.findUnique({ where: { sourceHash_targetLanguage_provider: { sourceHash, targetLanguage: targetEntry.language, provider: 'deepl' } } });
    if (cached && cached.expiresAt > new Date()) {
      const value = { translatedText: cached.translatedText, sourceLanguage: cached.sourceLanguage };
      await this.redis.setJson(redisKey, value, ttlSeconds);
      return { ...value, targetLanguage: targetEntry.language, provider: 'deepl', cached: true };
    }
    if (!this.apiKey) throw new ServiceUnavailableException('Translation service is not configured');
    const protectedTokens: string[] = [];
    const protectedText = text.replace(new RegExp('https?://[^\\s]+|www\\.[^\\s]+|@[A-Za-z0-9_.-]+|\\{[A-Za-z0-9_]+\\}', 'g'), (token) => {
      const marker = 'MEETLYTOKEN' + protectedTokens.length + 'X';
      protectedTokens.push(token);
      return marker;
    });
    let response: Response;
    try {
      response = await fetch(this.baseUrl + '/v2/translate', { method: 'POST', headers: { Authorization: 'DeepL-Auth-Key ' + this.apiKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ text: [protectedText], target_lang: targetEntry.language }), signal: AbortSignal.timeout(12000) });
    } catch {
      throw new ServiceUnavailableException('Translation provider is temporarily unreachable');
    }
    if (!response.ok) {
      if (response.status === 456) throw new ServiceUnavailableException('DeepL API usage limit reached');
      if (response.status === 429) throw new ServiceUnavailableException('DeepL API rate limit reached');
      throw new BadGatewayException('Translation provider rejected the request');
    }
    const payload = await response.json() as DeepLResponse;
    const result = payload.translations?.[0];
    if (!result?.text) throw new BadGatewayException('Translation provider returned an empty result');
    const restoredText = protectedTokens.reduce((value, token, index) => value.replace('MEETLYTOKEN' + index + 'X', token), result.text);
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);
    if (input.contentType !== 'message' && input.contentType !== 'notification') {
      await this.database.contentTranslation.upsert({
        where: { sourceHash_targetLanguage_provider: { sourceHash, targetLanguage: targetEntry.language, provider: 'deepl' } },
        create: { sourceHash, sourceLanguage: result.detected_source_language ?? null, targetLanguage: targetEntry.language, sourceText: null, translatedText: restoredText, contentType: input.contentType, contentId: input.contentId, provider: 'deepl', expiresAt },
        update: { sourceLanguage: result.detected_source_language ?? null, translatedText: restoredText, sourceText: null, contentType: input.contentType, contentId: input.contentId, expiresAt },
      });
    }
    await this.redis.setJson(redisKey, { translatedText: restoredText, sourceLanguage: result.detected_source_language ?? null }, ttlSeconds);
    return { translatedText: restoredText, sourceLanguage: result.detected_source_language ?? null, targetLanguage: targetEntry.language, provider: 'deepl', cached: false };
  }
  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  async purgeExpiredTranslations(): Promise<void> {
    await this.database.contentTranslation.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  }

  async translateLiveComment(userId: string, input: { text: string; targetLanguage: string }) {
    const text = input.text.trim();
    if (!text) throw new BadRequestException('Text cannot be empty');
    const targetCode = LANGUAGE_CODES[input.targetLanguage.split('-')[0]];
    if (!targetCode) throw new BadRequestException('Unsupported target language');
    const rate = await this.redis.incrementRateLimit('live-comment-translation:' + userId, 60_000, 120, 60_000);
    if (rate?.isBlocked) throw new ServiceUnavailableException('Translation rate limit reached');
    const languages = await this.getLanguages();
    const targetEntry = languages.find((item) => item.language.toUpperCase() === targetCode || item.language.toUpperCase().startsWith(targetCode + '-'));
    if (!targetEntry?.supportsTarget) throw new BadRequestException('This language is not currently available in the configured DeepL API plan');
    const sourceHash = this.hash('live_comment:' + text);
    const redisKey = 'meetly:live-comment:v1:' + sourceHash + ':' + targetEntry.language;
    const cached = await this.redis.getJson<{ translatedText: string; sourceLanguage: string | null }>(redisKey);
    if (cached) return { ...cached, targetLanguage: targetEntry.language, provider: 'deepl', cached: true };
    if (!this.apiKey) throw new ServiceUnavailableException('Translation service is not configured');
    const protectedTokens: string[] = [];
    const protectedText = text.replace(/https?:\/\/[^\s]+|www\.[^\s]+|@[A-Za-z0-9_.-]+|\{[A-Za-z0-9_]+\}/g, (token) => {
      const marker = 'MEETLYTOKEN' + protectedTokens.length + 'X';
      protectedTokens.push(token);
      return marker;
    });
    let response: Response;
    try {
      response = await fetch(this.baseUrl + '/v2/translate', {
        method: 'POST',
        headers: { Authorization: 'DeepL-Auth-Key ' + this.apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: [protectedText], target_lang: targetEntry.language }),
        signal: AbortSignal.timeout(12000),
      });
    } catch {
      throw new ServiceUnavailableException('Translation provider is temporarily unreachable');
    }
    if (!response.ok) {
      if (response.status === 456) throw new ServiceUnavailableException('DeepL API usage limit reached');
      if (response.status === 429) throw new ServiceUnavailableException('DeepL API rate limit reached');
      throw new BadGatewayException('Translation provider rejected the request');
    }
    const payload = await response.json() as DeepLResponse;
    const result = payload.translations?.[0];
    if (!result?.text) throw new BadGatewayException('Translation provider returned an empty result');
    const translatedText = protectedTokens.reduce((value, token, index) => value.replace('MEETLYTOKEN' + index + 'X', token), result.text);
    const value = { translatedText, sourceLanguage: result.detected_source_language ?? null };
    await this.redis.setJson(redisKey, value, 60 * 60 * 24);
    return { ...value, targetLanguage: targetEntry.language, provider: 'deepl', cached: false };
  }

  async translateInterface(userId: string, targetLanguageInput: string, texts: string[]) {
    const targetCode = LANGUAGE_CODES[targetLanguageInput.split('-')[0]];
    if (!targetCode) throw new BadRequestException('Unsupported interface language');
    const uniqueTexts = [...new Set(texts.map((value) => value.trim()).filter(Boolean))].slice(0, 50);
    if (!uniqueTexts.length) return { translations: [] as string[] };
    const rate = await this.redis.incrementRateLimit('interface-translation:' + userId, 60_000, 30, 60_000);
    if (rate?.isBlocked) throw new ServiceUnavailableException('Interface translation rate limit reached');
    const languages = await this.getLanguages();
    const targetEntry = languages.find((item) => item.language.toUpperCase() === targetCode || item.language.toUpperCase().startsWith(targetCode + '-'));
    if (!targetEntry?.supportsTarget) throw new BadRequestException('This language is not currently available in the configured DeepL API plan');
    const hashes = uniqueTexts.map((text) => this.hash('interface:' + text));
    const translated = new Map<string, string>();
    const redisValues = await Promise.all(hashes.map((hash) =>
      this.redis.getJson<{ translatedText: string }>('meetly:interface:v1:' + hash + ':' + targetEntry.language),
    ));
    redisValues.forEach((value, index) => {
      if (value?.translatedText) translated.set(hashes[index], value.translatedText);
    });
    const missingHashes = hashes.filter((hash) => !translated.has(hash));
    if (missingHashes.length) {
      const existing = await this.database.contentTranslation.findMany({
        where: { sourceHash: { in: missingHashes }, targetLanguage: targetEntry.language, provider: 'deepl', expiresAt: { gt: new Date() } },
        select: { sourceHash: true, translatedText: true },
      });
      existing.forEach((item) => translated.set(item.sourceHash, item.translatedText));
      await Promise.all(existing.map((item) =>
        this.redis.setJson('meetly:interface:v1:' + item.sourceHash + ':' + targetEntry.language, { translatedText: item.translatedText }, CACHE_TTL_SECONDS),
      ));
    }
    const missing = uniqueTexts.filter((text, index) => !translated.has(hashes[index]));
    if (missing.length) {
      if (!this.apiKey) throw new ServiceUnavailableException('Translation service is not configured');
      const protectedBatch = missing.map((sourceText) => {
        const tokens: string[] = [];
        const protectedText = sourceText.replace(new RegExp('https?://[^\\\\s]+|www\\\\.[^\\\\s]+|@[A-Za-z0-9_.-]+|\\\\{[A-Za-z0-9_]+\\\\}', 'g'), (token) => {
          const marker = 'MEETLYTOKEN' + tokens.length + 'X';
          tokens.push(token);
          return marker;
        });
        return { sourceText, protectedText, tokens };
      });
      let response: Response;
      try {
        response = await fetch(this.baseUrl + '/v2/translate', {
          method: 'POST',
          headers: { Authorization: 'DeepL-Auth-Key ' + this.apiKey, 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: protectedBatch.map((item) => item.protectedText), target_lang: targetEntry.language }),
          signal: AbortSignal.timeout(15000),
        });
      } catch {
        throw new ServiceUnavailableException('Translation provider is temporarily unreachable');
      }
      if (!response.ok) throw new ServiceUnavailableException('DeepL could not translate the interface strings');
      const payload = await response.json() as DeepLResponse;
      const results = payload.translations ?? [];
      if (results.length !== missing.length) throw new BadGatewayException('Translation provider returned an incomplete result');
      const expiresAt = new Date(Date.now() + CACHE_TTL_SECONDS * 1000);
      await Promise.all(missing.map((sourceText, index) => {
        const result = results[index];
        if (!result?.text) return Promise.resolve();
        const restoredText = protectedBatch[index].tokens.reduce(
          (value, token, tokenIndex) => value.replace('MEETLYTOKEN' + tokenIndex + 'X', token),
          result.text,
        );
        const sourceHash = this.hash('interface:' + sourceText);
        translated.set(sourceHash, restoredText);
        return Promise.all([
          this.database.contentTranslation.upsert({
            where: { sourceHash_targetLanguage_provider: { sourceHash, targetLanguage: targetEntry.language, provider: 'deepl' } },
            create: { sourceHash, sourceLanguage: result.detected_source_language ?? null, targetLanguage: targetEntry.language, sourceText: null, translatedText: restoredText, contentType: 'interface', provider: 'deepl', expiresAt },
            update: { sourceLanguage: result.detected_source_language ?? null, sourceText: null, translatedText: restoredText, contentType: 'interface', expiresAt },
          }),
          this.redis.setJson('meetly:interface:v1:' + sourceHash + ':' + targetEntry.language, { translatedText: restoredText }, CACHE_TTL_SECONDS),
        ]);
      }));
    }
    return { translations: uniqueTexts.map((text) => translated.get(this.hash('interface:' + text)) ?? text), targetLanguage: targetEntry.language };
  }

}
