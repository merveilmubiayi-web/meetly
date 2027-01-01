import { Controller, Delete, HttpCode, HttpStatus, Req, UseGuards } from '@nestjs/common';
import { AccessTokenGuard, AuthenticatedRequest } from '../auth/access-token.guard';
import { AccountDeletionService } from './account-deletion.service';

@Controller('account')
@UseGuards(AccessTokenGuard)
export class AccountController {
  constructor(private readonly deletion: AccountDeletionService) {}

  @Delete('me')
  @HttpCode(HttpStatus.OK)
  deleteMe(@Req() request: AuthenticatedRequest) {
    return this.deletion.deleteAccount(request.authUser!.userId);
  }
}
