import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AccessTokenGuard, AuthenticatedRequest } from '../auth/access-token.guard';
import { CreateDirectConversationDto } from './dto/create-direct-conversation.dto';
import { CreateGroupConversationDto } from './dto/create-group-conversation.dto';
import { SendMessageDto } from './dto/send-message.dto';
import { EditMessageDto } from './dto/edit-message.dto';
import { AddMemberDto } from './dto/add-member.dto';
import { VotePollDto } from './dto/vote-poll.dto';
import { MessagingService } from './messaging.service';

@Controller('messaging')
@UseGuards(AccessTokenGuard)
export class MessagingController {
  constructor(private readonly messaging: MessagingService) {}

  @Post('direct')
  createDirect(@Req() req: AuthenticatedRequest, @Body() body: CreateDirectConversationDto) {
    const rawToken = req.headers['x-supabase-access-token'];
    const supabaseAccessToken = typeof rawToken === 'string' ? rawToken : undefined;
    return this.messaging.createDirect(req.authUser!.userId, body.targetUserId, supabaseAccessToken);
  }

  @Post('groups')
  createGroup(@Req() req: AuthenticatedRequest, @Body() body: CreateGroupConversationDto) {
    return this.messaging.createGroup(req.authUser!.userId, body);
  }

  @Get('conversations')
  list(@Req() req: AuthenticatedRequest, @Query('cursor') cursor?: string, @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('filter') filter?: string,
  ) {
    return this.messaging.listConversations(req.authUser!.userId, cursor, limit, search, filter);
  }

  @Get('conversations/:conversationId')
  get(@Req() req: AuthenticatedRequest, @Param('conversationId') id: string) {
    return this.messaging.getConversation(req.authUser!.userId, id);
  }

  @Get('conversations/:conversationId/messages')
  messages(
    @Req() req: AuthenticatedRequest,
    @Param('conversationId') id: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    return this.messaging.listMessages(req.authUser!.userId, id, cursor, limit);
  }

  @Post('conversations/:conversationId/messages')
  send(
    @Req() req: AuthenticatedRequest,
    @Param('conversationId') id: string,
    @Body() body: SendMessageDto,
  ) {
    const rawToken = req.headers['x-supabase-access-token'];
    const supabaseAccessToken = typeof rawToken === 'string' ? rawToken : undefined;
    return this.messaging.sendMessage(req.authUser!.userId, id, body, supabaseAccessToken);
  }

  @Patch('conversations/:conversationId/messages/:messageId')
  edit(
    @Req() req: AuthenticatedRequest,
    @Param('conversationId') id: string,
    @Param('messageId') messageId: string,
    @Body() body: EditMessageDto,
  ) {
    return this.messaging.editMessage(req.authUser!.userId, id, messageId, body.body);
  }

  @Post('conversations/:conversationId/messages/:messageId/poll-vote')
  votePoll(
    @Req() req: AuthenticatedRequest,
    @Param('conversationId') id: string,
    @Param('messageId') messageId: string,
    @Body() body: VotePollDto,
  ) {
    return this.messaging.votePoll(req.authUser!.userId, id, messageId, body.optionId);
  }

  @Delete('conversations/:conversationId/messages/:messageId')
  delete(
    @Req() req: AuthenticatedRequest,
    @Param('conversationId') id: string,
    @Param('messageId') messageId: string,
  ) {
    return this.messaging.deleteMessage(req.authUser!.userId, id, messageId);
  }

  @Post('conversations/:conversationId/read')
  markRead(@Req() req: AuthenticatedRequest, @Param('conversationId') id: string) {
    return this.messaging.markRead(req.authUser!.userId, id);
  }

  @Post('conversations/:conversationId/members')
  addMember(
    @Req() req: AuthenticatedRequest,
    @Param('conversationId') id: string,
    @Body() body: AddMemberDto,
  ) {
    return this.messaging.addMember(req.authUser!.userId, id, body.userId);
  }

  @Patch('conversations/:conversationId/group')
  renameGroup(
    @Req() req: AuthenticatedRequest,
    @Param('conversationId') id: string,
    @Body('title') title: string,
  ) {
    return this.messaging.renameGroup(req.authUser!.userId, id, title);
  }

  @Patch('conversations/:conversationId/members/:userId/admin')
  setGroupAdmin(
    @Req() req: AuthenticatedRequest,
    @Param('conversationId') id: string,
    @Param('userId') userId: string,
    @Body('isAdmin') isAdmin: boolean,
  ) {
    return this.messaging.setGroupAdmin(req.authUser!.userId, id, userId, isAdmin);
  }

  @Post('conversations/:conversationId/leave')
  leaveGroup(@Req() req: AuthenticatedRequest, @Param('conversationId') id: string) {
    return this.messaging.leaveGroup(req.authUser!.userId, id);
  }

  @Delete('conversations/:conversationId/group')
  deleteGroup(@Req() req: AuthenticatedRequest, @Param('conversationId') id: string) {
    return this.messaging.deleteGroup(req.authUser!.userId, id);
  }

  @Delete('conversations/:conversationId/members/:userId')
  removeMember(
    @Req() req: AuthenticatedRequest,
    @Param('conversationId') id: string,
    @Param('userId') userId: string,
  ) {
    return this.messaging.removeMember(req.authUser!.userId, id, userId);
  }
}
