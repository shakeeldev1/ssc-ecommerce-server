import { describe, expect, it } from 'vitest';
import { detectImageType } from '@/common/utils/image-signature.util';

describe('detectImageType', () => {
  it('recognises JPEG, PNG and WEBP by their leading bytes', () => {
    expect(detectImageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]))).toBe('jpeg');
    expect(
      detectImageType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])),
    ).toBe('png');
    const webp = Buffer.concat([
      Buffer.from('RIFF'),
      Buffer.from([0x24, 0x00, 0x00, 0x00]),
      Buffer.from('WEBP'),
    ]);
    expect(detectImageType(webp)).toBe('webp');
  });

  it('rejects an executable or script renamed as an image', () => {
    expect(detectImageType(Buffer.from('MZ\x90\x00 not an image'))).toBeNull();
    expect(detectImageType(Buffer.from('<script>alert(1)</script>'))).toBeNull();
  });

  it('rejects a buffer too short to carry a signature', () => {
    expect(detectImageType(Buffer.from([0xff, 0xd8]))).toBeNull();
    expect(detectImageType(Buffer.alloc(0))).toBeNull();
  });
});
