import { Type } from 'class-transformer';
import { Matches, IsBoolean, IsDate, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, IsUrl, IsUUID, Max, MaxLength, Min } from 'class-validator';

export class CreateAdvertiserDto {
  @IsString() @IsNotEmpty() @MaxLength(120) companyName!: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @IsOptional() @IsUrl({ protocols: ['https'], require_protocol: true }) @MaxLength(300) website?: string;
}

/** Lien https, ou fichier envoyé dans Meetly. */
const ASSET = /^(https:\/\/\S+|tigris:\/\/users\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.[a-z0-9]{2,5})$/i;

export class CreateCampaignDto {
  @IsString() @IsNotEmpty() @MaxLength(120) name!: string;
  /** En cents : 500 = 5 USD. */
  @IsInt() @Min(100) @Max(100_000_000) budgetCents!: number;
  @Type(() => Date) @IsDate() startsAt!: Date;
  @Type(() => Date) @IsDate() endsAt!: Date;
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(120) headline?: string;
  @IsOptional() @Matches(ASSET) @MaxLength(500) imageUrl?: string;
  @IsOptional() @IsUrl({ protocols: ['https'], require_protocol: true }) @MaxLength(500) linkUrl?: string;
  @IsOptional() @IsBoolean() rewarded?: boolean;
  @IsOptional() @Matches(ASSET) @MaxLength(500) videoUrl?: string;
  @IsOptional() @IsInt() @Min(5) @Max(60) durationSeconds?: number;
}

export class AdEventDto {
  @IsUUID() impressionId!: string;
}

export class ReviewCampaignDto {
  @IsIn(['APPROVED', 'REJECTED']) decision!: 'APPROVED' | 'REJECTED';
}
