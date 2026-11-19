import { PAKISTAN_GEO } from '@/modules/partners/data/pakistan-geo.data';

export const AREA_LEVELS = ['province', 'district', 'city', 'school'] as const;
export type AreaLevel = (typeof AREA_LEVELS)[number];

export const isAreaLevel = (value: string): value is AreaLevel =>
  (AREA_LEVELS as readonly string[]).includes(value);

export const GEO_PROVINCES: readonly string[] = Object.keys(PAKISTAN_GEO);

/** Districts of the given provinces, in tree order and without duplicates. */
export const districtsIn = (provinces: readonly string[]): string[] => {
  const names = new Set<string>();
  for (const province of provinces) {
    for (const division of Object.values(PAKISTAN_GEO[province] ?? {})) {
      for (const district of Object.keys(division)) names.add(district);
    }
  }
  return [...names];
};

/** The official spelling of `value` in `names`, ignoring case and surrounding spaces. */
export const officialName = (names: readonly string[], value: string): string | undefined => {
  const wanted = value.trim().toLowerCase();
  return names.find((name) => name.toLowerCase() === wanted);
};

export interface CanonicalArea {
  /** Official names, deduplicated, in the order they were given. */
  names: string[];
  /** Values that match no official name. */
  unknown: string[];
}

const canonicalize = (values: readonly string[], options: readonly string[]): CanonicalArea => {
  const names = new Set<string>();
  const unknown: string[] = [];
  for (const value of values) {
    const name = officialName(options, value);
    if (name) names.add(name);
    else if (value.trim()) unknown.push(value.trim());
  }
  return { names: [...names], unknown };
};

export const canonicalizeProvinces = (values: readonly string[]): CanonicalArea =>
  canonicalize(values, GEO_PROVINCES);

/** Districts must belong to the selected provinces; with none selected, any province's district is allowed. */
export const canonicalizeDistricts = (
  values: readonly string[],
  provinces: readonly string[],
): CanonicalArea =>
  canonicalize(values, districtsIn(provinces.length > 0 ? provinces : GEO_PROVINCES));

/** Province or district names matching a search term, for the admin picker. */
export const matchingProvinces = (term: string): string[] => {
  const wanted = term.trim().toLowerCase();
  return GEO_PROVINCES.filter((name) => name.toLowerCase().includes(wanted));
};

export const matchingDistricts = (term: string, provinces: readonly string[]): string[] => {
  const wanted = term.trim().toLowerCase();
  const scope = canonicalizeProvinces(provinces).names;
  return districtsIn(scope.length > 0 ? scope : GEO_PROVINCES).filter((name) =>
    name.toLowerCase().includes(wanted),
  );
};
