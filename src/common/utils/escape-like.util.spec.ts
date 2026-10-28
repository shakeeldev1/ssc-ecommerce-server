import { describe, expect, it } from 'vitest';
import { escapeLike } from '@/common/utils/escape-like.util';

describe('escapeLike', () => {
  it('escapes LIKE wildcards and the escape character', () => {
    expect(escapeLike('50%_off\\sale')).toBe('50\\%\\_off\\\\sale');
  });

  it('leaves ordinary search text unchanged', () => {
    expect(escapeLike('usb cable')).toBe('usb cable');
  });
});
