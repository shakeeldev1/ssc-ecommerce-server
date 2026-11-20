import { describe, expect, it } from 'vitest';
import { summariseManifest } from '@/modules/courier/utils/manifest.util';

describe('summariseManifest', () => {
  it('adds up parcels, pieces, weight and COD exactly', () => {
    expect(
      summariseManifest([
        { pieceCount: 2, weightKg: 1.5, codAmount: 1200.1 },
        { pieceCount: 1, weightKg: null, codAmount: 0 },
        { pieceCount: 3, weightKg: 0.25, codAmount: 799.9 },
      ]),
    ).toEqual({ parcels: 3, pieces: 6, weightKg: 1.75, codTotal: 2000 });
  });

  it('is all zeros for an empty manifest', () => {
    expect(summariseManifest([])).toEqual({ parcels: 0, pieces: 0, weightKg: 0, codTotal: 0 });
  });
});
