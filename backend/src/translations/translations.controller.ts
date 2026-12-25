import { Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import { AccessTokenGuard, AuthenticatedRequest } from '../auth/access-token.guard';
import { TranslateTextDto } from './dto/translate-text.dto';
import { TranslationsService } from './translations.service';

@Controller('translations')
@UseGuards(AccessTokenGuard)
export class TranslationsController {
  constructor(private readonly translations: TranslationsService) {}

  @Post('translate')
  translate(@Req() req: AuthenticatedRequest, @Body() body: TranslateTextDto) {
    return this.translations.translate(req.authUser!.userId, body);
  }
}
