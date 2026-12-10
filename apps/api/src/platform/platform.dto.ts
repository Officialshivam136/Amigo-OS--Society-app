import {
  IsIn,
  IsOptional,
  IsString,
  Length,
  Matches,
  Validate,
  ValidatorConstraint,
} from 'class-validator';
import { INDIAN_MOBILE } from '../auth/auth.dto';

@ValidatorConstraint({ name: 'ianaTimezone', async: false })
class IanaTimezone {
  validate(v: unknown) {
    if (typeof v !== 'string') return false;
    try {
      // Accepts every name the runtime understands, including aliases like Asia/Kolkata (listed as Asia/Calcutta).
      new Intl.DateTimeFormat('en', { timeZone: v });
      return true;
    } catch {
      return false;
    }
  }
  defaultMessage() {
    return 'timezone must be a valid IANA timezone such as Asia/Kolkata';
  }
}

export class CreateSocietyDto {
  @IsString() @Length(3, 120) name!: string;
  @Matches(/^[A-Z0-9-]{3,20}$/, {
    message: 'code must be 3-20 uppercase letters, digits or dashes',
  })
  code!: string;
  @IsOptional() @IsString() @Length(1, 300) address?: string;
  @IsOptional() @IsString() @Length(1, 80) city?: string;
  @IsOptional() @IsString() @Length(1, 80) state?: string;
  @IsOptional() @Matches(/^\d{6}$/, { message: 'pincode must be 6 digits' }) pincode?: string;
  @IsOptional() @Validate(IanaTimezone) timezone?: string;
  @Matches(INDIAN_MOBILE, {
    message: 'admin_mobile must be a valid Indian mobile number like +919876543210',
  })
  admin_mobile!: string;
  @IsString() @Length(2, 80) admin_name!: string;
}

export class UpdateSocietyStatusDto {
  @IsIn(['ACTIVE', 'INACTIVE']) status!: 'ACTIVE' | 'INACTIVE';
}

export class UpdateSocietyDetailsDto {
  @IsOptional() @IsString() @Length(3, 120) name?: string;
  @IsOptional() @IsString() @Length(0, 300) address?: string;
  @IsOptional() @IsString() @Length(0, 80) city?: string;
  @IsOptional() @IsString() @Length(0, 80) state?: string;
  @IsOptional() @Matches(/^(\d{6})?$/, { message: 'pincode must be 6 digits' }) pincode?: string;
  @IsOptional() @Validate(IanaTimezone) timezone?: string;
}

export class AddPersonDto {
  @Matches(INDIAN_MOBILE, {
    message: 'mobile must be a valid Indian mobile number like +919876543210',
  })
  mobile!: string;
  @IsString() @Length(2, 80) name!: string;
}

export class SetAdminStatusDto {
  @IsIn(['ACTIVE', 'SUSPENDED']) status!: 'ACTIVE' | 'SUSPENDED';
}
