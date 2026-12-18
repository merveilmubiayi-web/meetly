import { BadRequestException, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { MediaService } from './media.service';

describe('MediaService', () => {
  const service = new MediaService();
  const original = { ...process.env };

  beforeEach(() => {
    process.env.AWS_ACCESS_KEY_ID = 'test-access';
    process.env.AWS_SECRET_ACCESS_KEY = 'test-secret';
    process.env.AWS_ENDPOINT_URL_S3 = 'https://t3.storage.dev';
    process.env.AWS_REGION = 'auto';
    process.env.AWS_S3_BUCKET = 'meetly-media';
  });

  afterAll(() => {
    process.env = original;
  });

  it('creates a short-lived user-scoped upload URL with the MIME type signed', () => {
    const result = service.createUploadUrl('user-123', {
      fileName: 'photo.jpg', mimeType: 'image/jpeg', sizeBytes: 1024,
    });
    expect(result.key).toMatch(/^users\\/user-123\\/[0-9a-f-]+\\.jpg$/);
    expect(result.uploadUrl).toContain('https://t3.storage.dev/meetly-media/users/user-123/');
    expect(result.uploadUrl).toContain('X-Amz-Expires=300');
    expect(result.uploadUrl).toContain('X-Amz-SignedHeaders=content-type%3Bhost');
    expect(result.method).toBe('PUT');
    expect(result.headers).toEqual({ 'Content-Type': 'image/jpeg' });
  });

  it('rejects unsupported types and oversized declared files', () => {
    expect(() => service.createUploadUrl('u1', {
      fileName: 'x.exe', mimeType: 'application/octet-stream', sizeBytes: 10,
    })).toThrow(BadRequestException);
    expect(() => service.createUploadUrl('u1', {
      fileName: 'x.jpg', mimeType: 'image/jpeg', sizeBytes: 26 * 1024 * 1024,
    })).toThrow(BadRequestException);
  });

  it('prevents users from requesting another user media URL', () => {
    expect(() => service.createDownloadUrl('user-123', 'users/other-user/file.jpg'))
      .toThrow(NotFoundException);
    expect(() => service.createDownloadUrl('user-123', 'users/user-123/../secret'))
      .toThrow(NotFoundException);
  });

  it('fails closed when storage credentials are absent', () => {
    delete process.env.AWS_SECRET_ACCESS_KEY;
    expect(() => service.createDownloadUrl('user-123', 'users/user-123/file.jpg'))
      .toThrow(InternalServerErrorException);
  });
});
