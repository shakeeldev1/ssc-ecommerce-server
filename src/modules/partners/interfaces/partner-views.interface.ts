import { PartnerMemberRole } from '@/modules/partners/enums/partner-member-role.enum';
import { PartnerSettlementStatus } from '@/modules/partners/enums/partner-settlement-status.enum';
import { PartnerStatus } from '@/modules/partners/enums/partner-status.enum';
import { PartnerType } from '@/modules/partners/enums/partner-type.enum';
import { PaymentFrequency } from '@/modules/partners/enums/payment-frequency.enum';
import { PartnerTransactionStatus } from '@/modules/partners/enums/partner-transaction-status.enum';
import { SmartCardStatus } from '@/modules/smart-cards/enums/smart-card-status.enum';

export interface PartnerAddressView {
  province: string;
  region: string;
  district: string;
  tehsil: string;
  place: string;
  addressLine: string;
}

export interface PartnerTermsView {
  discountPercent: number;
  maxDiscountAmount: number | null;
  commissionPercent: number;
  paymentFrequency: PaymentFrequency;
}

/** What a partner sees about their own business. Never includes the owner's CNIC. */
export interface PartnerSelfView {
  id: string;
  businessName: string;
  businessType: PartnerType;
  registrationNumber: string | null;
  description: string | null;
  address: PartnerAddressView;
  publicPhone: string;
  publicEmail: string;
  owner: { fullName: string; mobile: string };
  status: PartnerStatus;
  rejectionReason: string | null;
  approvedAt: Date | null;
  terms: PartnerTermsView;
  createdAt: Date;
}

/** Admin view. The CNIC is masked, leaving only the last four digits. */
export interface PartnerAdminView extends PartnerSelfView {
  ownerCnicMasked: string;
}

export interface PartnerMemberView {
  id: string;
  userId: string;
  fullName: string;
  email: string;
  memberRole: PartnerMemberRole;
  joinedAt: Date;
}

export interface AddPartnerMemberResultView {
  member: PartnerMemberView;
  /** True when the email was unknown and a new account was created for this manager. */
  accountCreated: boolean;
  message: string;
}

export interface PartnerAdminDetailView extends PartnerAdminView {
  members: PartnerMemberView[];
  unsettledCommission: number;
  awaitingSettlementAmount: number;
  openSettlementCount: number;
}

/** An offer a student can use now, as shown in the public directory. */
export interface DirectoryOfferView {
  name: string;
  discountType: 'percent' | 'fixed';
  value: number;
  maxDiscountAmount: number | null;
  minBillAmount: number;
  branchName: string | null;
  validTo: Date | null;
}

/** Public directory entry. Carries no commission and no owner details. */
export interface PartnerDirectoryItem {
  id: string;
  businessName: string;
  businessType: PartnerType;
  address: PartnerAddressView;
  discountPercent: number;
  maxDiscountAmount: number | null;
  description: string | null;
  publicPhone: string;
  /** Active offers inside their dates, best first. */
  offers: DirectoryOfferView[];
}

/** Card details a partner may see. No QR token, no CNIC, no holder type or profile. */
export interface CardLookupView {
  cardNumber: string;
  cardholderName: string | null;
  cardStatus: SmartCardStatus;
  expiresAt: Date | null;
  eligible: boolean;
  reason: string | null;
}

export interface PartnerTransactionView {
  id: string;
  invoiceNumber: string;
  status: PartnerTransactionStatus;
  cardNumber: string;
  cardholderName: string | null;
  billAmount: number;
  discountPercent: number;
  maxDiscountAmount: number | null;
  discountAmount: number;
  netAmount: number;
  commissionPercent: number;
  commissionAmount: number;
  settled: boolean;
  createdAt: Date;
}

/** What a cardholder sees about their own sales at partners. No commission. */
export interface CustomerPartnerTransactionView {
  id: string;
  invoiceNumber: string;
  partnerName: string;
  billAmount: number;
  discountAmount: number;
  netAmount: number;
  createdAt: Date;
}

export interface PartnerSettlementView {
  id: string;
  partnerId: string;
  partnerName: string | null;
  status: PartnerSettlementStatus;
  periodStart: string;
  periodEnd: string;
  dueDate: string;
  amount: number;
  transactionCount: number;
  paymentProofUrl: string | null;
  submittedAt: Date | null;
  receivedAt: Date | null;
  cancelledAt: Date | null;
  note: string | null;
  createdAt: Date;
}

export interface PeriodTotalsView {
  transactionCount: number;
  billTotal: number;
  discountTotal: number;
  commissionTotal: number;
}

export interface PartnerOverviewView {
  partner: { id: string; businessName: string; status: PartnerStatus };
  today: PeriodTotalsView;
  month: PeriodTotalsView;
  /** Commission on sales not yet included in any settlement. */
  unsettledCommission: number;
  /** Total of settlements still awaiting payment or confirmation. */
  awaitingSettlementAmount: number;
  /** unsettledCommission + awaitingSettlementAmount: everything the partner still owes. */
  commissionOwed: number;
  nextDueSettlement: {
    id: string;
    amount: number;
    dueDate: string;
    status: PartnerSettlementStatus;
  } | null;
}
