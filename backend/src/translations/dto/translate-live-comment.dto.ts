import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class TranslateLiveCommentDto {
  @IsString()
  @MinLength(1)
  @MaxLength(5000)
  text!: string;

  @IsString()
  @Matches(/^(fr|en|es|pt|de|it|ar|zh)(-[A-Za-z0-9]+)?$/)
  @MaxLength(12)
  targetLanguage!: string;
}
