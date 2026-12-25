import { ApiProperty } from '@nestjs/swagger';
import { AuthTokensDto } from '@/modules/auth/dto/auth-tokens.dto';
import { SmartCardStatus } from '@/modules/smart-cards/enums/smart-card-status.enum';

/**
 * What the activation produced, so the client knows how to continue:
 * - created:        a brand-new account was made; prompt for a password next.
 * - linked:         the card was attached to an account that already existed.
 * - reactivated:    an existing (suspended/expired) card on the holder's own
 *                   account was re-synced from the issuer and is active again.
 * - already_active: the card was already active on the holder's own account.
 */
export type CardActivationOutcome = 'created' | 'linked' | 'reactivated' | 'already_active';

export class CardActivationResultDto extends AuthTokensDto {
  @ApiProperty({ enum: ['created', 'linked', 'reactivated', 'already_active'] })
  outcome: CardActivationOutcome;

  /** False only for freshly-created accounts, which must set a real password next. */
  @ApiProperty()
  isPasswordSet: boolean;

  /** The linked card's status, or null when the account was imported without a card. */
  @ApiProperty({ enum: SmartCardStatus, nullable: true })
  cardStatus: SmartCardStatus | null;
}
