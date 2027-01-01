import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDate, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, IsUrl, Max, MaxLength, Min } from 'class-validator';

export class CreateMissionDto {
  @IsIn(['QUIZ', 'CREATIVE', 'VISIT', 'SURVEY']) kind!: 'QUIZ' | 'CREATIVE' | 'VISIT' | 'SURVEY';
  @IsOptional() @IsUrl({ protocols: ['https'], require_protocol: true }) @MaxLength(500) linkUrl?: string;
  @IsString() @IsNotEmpty() @MaxLength(120) title!: string;
  @IsString() @IsNotEmpty() @MaxLength(1000) description!: string;
  @IsOptional() @IsArray() @ArrayMaxSize(4) @IsString({ each: true }) @MaxLength(100, { each: true }) choices?: string[];
  @IsOptional() @IsInt() @Min(0) @Max(3) correctIndex?: number;
  @IsInt() @Min(1) @Max(10_000) rewardCents!: number;
  @IsInt() @Min(1) @Max(100_000) maxParticipants!: number;
  @Type(() => Date) @IsDate() endsAt!: Date;
}

export class ParticipateDto {
  @IsOptional() @IsBoolean() consent?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(3) answerIndex?: number;
  @IsOptional() @IsUrl({ protocols: ['https'], require_protocol: true }) @MaxLength(500) proofUrl?: string;
}

export class DecisionDto {
  @IsBoolean() approve!: boolean;
}
