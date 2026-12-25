import { BadRequestException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { TranslationsService } from './translations.service';
import { TranslateTextDto } from './dto/translate-text.dto';

describe('TranslationsService', () => {
  let service: TranslationsService;
  const database = {
    message: { findFirst: jest.fn() },
    post: { findFirst: jest.fn() },
    comment: { findFirst: jest.fn() },
    story: { findFirst: jest.fn() },
    userBlock: { findFirst: jest.fn() },
    contentTranslation: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      upsert: jest.fn(),
      deleteMany: jest.fn(),
    },
  };
  const redis = {
    getJson: jest.fn(),
    setJson: jest.fn(),
    incrementRateLimit: jest.fn(),
  };
  const config = {
    get: jest.fn((key: string, fallback = '') => {
      if (key === 'DEEPL_AUTH_KEY') return 'test-key:fx';
      if (key === 'SUPABASE_URL') return 'https://example.supabase.co';
      if (key === 'SUPABASE_ANON_KEY') return 'test-anon-key';
      return fallback;
    }),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    redis.getJson.mockResolvedValue(null);
    redis.setJson.mockResolvedValue(true);
    redis.incrementRateLimit.mockResolvedValue({ isBlocked: false });
    database.contentTranslation.findUnique.mockResolvedValue(null);
    database.contentTranslation.findMany.mockResolvedValue([]);
    database.contentTranslation.upsert.mockResolvedValue({});
    database.message.findFirst.mockResolvedValue(null);
    database.post.findFirst.mockResolvedValue(null);
    database.comment.findFirst.mockResolvedValue(null);
    database.story.findFirst.mockResolvedValue(null);
    database.userBlock.findFirst.mockResolvedValue(null);
    service = new TranslationsService(config as never, database as never, redis as never);
    const privateService = service as unknown as {
      getLanguages: () => Promise<Array<{ language: string; name: string; supportsTarget: boolean }>>;
      assertContentAccess: (userId: string, input: TranslateTextDto, token?: string) => Promise<void>;
    };
    jest.spyOn(privateService, 'getLanguages').mockResolvedValue([
      { language: 'FR', name: 'French', supportsTarget: true },
      { language: 'EN-US', name: 'English (American)', supportsTarget: true },
      { language: 'ZH-HANS', name: 'Chinese', supportsTarget: true },
    ]);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('reports only DeepL target languages available to the configured API key', async () => {
    await expect(service.getSupportedLanguageCodes()).resolves.toEqual(['fr', 'en', 'zh']);
  });

  it('serves content translations from Redis before querying PostgreSQL', async () => {
    const privateService = service as unknown as {
      assertContentAccess: (userId: string, input: TranslateTextDto, token?: string) => Promise<void>;
    };
    jest.spyOn(privateService, 'assertContentAccess').mockResolvedValue(undefined);
    redis.getJson.mockResolvedValue({ translatedText: 'Bonjour', sourceLanguage: 'EN' });
    const fetchSpy = jest.spyOn(global, 'fetch');

    const result = await service.translate('user-1', {
      text: 'Hello',
      targetLanguage: 'fr',
      contentType: 'message',
      contentId: '00000000-0000-4000-8000-000000000001',
    });

    expect(result.translatedText).toBe('Bonjour');
    expect(database.contentTranslation.findUnique).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('checks legacy Supabase posts through the authenticated user JWT and RLS', async () => {
    const privateService = service as unknown as {
      assertContentAccess: (userId: string, input: TranslateTextDto, token?: string) => Promise<void>;
    };
    database.post.findFirst.mockResolvedValue(null);
    jest.spyOn(global, 'fetch')
      .mockResolvedValueOnce({ ok: true, json: async () => ({ id: 'user-1' }) } as Response)
      .mockResolvedValueOnce({ ok: true, json: async () => [{ id: 'post-1', text: 'Hello', deleted_at: null, is_story: false }] } as Response);

    await expect(privateService.assertContentAccess('user-1', {
      text: 'Hello',
      targetLanguage: 'fr',
      contentType: 'post',
      contentId: 'post-1',
    }, 'supabase-user-token')).resolves.toBeUndefined();

    expect(global.fetch).toHaveBeenNthCalledWith(2, expect.stringContaining('/rest/v1/posts?'), expect.objectContaining({
      headers: expect.objectContaining({ Authorization: 'Bearer supabase-user-token' }),
    }));
  });

  it('authorizes live comment translations only while the Supabase live-comment row is visible', async () => {
    const privateService = service as unknown as {
      assertContentAccess: (userId: string, input: TranslateTextDto, token?: string) => Promise<void>;
    };
    jest.spyOn(global, 'fetch')
      .mockResolvedValueOnce({ ok: true, json: async () => ({ id: 'user-1' }) } as Response)
      .mockResolvedValueOnce({ ok: true, json: async () => [{ id: 'live-comment-1', body: 'Hello live', deleted_at: null }] } as Response);

    await expect(privateService.assertContentAccess('user-1', {
      text: 'Hello live',
      targetLanguage: 'fr',
      contentType: 'live_comment',
      contentId: 'live-comment-1',
    }, 'supabase-user-token')).resolves.toBeUndefined();

    expect(global.fetch).toHaveBeenNthCalledWith(2, expect.stringContaining('/rest/v1/live_comments?'), expect.anything());
  });

  it('checks profile bio visibility through Supabase RLS before translating it', async () => {
    const privateService = service as unknown as {
      assertContentAccess: (userId: string, input: TranslateTextDto, token?: string) => Promise<void>;
    };
    jest.spyOn(global, 'fetch')
      .mockResolvedValueOnce({ ok: true, json: async () => ({ id: 'user-1' }) } as Response)
      .mockResolvedValueOnce({ ok: true, json: async () => [{ id: 'profile-2', bio: 'Hello profile' }] } as Response);

    await expect(privateService.assertContentAccess('user-1', {
      text: 'Hello profile',
      targetLanguage: 'fr',
      contentType: 'profile',
      contentId: 'profile-2',
    }, 'supabase-user-token')).resolves.toBeUndefined();

    expect(global.fetch).toHaveBeenNthCalledWith(2, expect.stringContaining('/rest/v1/profiles?'), expect.anything());
  });

  it('keeps private message translations in Redis without persisting them to PostgreSQL', async () => {
    const privateService = service as unknown as {
      assertContentAccess: (userId: string, input: TranslateTextDto, token?: string) => Promise<void>;
    };
    jest.spyOn(privateService, 'assertContentAccess').mockResolvedValue(undefined);
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ translations: [{ text: 'Hello there', detected_source_language: 'FR' }] }),
    } as Response);

    const result = await service.translate('user-1', {
      text: 'Bonjour',
      targetLanguage: 'en',
      contentType: 'message',
      contentId: '00000000-0000-4000-8000-000000000003',
    });

    expect(result.translatedText).toBe('Hello there');
    expect(database.contentTranslation.upsert).not.toHaveBeenCalled();
    expect(redis.setJson).toHaveBeenCalledWith(expect.stringContaining('meetly:translation:v1:'), expect.objectContaining({ translatedText: 'Hello there', sourceLanguage: 'FR' }), 60 * 60 * 24 * 7);
  });

  it('keeps private notification translations in Redis without persisting them to PostgreSQL', async () => {
    const privateService = service as unknown as {
      assertContentAccess: (userId: string, input: TranslateTextDto, token?: string) => Promise<void>;
    };
    jest.spyOn(privateService, 'assertContentAccess').mockResolvedValue(undefined);
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ translations: [{ text: 'Alice follows you', detected_source_language: 'FR' }] }),
    } as Response);

    const result = await service.translate('user-1', {
      text: 'Alice vous suit',
      targetLanguage: 'en',
      contentType: 'notification',
      contentId: '00000000-0000-4000-8000-000000000002',
    });

    expect(result.translatedText).toBe('Alice follows you');
    expect(database.contentTranslation.upsert).not.toHaveBeenCalled();
    expect(redis.setJson).toHaveBeenCalledWith(expect.stringContaining('meetly:translation:v1:'), expect.objectContaining({ translatedText: 'Alice follows you', sourceLanguage: 'FR' }), 60 * 60 * 24 * 7);
  });

  it('checks notification ownership through Supabase RLS before translating notification text', async () => {
    const privateService = service as unknown as {
      assertContentAccess: (userId: string, input: TranslateTextDto, token?: string) => Promise<void>;
    };
    jest.spyOn(global, 'fetch')
      .mockResolvedValueOnce({ ok: true, json: async () => ({ id: 'user-1' }) } as Response)
      .mockResolvedValueOnce({ ok: true, json: async () => [{ id: 'notification-1', message: 'Alice vous suit', recipient_id: 'user-1' }] } as Response);

    await expect(privateService.assertContentAccess('user-1', {
      text: 'Alice vous suit',
      targetLanguage: 'en',
      contentType: 'notification',
      contentId: 'notification-1',
    }, 'supabase-user-token')).resolves.toBeUndefined();

    expect(global.fetch).toHaveBeenNthCalledWith(2, expect.stringContaining('/rest/v1/notifications?'), expect.anything());
  });

  it('checks only the sender block relationship for group message translations', async () => {
    const privateService = service as unknown as {
      assertContentAccess: (userId: string, input: TranslateTextDto, token?: string) => Promise<void>;
    };
    database.message.findFirst.mockResolvedValue({ id: 'message-1', senderId: 'sender-1' });
    database.userBlock.findFirst.mockResolvedValue(null);

    await expect(privateService.assertContentAccess('user-1', {
      text: 'Hello group',
      targetLanguage: 'fr',
      contentType: 'message',
      contentId: '00000000-0000-4000-8000-000000000001',
    })).resolves.toBeUndefined();

    expect(database.userBlock.findFirst).toHaveBeenCalledWith({
      where: { OR: [
        { blockerId: 'user-1', blockedId: 'sender-1' },
        { blockerId: 'sender-1', blockedId: 'user-1' },
      ] },
      select: { blockerId: true },
    });
  });

  it('authorizes poll question and option translations from the member conversation message', async () => {
    const privateService = service as unknown as {
      assertContentAccess: (userId: string, input: TranslateTextDto, token?: string) => Promise<void>;
    };
    database.message.findFirst.mockResolvedValue({
      id: 'poll-1',
      senderId: 'user-1',
      body: JSON.stringify({ question: 'Where should we meet?', options: [{ id: 'a', text: 'At the park' }, { id: 'b', text: 'At home' }] }),
    });

    await expect(privateService.assertContentAccess('user-1', {
      text: 'Where should we meet?',
      targetLanguage: 'fr',
      contentType: 'poll',
      contentId: 'poll-1',
    })).resolves.toBeUndefined();
    await expect(privateService.assertContentAccess('user-1', {
      text: 'At the park',
      targetLanguage: 'fr',
      contentType: 'poll',
      contentId: 'poll-1',
    })).resolves.toBeUndefined();
  });

  it('rejects poll translations for text that is not part of the stored poll', async () => {
    const privateService = service as unknown as {
      assertContentAccess: (userId: string, input: TranslateTextDto, token?: string) => Promise<void>;
    };
    database.message.findFirst.mockResolvedValue({
      id: 'poll-1',
      senderId: 'user-1',
      body: JSON.stringify({ question: 'Where should we meet?', options: [{ id: 'a', text: 'At the park' }] }),
    });

    await expect(privateService.assertContentAccess('user-1', {
      text: 'Unrelated text',
      targetLanguage: 'fr',
      contentType: 'poll',
      contentId: 'poll-1',
    })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects translation when the message sender is blocked', async () => {
    const privateService = service as unknown as {
      assertContentAccess: (userId: string, input: TranslateTextDto, token?: string) => Promise<void>;
    };
    database.message.findFirst.mockResolvedValue({ id: 'message-1', senderId: 'sender-1' });
    database.userBlock.findFirst.mockResolvedValue({ blockerId: 'user-1' });

    await expect(privateService.assertContentAccess('user-1', {
      text: 'Blocked sender message',
      targetLanguage: 'fr',
      contentType: 'message',
      contentId: '00000000-0000-4000-8000-000000000001',
    })).rejects.toThrow('Message translation is not permitted');
  });

  it('translates ephemeral live comments and caches them only in Redis', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ translations: [{ text: '你好 @friend https://example.com', detected_source_language: 'EN' }] }),
    } as Response);

    const result = await service.translateLiveComment('user-1', {
      text: 'Hello @friend https://example.com',
      targetLanguage: 'zh',
    });

    expect(result).toEqual({
      translatedText: '你好 @friend https://example.com',
      sourceLanguage: 'EN',
      targetLanguage: 'ZH-HANS',
      provider: 'deepl',
      cached: false,
    });
    expect(fetchSpy).toHaveBeenCalledWith(expect.stringContaining('/v2/translate'), expect.objectContaining({
      body: JSON.stringify({ text: ['Hello MEETLYTOKEN0X MEETLYTOKEN1X'], target_lang: 'ZH-HANS' }),
    }));
    expect(database.contentTranslation.upsert).not.toHaveBeenCalled();
    expect(redis.setJson).toHaveBeenCalledWith(expect.stringContaining('meetly:live-comment:v1:'), expect.objectContaining({
      translatedText: '你好 @friend https://example.com',
      sourceLanguage: 'EN',
    }), 60 * 60 * 24);
  });

  it('serves cached live comment translations without calling DeepL', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');
    redis.getJson.mockResolvedValue({ translatedText: '你好', sourceLanguage: 'EN' });

    const result = await service.translateLiveComment('user-1', {
      text: 'Hello',
      targetLanguage: 'zh',
    });

    expect(result).toEqual({
      translatedText: '你好',
      sourceLanguage: 'EN',
      targetLanguage: 'ZH-HANS',
      provider: 'deepl',
      cached: true,
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(database.contentTranslation.upsert).not.toHaveBeenCalled();
  });

  it('rejects Lingala and Swahili because they are outside the supported interface scope', async () => {
    await expect(service.translateInterface('user-1', 'sw', ['Hello']))
      .rejects.toBeInstanceOf(BadRequestException);
    await expect(service.translateInterface('user-1', 'ln', ['Hello']))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('translates batches of interface strings and persists reusable cache entries', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ translations: [{ text: 'Bonjour', detected_source_language: 'EN' }] }),
    } as Response);

    const result = await service.translateInterface('user-1', 'zh', ['Hello']);

    expect(result).toEqual({ translations: ['Bonjour'], targetLanguage: 'ZH-HANS' });
    expect(database.contentTranslation.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ contentType: 'interface', sourceText: null, translatedText: 'Bonjour' }),
    }));
    expect(redis.incrementRateLimit).toHaveBeenCalledWith('interface-translation:user-1', 60_000, 30, 60_000);
  });

  it('uses cached interface translations without calling DeepL again', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');
    const sourceHash = createHash('sha256').update('interface:Hello', 'utf8').digest('hex');
    database.contentTranslation.findMany.mockResolvedValue([{ sourceHash, translatedText: 'Bonjour' }]);

    const result = await service.translateInterface('user-1', 'zh', ['Hello']);

    expect(result.translations).toEqual(['Bonjour']);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('rejects excessive interface translation requests', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');
    redis.incrementRateLimit.mockResolvedValue({ isBlocked: true });

    await expect(service.translateInterface('user-1', 'zh', ['Hello']))
      .rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('keeps mentions and links intact in protected content translations', async () => {
    const privateService = service as unknown as {
      assertContentAccess: (userId: string, input: TranslateTextDto, token?: string) => Promise<void>;
    };
    jest.spyOn(privateService, 'assertContentAccess').mockResolvedValue(undefined);
    jest.spyOn(global, 'fetch').mockImplementation(async (_url, init) => {
      const request = JSON.parse(String(init?.body));
      const protectedText = request.text[0];
      return {
        ok: true,
        json: async () => ({
          translations: [{
            detected_source_language: 'EN',
            text: protectedText.replace('Hello', 'Bonjour'),
          }],
        }),
      } as Response;
    });

    const result = await service.translate('user-1', {
      text: 'Hello @friend https://example.com/path',
      targetLanguage: 'fr',
      contentType: 'post',
      contentId: '00000000-0000-4000-8000-000000000001',
    });

    expect(result.translatedText).toBe('Bonjour @friend https://example.com/path');
    expect(database.contentTranslation.upsert).toHaveBeenCalled();
    expect(redis.setJson).toHaveBeenCalled();
  });
});
