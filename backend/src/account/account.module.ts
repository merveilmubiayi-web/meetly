import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MediaModule } from '../media/media.module';
import { AccountController } from './account.controller';
import { AccountDeletionService } from './account-deletion.service';

@Module({
  imports: [AuthModule, MediaModule],
  controllers: [AccountController],
  providers: [AccountDeletionService],
})
export class AccountModule {}
