import { ArrayMaxSize, ArrayMinSize, IsArray, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class TranslateInterfaceDto {
  @IsString()
  @Matches(/^(en|es|pt|de|it|ar|sw|ln|zh)(-[A-Za-z0-9]+)?$/)
  @MaxLength(12)
  targetLanguage!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MinLength(1, { each: true })
  @MaxLength(500, { each: true })
  texts!: string[];
}
