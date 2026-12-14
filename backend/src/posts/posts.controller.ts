import {
  BadRequestException,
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
import { CreateCommentDto } from './dto/create-comment.dto';
import { CreatePostDto } from './dto/create-post.dto';
import { PostsService } from './posts.service';

@Controller('posts')
@UseGuards(AccessTokenGuard)
export class PostsController {
  constructor(private readonly posts: PostsService) {}

  @Post()
  create(@Req() req: AuthenticatedRequest, @Body() body: CreatePostDto) {
    return this.posts.create(req.authUser!.userId, body);
  }

  @Get('feed')
  feed(@Req() req: AuthenticatedRequest, @Query('cursor') cursor?: string, @Query('limit') limit?: string) {
    return this.posts.feed(req.authUser!.userId, cursor, limit);
  }

  @Get(':postId')
  get(@Req() req: AuthenticatedRequest, @Param('postId') postId: string) {
    return this.posts.get(req.authUser!.userId, postId);
  }

  @Delete(':postId')
  delete(@Req() req: AuthenticatedRequest, @Param('postId') postId: string) {
    return this.posts.delete(req.authUser!.userId, postId);
  }

  @Get(':postId/comments')
  comments(
    @Req() req: AuthenticatedRequest,
    @Param('postId') postId: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    return this.posts.comments(req.authUser!.userId, postId, cursor, limit);
  }

  @Post(':postId/comments')
  comment(
    @Req() req: AuthenticatedRequest,
    @Param('postId') postId: string,
    @Body() body: CreateCommentDto,
  ) {
    return this.posts.comment(req.authUser!.userId, postId, body.text);
  }

  @Delete(':postId/comments/:commentId')
  deleteComment(
    @Req() req: AuthenticatedRequest,
    @Param('postId') postId: string,
    @Param('commentId') commentId: string,
  ) {
    return this.posts.deleteComment(req.authUser!.userId, postId, commentId);
  }

  @Post(':postId/reactions/like')
  like(@Req() req: AuthenticatedRequest, @Param('postId') postId: string) {
    return this.posts.like(req.authUser!.userId, postId);
  }

  @Delete(':postId/reactions/like')
  unlike(@Req() req: AuthenticatedRequest, @Param('postId') postId: string) {
    return this.posts.unlike(req.authUser!.userId, postId);
  }

  @Post(':postId/bookmark')
  bookmark(@Req() req: AuthenticatedRequest, @Param('postId') postId: string) {
    return this.posts.bookmark(req.authUser!.userId, postId);
  }

  @Delete(':postId/bookmark')
  unbookmark(@Req() req: AuthenticatedRequest, @Param('postId') postId: string) {
    return this.posts.unbookmark(req.authUser!.userId, postId);
  }
}
