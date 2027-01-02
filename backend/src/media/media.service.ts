import { BadRequestException, Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { DatabaseService } from '../database/database.service';

const MAX_FILE_SIZE = 100 * 1024 * 1024;
const URL_TTL_SECONDS = 300;
const ALLOWED_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'audio/mp4': 'm4a',
  'audio/webm': 'webm',
  'application/pdf': 'pdf',
  'text/plain': 'txt',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.ms-powerpoint': 'ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
};

@Injectable()
export class MediaService {
  constructor(private readonly database: DatabaseService) {}

  private configuration() {
    const endpoint = process.env.AWS_ENDPOINT_URL_S3 || 'https://t3.storage.dev';
    const bucket = process.env.AWS_S3_BUCKET || 'meetly-media';
    const region = process.env.AWS_REGION || 'auto';
    const accessKey = process.env.AWS_ACCESS_KEY_ID;
    const secretKey = process.env.AWS_SECRET_ACCESS_KEY;
    if (!accessKey || !secretKey || !bucket || !/^https:\/\//.test(endpoint)) {
      throw new InternalServerErrorException('Private media storage is not configured');
    }
    const parsed = new URL(endpoint);
    if (parsed.search || parsed.hash || parsed.username || parsed.password) {
      throw new InternalServerErrorException('Invalid private media endpoint configuration');
    }
    return { endpoint: parsed, bucket, region, accessKey, secretKey };
  }

  private encode(value: string): string {
    return encodeURIComponent(value).replace(/[!'()*]/g, (character) =>
      '%' + character.charCodeAt(0).toString(16).toUpperCase(),
    );
  }

  private sign(key: string | Buffer, value: string): Buffer {
    return createHmac('sha256', key).update(value).digest();
  }

  private presign(method: 'PUT' | 'GET' | 'HEAD' | 'DELETE', objectKey: string, contentType?: string): string {
    const config = this.configuration();
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    // Tigris uses virtual-hosted bucket URLs on its global S3 endpoint.
    // Path-style URLs (https://t3.storage.dev/<bucket>/<key>) are not
    // supported for buckets created after the virtual-hosting transition.
    const tigrisEndpoint = config.endpoint.hostname === 't3.storage.dev';
    const requestEndpoint = new URL(config.endpoint.toString());
    if (tigrisEndpoint) {
      requestEndpoint.hostname = config.bucket + '.' + config.endpoint.hostname;
    }
    const host = requestEndpoint.host;
    const path = '/' + (tigrisEndpoint ? '' : this.encode(config.bucket) + '/') +
      objectKey.split('/').map((part) => this.encode(part)).join('/');
    const scope = dateStamp + '/' + config.region + '/s3/aws4_request';
    const signedHeaders = contentType ? 'content-type;host' : 'host';
    const params: Record<string, string> = {
      'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
      'X-Amz-Credential': config.accessKey + '/' + scope,
      'X-Amz-Date': amzDate,
      'X-Amz-Expires': String(URL_TTL_SECONDS),
      'X-Amz-SignedHeaders': signedHeaders,
    };
    const canonicalQuery = Object.entries(params)
      .map(([key, value]) => [this.encode(key), this.encode(value)] as const)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, value]) => key + '=' + value)
      .join('&');
    const canonicalHeaders = contentType
      ? ['content-type:' + contentType, 'host:' + host, ''].join('\n')
      : ['host:' + host, ''].join('\n');
    const canonicalRequest = [method, path, canonicalQuery, canonicalHeaders, signedHeaders, 'UNSIGNED-PAYLOAD'].join('\n');
    const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope,
      createHash('sha256').update(canonicalRequest).digest('hex')].join('\n');
    const dateKey = this.sign('AWS4' + config.secretKey, dateStamp);
    const regionKey = this.sign(dateKey, config.region);
    const serviceKey = this.sign(regionKey, 's3');
    const signingKey = this.sign(serviceKey, 'aws4_request');
    const signature = createHmac('sha256', signingKey).update(stringToSign).digest('hex');
    return requestEndpoint.origin + path + '?' + canonicalQuery + '&X-Amz-Signature=' + signature;
  }

  async createUploadUrl(userId: string, input: { fileName: string; mimeType: string; sizeBytes: number }) {
    const mimeType = input.mimeType.toLowerCase();
    const extension = ALLOWED_TYPES[mimeType];
    if (!extension) throw new BadRequestException('Unsupported media type');
    if (!Number.isSafeInteger(input.sizeBytes) || input.sizeBytes < 1 || input.sizeBytes > MAX_FILE_SIZE) {
      throw new BadRequestException('File size must be between 1 byte and 100 MB');
    }
    const fileName = input.fileName.trim();
    if (!fileName || fileName.length > 255) throw new BadRequestException('Invalid file name');
    const key = 'users/' + userId + '/' + randomUUID() + '.' + extension;
    const asset = await this.database.mediaAsset.create({
      data: {
        ownerId: userId,
        storageKey: key,
        originalName: fileName,
        mimeType,
        sizeBytes: BigInt(input.sizeBytes),
        status: 'PENDING',
      },
      select: { id: true },
    });
    return {
      mediaAssetId: asset.id,
      key,
      uploadUrl: this.presign('PUT', key, mimeType),
      method: 'PUT',
      headers: { 'Content-Type': mimeType },
      expiresIn: URL_TTL_SECONDS,
      maxSizeBytes: MAX_FILE_SIZE,
    };
  }

  async uploadBinary(userId: string, mediaAssetId: string, contentType: string, bytes: Buffer) {
    const asset = await this.database.mediaAsset.findFirst({
      where: { id: mediaAssetId, ownerId: userId },
      select: { id: true, storageKey: true, mimeType: true, sizeBytes: true, status: true },
    });
    if (!asset) throw new NotFoundException('Media asset not found');
    if (asset.status !== 'PENDING') throw new BadRequestException('Media upload is no longer pending');
    if (typeof contentType !== 'string' || contentType.split(';')[0].trim().toLowerCase() !== asset.mimeType) {
      throw new BadRequestException('Uploaded content type does not match the declared media type');
    }
    if (!Buffer.isBuffer(bytes)) {
      throw new BadRequestException('A binary media buffer is required');
    }
    const byteLength = bytes.byteLength;
    if (!Number.isSafeInteger(byteLength) || byteLength < 1 || byteLength > MAX_FILE_SIZE ||
        BigInt(byteLength) !== asset.sizeBytes) {
      throw new BadRequestException('Uploaded file size does not match the declared media size');
    }

    let response: Response;
    try {
      response = await fetch(this.presign('PUT', asset.storageKey, asset.mimeType), {
        method: 'PUT',
        headers: { 'Content-Type': asset.mimeType },
        // Convert Node's Buffer to a plain Uint8Array for the Fetch BodyInit type.
        body: new Uint8Array(bytes),
      });
    } catch {
      throw new InternalServerErrorException('Unable to transfer media to private storage');
    }
    if (!response.ok) {
      throw new BadRequestException('Private storage rejected the media upload');
    }
    return this.confirmUpload(userId, mediaAssetId);
  }

  async confirmUpload(userId: string, mediaAssetId: string) {
    const asset = await this.database.mediaAsset.findFirst({
      where: { id: mediaAssetId, ownerId: userId },
    });
    if (!asset) throw new NotFoundException('Media asset not found');
    if (asset.status === 'READY') return { mediaAssetId: asset.id, status: 'READY' };
    if (asset.status !== 'PENDING') throw new BadRequestException('Media upload cannot be confirmed');

    let response: Response;
    try {
      response = await fetch(this.presign('HEAD', asset.storageKey), { method: 'HEAD' });
    } catch {
      throw new InternalServerErrorException('Unable to verify uploaded media');
    }
    if (!response.ok) throw new BadRequestException('Uploaded media object was not found or is not accessible');

    const actualSize = Number(response.headers.get('content-length'));
    const actualType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const expectedSize = Number(asset.sizeBytes);
    if (!Number.isSafeInteger(actualSize) || actualSize !== expectedSize ||
        actualSize < 1 || actualSize > MAX_FILE_SIZE || actualType !== asset.mimeType) {
      await this.database.mediaAsset.update({
        where: { id: asset.id },
        data: { status: 'REJECTED' },
      });
      throw new BadRequestException('Uploaded file size or content type does not match its declaration');
    }

    await this.database.mediaAsset.update({
      where: { id: asset.id },
      data: { status: 'READY', confirmedAt: new Date() },
    });
    return { mediaAssetId: asset.id, status: 'READY' };
  }

  private async canReadSharedMedia(userId: string, key: string, supabaseAccessToken?: string): Promise<boolean> {
    const baseUrl = process.env.SUPABASE_URL;
    const anonKey = process.env.SUPABASE_ANON_KEY;
    if (!baseUrl || !anonKey || !supabaseAccessToken) return false;

    // Decode only the subject/expiry here. Supabase PostgREST verifies the JWT signature
    // on each RLS query below, while the subject must match the backend-authenticated user.
    try {
      const parts = supabaseAccessToken.split('.');
      if (parts.length !== 3) return false;
      const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as { sub?: string; exp?: number };
      if (claims.sub !== userId || (claims.exp && claims.exp * 1000 <= Date.now())) return false;

      const headers = { apikey: anonKey, Authorization: 'Bearer ' + supabaseAccessToken };
      const reference = 'tigris://' + key;
      const resources: Array<[string, string, string]> = [
        ['profiles', 'avatar_url', reference],
        ['profiles', 'cover_url', reference],
        ['stories', 'media_url', reference],
        ['post_media', 'url', reference],
        ['comments', 'media_url', reference],
        ['message_attachments', 'storage_key', key],
      ];
      const checks = await Promise.all(resources.map(async ([table, column, value]) => {
        const endpoint = new URL('/rest/v1/' + table, baseUrl);
        endpoint.searchParams.set(column, 'eq.' + value);
        endpoint.searchParams.set('select', 'id');
        try {
          const response = await fetch(endpoint, { headers });
          if (!response.ok) return false;
          const rows = await response.json() as Array<{ id?: string }>;
          return Array.isArray(rows) && rows.length > 0;
        } catch {
          return false;
        }
      }));
      return checks.some(Boolean);
    } catch {
      return false;
    }
  }

  /** URL courte durée pour un fichier publicitaire dont la propriété a déjà été vérifiée. */
  readUrl(key: string): string {
    if (typeof key !== 'string' || !key.startsWith('users/') || key.includes('..') || key.includes('\\') || key.length > 512) {
      throw new NotFoundException('Media object not found');
    }
    return this.presign('GET', key);
  }

  /** Suppression utilisée par la purge serveur après contrôle des références partagées. */
  async deleteObject(key: string): Promise<void> {
    if (typeof key !== 'string' || !key.startsWith('users/') || key.includes('..') || key.includes('\\') || key.length > 512) {
      throw new NotFoundException('Media object not found');
    }
    const response = await fetch(this.presign('DELETE', key), { method: 'DELETE' });
    if (!response.ok && response.status !== 404) {
      throw new InternalServerErrorException('Unable to delete private media object');
    }
  }

  async createDownloadUrl(userId: string, key: string, supabaseAccessToken?: string) {
    if (typeof key !== 'string' || !key.startsWith('users/') || key.includes('..') || key.includes('\\') || key.length > 512) {
      throw new NotFoundException('Media object not found');
    }
    const asset = await this.database.mediaAsset.findFirst({
      where: { storageKey: key, status: 'READY' },
      select: {
        id: true,
        ownerId: true,
        messageAttachment: {
          select: {
            message: {
              select: {
                conversation: {
                  select: {
                    members: {
                      where: { userId, leftAt: null },
                      select: { userId: true },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!asset) throw new NotFoundException('Media object not found');
    const isSharedInNeonConversation = Boolean(asset.messageAttachment?.message.conversation.members.length);
    if (asset.ownerId !== userId && !isSharedInNeonConversation &&
        !(await this.canReadSharedMedia(userId, key, supabaseAccessToken))) {
      throw new NotFoundException('Media object not found');
    }
    return {
      downloadUrl: this.presign('GET', key),
      expiresIn: URL_TTL_SECONDS,
    };
  }
}
