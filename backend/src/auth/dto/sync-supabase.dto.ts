import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class SyncSupabaseDto {
  @IsString()
  @MinLength(100)
  @MaxLength(8192)
  supabaseAccessToken!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  deviceLabel?: string;
}
