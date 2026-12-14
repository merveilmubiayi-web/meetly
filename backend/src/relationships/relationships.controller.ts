import { BadRequestException, Controller, Delete, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { AccessTokenGuard, AuthenticatedRequest } from '../auth/access-token.guard';
import { RelationshipsService } from './relationships.service';

@Controller('relationships')
@UseGuards(AccessTokenGuard)
export class RelationshipsController {
  constructor(private readonly relationships: RelationshipsService) {}

  @Post('users/:userId/follow')
  follow(@Req() req: AuthenticatedRequest, @Param('userId') userId: string) {
    return this.relationships.follow(req.authUser!.userId, userId);
  }

  @Delete('users/:userId/follow')
  unfollow(@Req() req: AuthenticatedRequest, @Param('userId') userId: string) {
    return this.relationships.unfollow(req.authUser!.userId, userId);
  }

  @Post('users/:userId/block')
  block(@Req() req: AuthenticatedRequest, @Param('userId') userId: string) {
    return this.relationships.block(req.authUser!.userId, userId);
  }

  @Delete('users/:userId/block')
  unblock(@Req() req: AuthenticatedRequest, @Param('userId') userId: string) {
    return this.relationships.unblock(req.authUser!.userId, userId);
  }

  @Get('me/:direction')
  list(@Req() req: AuthenticatedRequest, @Param('direction') direction: string,
       @Query('cursor') cursor?: string, @Query('limit') limit?: string) {
    if (direction !== 'followers' && direction !== 'following') {
      throw new BadRequestException('Direction must be followers or following');
    }
    return this.relationships.list(req.authUser!.userId, direction, cursor, limit);
  }
}
