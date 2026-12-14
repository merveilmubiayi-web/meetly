import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AccessTokenGuard, AuthenticatedRequest } from '../auth/access-token.guard';
import { CreateStoryDto } from './dto/create-story.dto';
import { StoriesService } from './stories.service';

@Controller('stories')
@UseGuards(AccessTokenGuard)
export class StoriesController {
  constructor(private readonly stories: StoriesService) {}

  @Post()
  create(@Req() req: AuthenticatedRequest, @Body() body: CreateStoryDto) {
    return this.stories.create(req.authUser!.userId, body);
  }

  @Get('feed')
  feed(@Req() req: AuthenticatedRequest, @Query('cursor') cursor?: string, @Query('limit') limit?: string) {
    return this.stories.feed(req.authUser!.userId, cursor, limit);
  }

  @Post(':storyId/view')
  view(@Req() req: AuthenticatedRequest, @Param('storyId') storyId: string) {
    return this.stories.view(req.authUser!.userId, storyId);
  }

  @Delete(':storyId')
  delete(@Req() req: AuthenticatedRequest, @Param('storyId') storyId: string) {
    return this.stories.delete(req.authUser!.userId, storyId);
  }
}
