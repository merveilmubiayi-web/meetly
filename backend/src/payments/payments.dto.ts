import { IsBoolean, IsIn, IsInt, IsString, IsUUID, Matches, Max, Min } from 'class-validator';

const KEY = /^[A-Za-z0-9_-]{8,64}$/;

export class PaymentDto {
  @Matches(KEY) clientKey!: string;
  @IsInt() @Min(100) @Max(100_000_000) amountCents!: number;
  @Matches(/^\+?[0-9]{9,15}$/) phone!: string;
}

export class TopUpDto extends PaymentDto {
  @IsIn(['CREDITS', 'AD_BUDGET']) purpose!: 'CREDITS' | 'AD_BUDGET';
}

export class GiftDto {
  @Matches(KEY) clientKey!: string;
  @IsUUID() creatorId!: string;
  @IsString() gift!: string;
}

export class SubscribeDto {
  @Matches(KEY) clientKey!: string;
  @IsUUID() creatorId!: string;
}

export class KeyDto { @Matches(KEY) clientKey!: string }
export class ApproveDto { @IsBoolean() approve!: boolean }
export class ReleaseDto {
  @Matches(KEY) clientKey!: string;
  @IsUUID() userId!: string;
  @IsInt() @Min(1) @Max(100_000_000) amountCents!: number;
}
