import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDefined,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  Length,
  Min,
  ValidateNested,
} from 'class-validator';
import { PUSH_CATEGORIES } from './push';

class KeysDto {
  @IsString() @Length(10, 200) p256dh!: string;
  @IsString() @Length(10, 100) auth!: string;
}

export class SubscriptionDto {
  // Push services are always https. Anything else is rejected so we never POST to an arbitrary address.
  @IsUrl({ protocols: ['https'], require_protocol: true, require_tld: true }) endpoint!: string;
  @IsDefined() @ValidateNested() @Type(() => KeysDto) keys!: KeysDto;
  // PushSubscription.toJSON() includes this field (usually null in Chrome).
  @IsOptional() @IsNumber() @Min(0) expirationTime?: number | null;
}

export class RegisterDeviceDto {
  @IsDefined() @ValidateNested() @Type(() => SubscriptionDto) subscription!: SubscriptionDto;
  @IsOptional() @IsIn(['WEB']) platform?: 'WEB';
}

export class UnregisterDeviceDto {
  @IsUrl({ protocols: ['https'], require_protocol: true, require_tld: true }) endpoint!: string;
}

export class UpdatePreferenceDto {
  @IsIn(PUSH_CATEGORIES.map((c) => c.category)) category!: string;
  @IsBoolean() push_enabled!: boolean;
}
