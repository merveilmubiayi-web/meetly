import { IsString, MaxLength, MinLength } from 'class-validator';

export class VotePollDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  optionId!: string;
}
