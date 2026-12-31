import { RetentionService } from './retention.service';

describe('RetentionService', () => {
  const db = {
    message: { count: jest.fn(), findMany: jest.fn(), deleteMany: jest.fn() },
    messageAttachment: { count: jest.fn() },
    contentTranslation: { deleteMany: jest.fn() },
    mediaAsset: { deleteMany: jest.fn() },
    $transaction: jest.fn(),
  };
  const media = { deleteObject: jest.fn() };
  const env: Record<string, string> = {};
  const service = new RetentionService(db as never, media as never, { get: (k: string) => env[k] } as never);
  const message = { id: 'm1', attachments: [{ storageKey: 'k', mediaAsset: null }] };

  beforeEach(() => {
    jest.resetAllMocks();
    delete env.RETENTION_HOLD_CONVERSATION_IDS;
    db.message.findMany.mockResolvedValueOnce([message]).mockResolvedValue([]);
    db.messageAttachment.count.mockResolvedValue(0);
  });

  it('ne fait rien par défaut', async () => {
    delete env.RETENTION_MESSAGES_MODE;
    await service.purgeMessages();
    expect(db.message.findMany).not.toHaveBeenCalled();
  });

  it('n’efface rien en mode essai', async () => {
    env.RETENTION_MESSAGES_MODE = 'dry-run';
    db.message.count.mockResolvedValue(3);
    await expect(service.purgeMessages()).resolves.toMatchObject({ messages: 3 });
    expect(media.deleteObject).not.toHaveBeenCalled();
    expect(db.message.deleteMany).not.toHaveBeenCalled();
  });

  it('garde le message si son fichier résiste', async () => {
    env.RETENTION_MESSAGES_MODE = 'delete';
    media.deleteObject.mockRejectedValue(new Error('indisponible'));
    await expect(service.purgeMessages()).resolves.toMatchObject({ messages: 0, failed: 1 });
    expect(db.message.deleteMany).not.toHaveBeenCalled();
  });

  it('supprime le fichier puis le message', async () => {
    env.RETENTION_MESSAGES_MODE = 'delete';
    await expect(service.purgeMessages()).resolves.toMatchObject({ messages: 1, files: 1 });
    expect(db.message.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ['m1'] } } });
  });

  it('bloque si la liste des conversations gelées est mal saisie', async () => {
    env.RETENTION_MESSAGES_MODE = 'delete';
    env.RETENTION_HOLD_CONVERSATION_IDS = 'abc';
    await expect(service.purgeMessages()).rejects.toThrow('invalide');
    expect(db.message.findMany).not.toHaveBeenCalled();
  });
});
