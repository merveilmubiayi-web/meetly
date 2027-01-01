import { Controller, Get, UseGuards } from '@nestjs/common';
import { AccessTokenGuard } from '../auth/access-token.guard';
import { PostRetentionService } from './post-retention.service';
import { RetentionService } from './retention.service';

@Controller('retention')
@UseGuards(AccessTokenGuard)
export class RetentionController {
  constructor(private readonly retention: RetentionService, private readonly posts: PostRetentionService) {}

  @Get('policy') policy() {
    return { ...this.retention.policy(), postsDays: this.posts.mode() === 'delete' ? 30 : null, storiesDays: this.posts.mode() === 'delete' ? 30 : null };
  }
}
