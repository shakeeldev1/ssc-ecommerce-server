import { ApiProperty } from '@nestjs/swagger';
import { Equals, IsBoolean } from 'class-validator';

/** Version of the Terms and Privacy text. Bump it when either changes, so each account records what it agreed to. */
export const LEGAL_VERSION = '2026-11';

/**
 * Required on every public sign-up that creates an account. The person must tick both boxes; the server refuses
 * the request otherwise, so consent is never assumed.
 */
export class LegalConsentDto {
  @ApiProperty({ description: 'The person has read and accepts the Terms & Conditions' })
  @IsBoolean()
  @Equals(true, { message: 'You must accept the Terms & Conditions' })
  acceptTerms: boolean;

  @ApiProperty({ description: 'The person has read and accepts the Privacy Policy' })
  @IsBoolean()
  @Equals(true, { message: 'You must accept the Privacy Policy' })
  acceptPrivacy: boolean;
}

export interface ConsentRecord {
  termsAcceptedAt: Date;
  privacyAcceptedAt: Date;
  legalVersion: string;
}

/** The consent fields stored on the account at creation. */
export const consentRecord = (now: Date = new Date()): ConsentRecord => ({
  termsAcceptedAt: now,
  privacyAcceptedAt: now,
  legalVersion: LEGAL_VERSION,
});
