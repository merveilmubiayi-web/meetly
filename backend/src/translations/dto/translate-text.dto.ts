import { IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class TranslateTextDto {
  @IsString()
  @MinLength(1)
  @MaxLength(5000)
  text!: string;

  @IsString()
  @Matches(/^(fr|en|es|pt|de|it|ar|sw|ln|zh)(-[A-Za-z0-9]+)?$/)
  @MaxLength(12)
  targetLanguage!: string;

  @IsString()
  @IsIn(['message', 'post', 'comment', 'story'])
  contentType!: 'message' | 'post' | 'comment' | 'story';

  @IsOptional()
  @IsString()
  @MaxLength(36)
  contentId?: string;
}
