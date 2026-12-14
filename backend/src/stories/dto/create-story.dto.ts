import { IsIn, IsOptional, IsString, IsUrl, MaxLength } from 'class-validator';

export class CreateStoryDto {
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(2048)
  mediaUrl!: string;

  @IsIn(['image', 'video'])
  mediaType!: 'image' | 'video';

  @IsOptional()
  @IsString()
  @MaxLength(300)
  caption?: string;

  @IsOptional()
  @IsIn(['PUBLIC', 'FOLLOWERS'])
  visibility?: 'PUBLIC' | 'FOLLOWERS';
}
