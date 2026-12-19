import { BadRequestException, Body, Controller, Headers, HttpCode, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import { AccessTokenGuard, AuthenticatedRequest } from '../auth/access-token.guard';
import { MediaService } from './media.service';

@Controller('media')
@UseGuards(AccessTokenGuard)
export class MediaController {
  constructor(private readonly media: MediaService) {}

  @Post('upload-url')
  createUploadUrl(
    @Req() req: AuthenticatedRequest,
    @Body() body: { fileName: string; mimeType: string; sizeBytes: number },
  ) {
    if (!body || typeof body.fileName !== 'string' || typeof body.mimeType !== 'string' ||
        typeof body.sizeBytes !== 'number') {
      throw new BadRequestException('fileName, mimeType and sizeBytes are required');
    }
    return this.media.createUploadUrl(req.authUser!.userId, body);
  }

  @Put('upload/:mediaAssetId')
  @HttpCode(200)
  uploadBinary(
    @Req() req: AuthenticatedRequest,
    @Param('mediaAssetId') mediaAssetId: string,
    @Headers('content-type') contentType: string,
  ) {
    const bytes = req.body;
    if (!Buffer.isBuffer(bytes) || bytes.length < 1) {
      throw new BadRequestException('A non-empty image body is required');
    }
    return this.media.uploadBinary(req.authUser!.userId, mediaAssetId, contentType, bytes);
  }

  @Post('confirm-upload')
  confirmUpload(
    @Req() req: AuthenticatedRequest,
    @Body() body: { mediaAssetId: string },
  ) {
    if (!body || typeof body.mediaAssetId !== 'string' || !body.mediaAssetId.trim()) {
      throw new BadRequestException('mediaAssetId is required');
    }
    return this.media.confirmUpload(req.authUser!.userId, body.mediaAssetId);
  }

  @Post('download-url')
  createDownloadUrl(
    @Req() req: AuthenticatedRequest,
    @Body() body: { key: string },
  ) {
    if (!body || typeof body.key !== 'string') {
      throw new BadRequestException('key is required');
    }
    const rawSupabaseToken = req.headers['x-supabase-access-token'];
    const supabaseAccessToken = typeof rawSupabaseToken === 'string' ? rawSupabaseToken : undefined;
    return this.media.createDownloadUrl(req.authUser!.userId, body.key, supabaseAccessToken);
  }
}
