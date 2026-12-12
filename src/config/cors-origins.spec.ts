import { describe, expect, it } from 'vitest';
import { parseCorsOrigins } from './configuration';

describe('parseCorsOrigins', () => {
  it('keeps every configured storefront address, including the www variant', () => {
    expect(
      parseCorsOrigins(
        'https://ssc-e-commerce.vercel.app,https://studentsmartcardpak.store,https://www.studentsmartcardpak.store',
      ),
    ).toEqual([
      'https://ssc-e-commerce.vercel.app',
      'https://studentsmartcardpak.store',
      'https://www.studentsmartcardpak.store',
    ]);
  });

  it('lowercases origins, so a capital letter in the setting cannot block the site', () => {
    expect(parseCorsOrigins('https://SS-e-commerce.vercel.app')).toEqual([
      'https://ss-e-commerce.vercel.app',
    ]);
  });

  it('removes trailing slashes and surrounding spaces', () => {
    expect(parseCorsOrigins(' https://studentsmartcardpak.store/ , https://www.studentsmartcardpak.store/ ')).toEqual([
      'https://studentsmartcardpak.store',
      'https://www.studentsmartcardpak.store',
    ]);
  });

  it('removes duplicates and empty entries', () => {
    expect(parseCorsOrigins('https://a.example,,https://A.example/,https://a.example')).toEqual([
      'https://a.example',
    ]);
  });
});
