import { findGeoAddressError } from '@/modules/partners/utils/partner-address.util';

describe('findGeoAddressError', () => {
  it('accepts a province, region, district and listed tehsil from the dataset', () => {
    expect(
      findGeoAddressError({
        province: 'Punjab',
        region: 'Lahore Division',
        district: 'Lahore',
        tehsil: 'Model Town',
      }),
    ).toBeNull();
  });

  it('rejects an unknown province', () => {
    expect(
      findGeoAddressError({ province: 'Atlantis', region: 'x', district: 'x', tehsil: 'x' }),
    ).toBe('Select a valid province');
  });

  it('rejects a region that does not belong to the province', () => {
    expect(
      findGeoAddressError({
        province: 'Sindh',
        region: 'Lahore Division',
        district: 'Lahore',
        tehsil: 'Model Town',
      }),
    ).toBe('Select a valid region for this province');
  });

  it('rejects a district that does not belong to the region', () => {
    expect(
      findGeoAddressError({
        province: 'Punjab',
        region: 'Lahore Division',
        district: 'Karachi East',
        tehsil: 'Model Town',
      }),
    ).toBe('Select a valid district for this region');
  });

  it('rejects a tehsil that is not in the list when the district has a preset list', () => {
    expect(
      findGeoAddressError({
        province: 'Punjab',
        region: 'Lahore Division',
        district: 'Lahore',
        tehsil: 'Somewhere Else',
      }),
    ).toBe('Select a valid tehsil for this district');
  });

  it('accepts a free-text tehsil when the district has no preset tehsils', () => {
    // The bundled dataset lists tehsils for every district, so this shape is supplied directly.
    const geo = { Punjab: { 'Test Division': { 'Open District': [] as string[] } } };
    expect(
      findGeoAddressError(
        {
          province: 'Punjab',
          region: 'Test Division',
          district: 'Open District',
          tehsil: 'Village-based tehsil typed by the partner',
        },
        geo,
      ),
    ).toBeNull();
  });

  it('does not treat inherited object keys as valid names', () => {
    expect(
      findGeoAddressError({ province: 'constructor', region: 'x', district: 'x', tehsil: 'x' }),
    ).toBe('Select a valid province');
  });
});
