import { ExternalHolderType } from '@/modules/students/enums/external-holder-type.enum';
import { SmartCardStatus } from '@/modules/smart-cards/enums/smart-card-status.enum';

/**
 * One card as the admin review list shows it. Deliberately omits the QR token, which lets anyone
 * holding it verify the card, and the password hash of the holder's account.
 */
export interface AdminSmartCardRow {
  id: string;
  cardNumber: string;
  status: SmartCardStatus;
  issuedAt: Date;
  expiresAt: Date;
  createdAt: Date;
  holder: {
    userId: string;
    fullName: string | null;
    email: string | null;
    phone: string | null;
    studentIdNumber: string | null;
    holderType: ExternalHolderType | null;
    institutionName: string | null;
  };
}
