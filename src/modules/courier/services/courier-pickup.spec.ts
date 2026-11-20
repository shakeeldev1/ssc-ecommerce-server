import { describe, expect, it } from 'vitest';
import { toPickupView } from '@/modules/courier/services/courier-portal.service';
import { StoreProfile } from '@/modules/store-profile/entities/store-profile.entity';
import { VendorBranch } from '@/modules/vendors/entities/vendor-branch.entity';

const branch = {
  name: 'Gulberg showroom',
  phone: '+92 300 1111111',
  addressLine1: 'Plot 4, Main Boulevard',
  city: 'Lahore',
} as unknown as VendorBranch;

const store = {
  name: 'Student Smart Card PAK',
  phone: '+92 300 2222222',
  addressLine1: 'Head office, Shahrah-e-Faisal',
  city: 'Karachi',
} as unknown as StoreProfile;

describe('toPickupView', () => {
  it('collects a branch parcel from the branch', () => {
    expect(toPickupView(branch, store)?.name).toBe('Gulberg showroom');
  });

  it('collects a store parcel from the store’s dispatch address', () => {
    expect(toPickupView(null, store)).toEqual({
      name: 'Student Smart Card PAK',
      phone: '+92 300 2222222',
      addressLine1: 'Head office, Shahrah-e-Faisal',
      city: 'Karachi',
    });
  });

  it('gives no pickup for a store parcel until the store address is set', () => {
    expect(toPickupView(null, null)).toBeNull();
  });
});
