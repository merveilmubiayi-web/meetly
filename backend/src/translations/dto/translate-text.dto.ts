import { IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';

export class TranslateTextDto {
  @IsString()
  @MinLength(1)
  @MaxLength(5000)
  text!: string;

  @IsString()
  @Matches(/^(fr|en|es|pt|de|it|ar|zh)(-[A-Za-z0-9]+)?$/)
  @MaxLength(12)
  targetLanguage!: string;

  @IsString()
  @IsIn(['message', 'poll', 'post', 'comment', 'story', 'live_comment', 'profile', 'notification'])
  contentType!: 'message' | 'poll' | 'post' | 'comment' | 'story' | 'live_comment' | 'profile' | 'notification';

  @IsOptional()
  @IsUUID()
  contentId?: string;
}
