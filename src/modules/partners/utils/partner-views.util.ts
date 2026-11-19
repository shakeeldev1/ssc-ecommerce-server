import { PartnerMember } from '@/modules/partners/entities/partner-member.entity';
import { PartnerSettlement } from '@/modules/partners/entities/partner-settlement.entity';
import { PartnerTransaction } from '@/modules/partners/entities/partner-transaction.entity';
import { Partner } from '@/modules/partners/entities/partner.entity';
import {
  CustomerPartnerTransactionView,
  PartnerAdminView,
  PartnerDirectoryItem,
  PartnerMemberView,
  PartnerSelfView,
  PartnerSettlementView,
  PartnerTransactionView,
} from '@/modules/partners/interfaces/partner-views.interface';

/** Shows only the last four digits of a CNIC. */
export const maskCnic = (cnic: string): string => `${'*'.repeat(9)}${cnic.slice(-4)}`;

export const toPartnerSelfView = (partner: Partner): PartnerSelfView => ({
  id: partner.id,
  businessName: partner.businessName,
  businessType: partner.businessType,
  registrationNumber: partner.registrationNumber,
  description: partner.description,
  address: {
    province: partner.province,
    region: partner.region,
    district: partner.district,
    tehsil: partner.tehsil,
    place: partner.place,
    addressLine: partner.addressLine,
  },
  publicPhone: partner.publicPhone,
  publicEmail: partner.publicEmail,
  owner: { fullName: partner.ownerFullName, mobile: partner.ownerMobile },
  status: partner.status,
  rejectionReason: partner.rejectionReason,
  approvedAt: partner.approvedAt,
  terms: {
    discountPercent: partner.discountPercent,
    maxDiscountAmount: partner.maxDiscountAmount,
    commissionPercent: partner.commissionPercent,
    paymentFrequency: partner.paymentFrequency,
  },
  createdAt: partner.createdAt,
});

export const toPartnerAdminView = (partner: Partner): PartnerAdminView => ({
  ...toPartnerSelfView(partner),
  ownerCnicMasked: maskCnic(partner.ownerCnic),
});

/** Public directory projection. Built from explicit fields so nothing sensitive leaks through. */
export const toPartnerDirectoryItem = (partner: Partner): Omit<PartnerDirectoryItem, 'offers'> => ({
  id: partner.id,
  businessName: partner.businessName,
  businessType: partner.businessType,
  address: {
    province: partner.province,
    region: partner.region,
    district: partner.district,
    tehsil: partner.tehsil,
    place: partner.place,
    addressLine: partner.addressLine,
  },
  discountPercent: partner.discountPercent,
  maxDiscountAmount: partner.maxDiscountAmount,
  description: partner.description,
  publicPhone: partner.publicPhone,
});

export const toMemberView = (member: PartnerMember): PartnerMemberView => ({
  id: member.id,
  userId: member.userId,
  fullName: member.user.fullName,
  email: member.user.email,
  memberRole: member.memberRole,
  joinedAt: member.createdAt,
});

/** Partner-side transaction view. Includes the partner's own commission, which the partner owes. */
export const toPartnerTransactionView = (tx: PartnerTransaction): PartnerTransactionView => ({
  id: tx.id,
  invoiceNumber: tx.invoiceNumber,
  status: tx.status,
  cardNumber: tx.cardNumber,
  cardholderName: tx.customer?.fullName ?? null,
  billAmount: tx.billAmount,
  discountPercent: tx.discountPercentSnapshot,
  maxDiscountAmount: tx.maxDiscountAmountSnapshot,
  discountAmount: tx.discountAmount,
  netAmount: tx.netAmount,
  commissionPercent: tx.commissionPercentSnapshot,
  commissionAmount: tx.commissionAmount,
  settled: tx.settlementId !== null,
  createdAt: tx.createdAt,
});

/** Cardholder-side view. No commission and no partner terms. */
export const toCustomerTransactionView = (
  tx: PartnerTransaction,
  partnerName: string,
): CustomerPartnerTransactionView => ({
  id: tx.id,
  invoiceNumber: tx.invoiceNumber,
  partnerName,
  billAmount: tx.billAmount,
  discountAmount: tx.discountAmount,
  netAmount: tx.netAmount,
  createdAt: tx.createdAt,
});

export const toSettlementView = (
  settlement: PartnerSettlement,
  partnerName: string | null = null,
): PartnerSettlementView => ({
  id: settlement.id,
  partnerId: settlement.partnerId,
  partnerName,
  status: settlement.status,
  periodStart: settlement.periodStart,
  periodEnd: settlement.periodEnd,
  dueDate: settlement.dueDate,
  amount: settlement.amount,
  transactionCount: settlement.transactionCount,
  paymentProofUrl: settlement.paymentProofUrl,
  submittedAt: settlement.submittedAt,
  receivedAt: settlement.receivedAt,
  cancelledAt: settlement.cancelledAt,
  note: settlement.note,
  createdAt: settlement.createdAt,
});
