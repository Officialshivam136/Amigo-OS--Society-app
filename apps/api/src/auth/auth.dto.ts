import { IsIn, IsString, Length, Matches, MaxLength } from 'class-validator';

/** Indian mobile numbers only for the pilot, in E.164 form (the apps add the +91). */
export const INDIAN_MOBILE = /^\+91[6-9]\d{9}$/;

export class OtpRequestDto {
  @Matches(INDIAN_MOBILE, {
    message: 'mobile must be a valid Indian mobile number like +919876543210',
  })
  mobile!: string;
}

export class OtpVerifyDto {
  @Matches(INDIAN_MOBILE, {
    message: 'mobile must be a valid Indian mobile number like +919876543210',
  })
  mobile!: string;

  @Matches(/^\d{6}$/, { message: 'otp must be 6 digits' })
  otp!: string;
}

export class RefreshDto {
  @IsString()
  @Length(20, 200)
  refresh_token!: string;
}

export class UpdateProfileDto {
  @IsString()
  @Length(2, 80)
  @MaxLength(80)
  name!: string;
}

/** The person must type the word, so a stray tap or a replayed request cannot delete an account. */
export class DeleteAccountDto {
  @IsIn(['DELETE'], { message: 'Type DELETE to confirm' }) confirm!: string;
}
