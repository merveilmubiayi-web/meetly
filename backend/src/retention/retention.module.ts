import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MediaModule } from '../media/media.module';
import { PostRetentionService } from './post-retention.service';
import { RetentionController } from './retention.controller';
import { RetentionService } from './retention.service';

@Module({ imports: [AuthModule, MediaModule], controllers: [RetentionController], providers: [RetentionService, PostRetentionService] })
export class RetentionModule {}
