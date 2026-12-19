import { BadRequestException, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { MediaService } from './media.service';
import { DatabaseService } from '../database/database.service';

describe('MediaService', () => {
  const database = {
    mediaAsset: {
      create: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
    },
  };
  const service = new MediaService(database as unknown as DatabaseService);
  const original = { ...process.env };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.AWS_ACCESS_KEY_ID = 'test-access';
    process.env.AWS_SECRET_ACCESS_KEY = 'test-secret';
    process.env.AWS_ENDPOINT_URL_S3 = 'https://t3.storage.dev';
    process.env.AWS_REGION = 'auto';
    process.env.AWS_S3_BUCKET = 'meetly-media';
    database.mediaAsset.create.mockResolvedValue({ id: 'asset-123' });
  });

  afterAll(() => {
    process.env = original;
  });

  it('persists a pending asset and creates a short-lived user-scoped upload URL', async () => {
    const result = await service.createUploadUrl('user-123', {
      fileName: 'photo.jpg', mimeType: 'image/jpeg', sizeBytes: 1024,
    });
    expect(database.mediaAsset.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        ownerId: 'user-123',
        originalName: 'photo.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: BigInt(1024),
        status: 'PENDING',
      }),
      select: { id: true },
    }));
    expect(result.mediaAssetId).toBe('asset-123');
    expect(result.key).toMatch(/^users\/user-123\/[0-9a-f-]+\.jpg$/);
    expect(result.uploadUrl).toContain('https://meetly-media.t3.storage.dev/users/user-123/');
    expect(result.uploadUrl).toContain('X-Amz-Expires=300');
    expect(result.uploadUrl).toContain('X-Amz-SignedHeaders=content-type%3Bhost');
    expect(result.method).toBe('PUT');
    expect(result.headers).toEqual({ 'Content-Type': 'image/jpeg' });
  });

  it('supports QuickTime videos using their real MIME type and extension', async () => {
    const result = await service.createUploadUrl('user-123', {
      fileName: 'clip.mov', mimeType: 'video/quicktime', sizeBytes: 2048,
    });
    expect(result.key).toMatch(/\.mov$/);
    expect(result.headers).toEqual({ 'Content-Type': 'video/quicktime' });
  });

  it('accepts media files up to the 100 MB limit', async () => {
    const result = await service.createUploadUrl('user-123', {
      fileName: 'large-video.mp4', mimeType: 'video/mp4', sizeBytes: 100 * 1024 * 1024,
    });
    expect(result.mediaAssetId).toBe('asset-123');
    expect(database.mediaAsset.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ sizeBytes: BigInt(100 * 1024 * 1024) }),
    }));
  });

  it('rejects unsupported types and oversized declared files', async () => {
    await expect(service.createUploadUrl('u1', {
      fileName: 'x.exe', mimeType: 'application/octet-stream', sizeBytes: 10,
    })).rejects.toThrow(BadRequestException);
    await expect(service.createUploadUrl('u1', {
      fileName: 'x.jpg', mimeType: 'image/jpeg', sizeBytes: 101 * 1024 * 1024,
    })).rejects.toThrow(BadRequestException);
  });

  it('verifies the real uploaded size and content type before marking an asset ready', async () => {
    database.mediaAsset.findFirst.mockResolvedValue({
      id: 'asset-123',
      storageKey: 'users/user-123/photo.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: BigInt(1024),
      status: 'PENDING',
    });
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      headers: new Headers({ 'content-length': '1024', 'content-type': 'image/jpeg' }),
    } as Response);
    await expect(service.confirmUpload('user-123', 'asset-123')).resolves.toEqual({
      mediaAssetId: 'asset-123', status: 'READY',
    });
    expect(fetchSpy).toHaveBeenCalledWith(expect.stringContaining('X-Amz-SignedHeaders=host'), { method: 'HEAD' });
    expect(database.mediaAsset.update).toHaveBeenCalledWith({
      where: { id: 'asset-123' },
      data: expect.objectContaining({ status: 'READY', confirmedAt: expect.any(Date) }),
    });
    fetchSpy.mockRestore();
  });

  it('proxies binary uploads to Tigris and confirms the asset', async () => {
    database.mediaAsset.findFirst.mockResolvedValue({
      id: 'asset-123',
      storageKey: 'users/user-123/photo.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: BigInt(4),
      status: 'PENDING',
    });
    const fetchSpy = jest.spyOn(global, 'fetch')
      .mockResolvedValueOnce({ ok: true } as Response)
      .mockResolvedValueOnce({
        ok: true,
        headers: new Headers({ 'content-length': '4', 'content-type': 'image/jpeg' }),
      } as Response);
    await expect(service.uploadBinary('user-123', 'asset-123', 'image/jpeg', Buffer.from('test')))
      .resolves.toEqual({ mediaAssetId: 'asset-123', status: 'READY' });
    expect(fetchSpy).toHaveBeenNthCalledWith(1, expect.stringContaining('X-Amz-SignedHeaders=content-type%3Bhost'), {
      method: 'PUT',
      headers: { 'Content-Type': 'image/jpeg' },
      body: new Uint8Array(Buffer.from('test')),
    });
    expect(database.mediaAsset.update).toHaveBeenCalledWith({
      where: { id: 'asset-123' },
      data: expect.objectContaining({ status: 'READY', confirmedAt: expect.any(Date) }),
    });
    fetchSpy.mockRestore();
  });

  it('rejects binary uploads with mismatched content type or size', async () => {
    database.mediaAsset.findFirst.mockResolvedValue({
      id: 'asset-123',
      storageKey: 'users/user-123/photo.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: BigInt(4),
      status: 'PENDING',
    });
    await expect(service.uploadBinary('user-123', 'asset-123', 'image/png', Buffer.from('test')))
      .rejects.toThrow(BadRequestException);
    await expect(service.uploadBinary('user-123', 'asset-123', 'image/jpeg', Buffer.from('too long')))
      .rejects.toThrow(BadRequestException);
  });

  it('rejects an uploaded object whose actual size does not match and marks it rejected', async () => {
    database.mediaAsset.findFirst.mockResolvedValue({
      id: 'asset-123',
      storageKey: 'users/user-123/photo.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: BigInt(1024),
      status: 'PENDING',
    });
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      headers: new Headers({ 'content-length': '2048', 'content-type': 'image/jpeg' }),
    } as Response);
    await expect(service.confirmUpload('user-123', 'asset-123')).rejects.toThrow(BadRequestException);
    expect(database.mediaAsset.update).toHaveBeenCalledWith({
      where: { id: 'asset-123' }, data: { status: 'REJECTED' },
    });
    fetchSpy.mockRestore();
  });

  it('prevents users from downloading another user media or an unconfirmed asset', async () => {
    await expect(service.createDownloadUrl('user-123', 'users/other-user/file.jpg'))
      .rejects.toThrow(NotFoundException);
    await expect(service.createDownloadUrl('user-123', 'users/user-123/../secret'))
      .rejects.toThrow(NotFoundException);
    database.mediaAsset.findFirst.mockResolvedValue(null);
    await expect(service.createDownloadUrl('user-123', 'users/user-123/file.jpg'))
      .rejects.toThrow(NotFoundException);
  });

  it('allows a recipient to download media attached to a Neon conversation message', async () => {
    database.mediaAsset.findFirst.mockResolvedValue({
      id: 'asset-123',
      ownerId: 'sender-123',
      messageAttachment: {
        message: { conversation: { members: [{ userId: 'recipient-123' }] } },
      },
    });
    const result = await service.createDownloadUrl('recipient-123', 'users/sender-123/file.jpg');
    expect(result.downloadUrl).toContain('https://meetly-media.t3.storage.dev/users/sender-123/file.jpg');
  });

  it('does not allow a non-member to download a Neon conversation attachment', async () => {
    database.mediaAsset.findFirst.mockResolvedValue({
      id: 'asset-123',
      ownerId: 'sender-123',
      messageAttachment: { message: { conversation: { members: [] } } },
    });
    await expect(service.createDownloadUrl('outsider-123', 'users/sender-123/file.jpg'))
      .rejects.toThrow(NotFoundException);
  });

  it('fails closed when storage credentials are absent', async () => {
    database.mediaAsset.findFirst.mockResolvedValue({
      id: 'asset-123',
      ownerId: 'user-123',
      storageKey: 'users/user-123/file.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: BigInt(1024),
      status: 'READY',
    });
    delete process.env.AWS_SECRET_ACCESS_KEY;
    await expect(service.createDownloadUrl('user-123', 'users/user-123/file.jpg'))
      .rejects.toThrow(InternalServerErrorException);
  });
});
