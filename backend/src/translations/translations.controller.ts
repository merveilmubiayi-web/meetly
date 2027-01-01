import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { AccessTokenGuard, AuthenticatedRequest } from '../auth/access-token.guard';
import { TranslateTextDto } from './dto/translate-text.dto';
import { TranslationsService } from './translations.service';
import { TranslateInterfaceDto } from './dto/translate-interface.dto';
import { TranslateLiveCommentDto } from './dto/translate-live-comment.dto';

@Controller('translations')
@UseGuards(AccessTokenGuard)
export class TranslationsController {
  constructor(private readonly translations: TranslationsService) {}

  @Get('languages')
  getSupportedLanguages() {
    return this.translations.getSupportedLanguageCodes().then((languages) => ({ languages }));
  }

  @Post('interface')
  translateInterface(@Req() req: AuthenticatedRequest, @Body() body: TranslateInterfaceDto) {
    return this.translations.translateInterface(req.authUser!.userId, body.targetLanguage, body.texts);
  }

  @Post('live-comment')
  translateLiveComment(@Req() req: AuthenticatedRequest, @Body() body: TranslateLiveCommentDto) {
    return this.translations.translateLiveComment(req.authUser!.userId, body);
  }

  @Post('translate')
  translate(@Req() req: AuthenticatedRequest, @Body() body: TranslateTextDto) {
    const rawToken = req.headers['x-supabase-access-token'];
    const supabaseAccessToken = typeof rawToken === 'string' ? rawToken : undefined;
    return this.translations.translate(req.authUser!.userId, body, supabaseAccessToken);
  }
}
