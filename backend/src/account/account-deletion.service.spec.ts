import { ServiceUnavailableException } from '@nestjs/common';
import { AccountDeletionService } from './account-deletion.service';
import { DatabaseService } from '../database/database.service';
import { MediaService } from '../media/media.service';

describe('AccountDeletionService', () => {
  const database = {
    mediaAsset: { findMany: jest.fn() },
    $transaction: jest.fn(),
  };
  const media = { deleteObject: jest.fn() };
  const service = new AccountDeletionService(
    database as unknown as DatabaseService,
    media as unknown as MediaService,
  );
  const original = { ...process.env };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';
    database.mediaAsset.findMany.mockResolvedValue([]);
    database.$transaction.mockResolvedValue(undefined);
  });

  afterAll(() => {
    process.env = original;
  });

  it('continues deletion when the Supabase identity was already removed by an earlier attempt', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: false,
      status: 404,
    } as Response);

    await expect(service.deleteAccount('user-123')).resolves.toEqual({
      success: true,
      financialRecordsRetained: true,
    });

    expect(database.$transaction).toHaveBeenCalledTimes(1);
    fetchSpy.mockRestore();
  });

  it('does not continue database deletion when Supabase reports a temporary failure', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: false,
      status: 503,
    } as Response);

    await expect(service.deleteAccount('user-123')).rejects.toThrow(ServiceUnavailableException);
    expect(database.$transaction).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
