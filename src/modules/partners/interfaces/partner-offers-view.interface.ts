import { PartnerOfferDiscountType } from '@/modules/partners/enums/partner-offer-discount-type.enum';
import { PartnerOfferStatus } from '@/modules/partners/enums/partner-offer-status.enum';

export interface PartnerBranchView {
  id: string;
  name: string;
  district: string;
  tehsil: string | null;
  addressLine: string;
  phone: string | null;
  isActive: boolean;
  createdAt: Date;
}

export interface PartnerOfferView {
  id: string;
  name: string;
  branchId: string | null;
  branchName: string | null;
  discountType: PartnerOfferDiscountType;
  value: number;
  maxDiscountAmount: number | null;
  minBillAmount: number;
  validFrom: Date | null;
  validTo: Date | null;
  priority: number;
  status: PartnerOfferStatus;
  createdAt: Date;
}
