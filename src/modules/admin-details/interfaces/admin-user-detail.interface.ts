import { ExternalHolderType } from '@/modules/students/enums/external-holder-type.enum';
import { Gender } from '@/modules/students/enums/gender.enum';
import { OrderStatus } from '@/modules/orders/enums/order-status.enum';
import { PaymentStatus } from '@/modules/orders/enums/payment-status.enum';
import { SmartCardStatus } from '@/modules/smart-cards/enums/smart-card-status.enum';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { UserStatus } from '@/modules/users/enums/user-status.enum';
import { VendorStatus } from '@/modules/vendors/enums/vendor-status.enum';

/**
 * Everything an admin needs to see about one account. Deliberately excludes the password hash,
 * the QR tokens of cards and the reset/OTP material.
 */
export interface AdminUserDetail {
  user: {
    id: string;
    fullName: string;
    email: string;
    phone: string | null;
    role: UserRole;
    status: UserStatus;
    isEmailVerified: boolean;
    isPhoneVerified: boolean;
    isPasswordSet: boolean;
    createdAt: Date;
  };
  studentProfile: {
    id: string;
    studentIdNumber: string;
    photoUrl: string | null;
    dateOfBirth: string | null;
    gender: Gender | null;
    holderType: ExternalHolderType | null;
    institutionName: string | null;
    districtName: string | null;
    regionName: string | null;
    externalClassName: string | null;
    externalSectionName: string | null;
    externalRollNumber: string | null;
    externalProductVariant: number | null;
    externalCoverageAmount: number | null;
    externalFatherName: string | null;
    externalGuardianName: string | null;
    externalGuardianRelationship: string | null;
    externalGuardianMobile: string | null;
    externalContactNumber: string | null;
    externalEmail: string | null;
    externalCnicNumber: string | null;
    externalBFormNumber: string | null;
    externalAddress: string | null;
    externalCity: string | null;
  } | null;
  cards: {
    id: string;
    cardNumber: string;
    status: SmartCardStatus;
    issuedAt: Date;
    expiresAt: Date;
  }[];
  addresses: {
    id: string;
    label: string;
    line1: string;
    line2: string | null;
    city: string;
    state: string;
    postalCode: string | null;
    country: string;
    isDefault: boolean;
  }[];
  vendor: {
    id: string;
    businessName: string;
    businessType: string | null;
    status: VendorStatus;
    contactPhone: string;
    rejectionReason: string | null;
  } | null;
  orders: {
    totalCount: number;
    recent: {
      id: string;
      orderNumber: string;
      status: OrderStatus;
      paymentStatus: PaymentStatus;
      totalAmount: number;
      createdAt: Date;
    }[];
  };
}
