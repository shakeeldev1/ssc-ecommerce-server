import { PAKISTAN_GEO, PakistanGeoTree } from '@/modules/partners/data/pakistan-geo.data';

export interface PartnerGeoAddress {
  province: string;
  region: string;
  district: string;
  tehsil: string;
}

const hasOwn = (object: object, key: string): boolean => Object.hasOwn(object, key);

/**
 * Checks the province, region (division), district and tehsil against the Pakistan dataset, the
 * same cascade the student registration form uses. A district with no preset tehsils accepts a
 * free-text tehsil. Returns the first problem found, or null when the address is valid.
 * The geo tree is a parameter only so tests can exercise shapes the bundled data does not contain.
 */
export const findGeoAddressError = (
  address: PartnerGeoAddress,
  geo: PakistanGeoTree = PAKISTAN_GEO,
): string | null => {
  if (!hasOwn(geo, address.province)) {
    return 'Select a valid province';
  }
  const regions = geo[address.province];
  if (!hasOwn(regions, address.region)) {
    return 'Select a valid region for this province';
  }
  const districts = regions[address.region];
  if (!hasOwn(districts, address.district)) {
    return 'Select a valid district for this region';
  }
  const tehsils = districts[address.district];
  if (tehsils.length > 0 && !tehsils.includes(address.tehsil)) {
    return 'Select a valid tehsil for this district';
  }
  return null;
};
