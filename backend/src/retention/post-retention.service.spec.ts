import { PostRetentionService } from './post-retention.service';

const author = '11111111-1111-1111-1111-111111111111';
const other = '22222222-2222-2222-2222-222222222222';
const file = (owner: string) => `tigris://users/${owner}/33333333-3333-3333-3333-333333333333.jpg`;

describe('PostRetentionService', () => {
  const db = { mediaAsset: { deleteMany: jest.fn() }, contentTranslation: { deleteMany: jest.fn() }, messageAttachment: { count: jest.fn() } };
  const media = { deleteObject: jest.fn() };
  const env: Record<string, string> = { SUPABASE_URL: 'https://x', SUPABASE_SERVICE_ROLE_KEY: 'k' };
  const service = new PostRetentionService(db as never, media as never, { get: (k: string) => env[k] } as never);
  const post = (url: string) => ({ id: 'p1', author_id: author, media_url: url, thumbnail_url: null, post_media: [], comments: [] });
  let fetchMock: jest.SpyInstance;
  const answer = (rows: unknown[], used: unknown[] = []) => {
    let served = false;
    fetchMock = jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      let body: unknown = used;
      if (url.includes('order=created_at')) { body = served ? [] : rows; served = true; }
      if (init?.method === 'DELETE') body = null;
      return { ok: true, status: 200, json: async () => body } as Response;
    });
  };

  beforeEach(() => { jest.clearAllMocks(); db.messageAttachment.count.mockResolvedValue(0); env.RETENTION_POSTS_MODE = 'delete'; });
  afterEach(() => fetchMock?.mockRestore());

  it('efface le fichier puis la publication', async () => {
    answer([post(file(author))]);
    await expect(service.purgePosts()).resolves.toMatchObject({ posts: 1, files: 1 });
  });

  it('garde un fichier utilisé ailleurs ou appartenant à un autre', async () => {
    answer([post(file(author))], [{ id: 'x' }]);
    await service.purgePosts();
    fetchMock.mockRestore();
    answer([post(file(other))]);
    await service.purgePosts();
    expect(media.deleteObject).not.toHaveBeenCalled();
  });

  it('efface les stories de plus de 30 jours et leurs fichiers Tigris', async () => {
    let storyServed = false;
    fetchMock = jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      let body: unknown = [];
      if (url.includes('stories?') && url.includes('order=created_at') && !url.includes('id=not.in')) {
        body = storyServed ? [] : [{ id: 's1', author_id: author, media_url: file(author) }];
        storyServed = true;
      }
      if (init?.method === 'DELETE') body = null;
      return { ok: true, status: 200, json: async () => body } as Response;
    });
    await expect(service.purgePosts()).resolves.toMatchObject({ stories: 1, files: 1 });
    expect(media.deleteObject).toHaveBeenCalledWith('users/' + author + '/33333333-3333-3333-3333-333333333333.jpg');
    expect(fetchMock.mock.calls.some(([url, init]) => String(url).includes('stories?id=eq.s1') && init?.method === 'DELETE')).toBe(true);
  });

  it('n’efface rien en mode essai', async () => {
    env.RETENTION_POSTS_MODE = 'dry-run';
    answer([post(file(author))]);
    await expect(service.purgePosts()).resolves.toMatchObject({ posts: 1, files: 1 });
    expect(media.deleteObject).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false);
  });
});
