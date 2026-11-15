import { Partner } from '@/modules/partners/entities/partner.entity';
import { PaymentFrequency } from '@/modules/partners/enums/payment-frequency.enum';
import { PartnerStatus } from '@/modules/partners/enums/partner-status.enum';
import { PartnerType } from '@/modules/partners/enums/partner-type.enum';
import {
  maskCnic,
  toPartnerAdminView,
  toPartnerDirectoryItem,
  toPartnerSelfView,
} from '@/modules/partners/utils/partner-views.util';

const partner = {
  id: 'p-1',
  businessName: 'Gulberg Grill House',
  businessType: PartnerType.RESTAURANT,
  registrationNumber: null,
  description: 'BBQ',
  province: 'Punjab',
  region: 'Lahore Division',
  district: 'Lahore',
  tehsil: 'Model Town',
  place: 'Liberty Market',
  addressLine: 'Shop 12, Main Boulevard',
  publicPhone: '04237123456',
  publicEmail: 'hello@grill.pk',
  ownerFullName: 'Ali Raza',
  ownerCnic: '3520212345678',
  ownerMobile: '03001234567',
  discountPercent: 15,
  maxDiscountAmount: 500,
  commissionPercent: 7.5,
  paymentFrequency: PaymentFrequency.MONTHLY,
  status: PartnerStatus.APPROVED,
  rejectionReason: null,
  approvedAt: new Date('2026-11-01T00:00:00.000Z'),
  createdAt: new Date('2026-10-20T00:00:00.000Z'),
} as unknown as Partner;

describe('partner views', () => {
  it('masks the CNIC to its last four digits', () => {
    expect(maskCnic('3520212345678')).toBe('*********5678');
  });

  it('keeps the CNIC out of the partner-facing view', () => {
    const view = toPartnerSelfView(partner);
    expect(JSON.stringify(view)).not.toContain('3520212345678');
    expect(view).not.toHaveProperty('ownerCnic');
    expect(view).not.toHaveProperty('ownerCnicMasked');
  });

  it('shows only the masked CNIC to admins', () => {
    const view = toPartnerAdminView(partner);
    expect(view.ownerCnicMasked).toBe('*********5678');
    expect(JSON.stringify(view)).not.toContain('3520212345678');
  });

  it('builds the public directory item from explicit fields only, without commission or owner data', () => {
    const item = toPartnerDirectoryItem(partner);
    expect(item).toEqual({
      id: 'p-1',
      businessName: 'Gulberg Grill House',
      businessType: PartnerType.RESTAURANT,
      address: {
        province: 'Punjab',
        region: 'Lahore Division',
        district: 'Lahore',
        tehsil: 'Model Town',
        place: 'Liberty Market',
        addressLine: 'Shop 12, Main Boulevard',
      },
      discountPercent: 15,
      maxDiscountAmount: 500,
      description: 'BBQ',
      publicPhone: '04237123456',
    });
    const serialized = JSON.stringify(item);
    expect(serialized).not.toContain('commission');
    expect(serialized).not.toContain('3520212345678');
    expect(serialized).not.toContain('03001234567');
    expect(serialized).not.toContain('Ali Raza');
  });
});
