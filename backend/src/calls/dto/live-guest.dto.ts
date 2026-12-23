import { IsBoolean, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export class LiveGuestDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  roomName!: string;

  @IsUUID()
  userId!: string;

  @IsBoolean()
  allow!: boolean;
}
