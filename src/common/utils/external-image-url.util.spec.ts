import { describe, expect, it } from 'vitest';
import { MAX_EXTERNAL_IMAGE_URL_LENGTH, validateExternalImageUrl } from './external-image-url.util';

const messageOf = (raw: string): string => {
  const result = validateExternalImageUrl(raw);
  if (result.ok) throw new Error(`expected rejection for ${raw}`);
  return result.message;
};

describe('validateExternalImageUrl', () => {
  it.each([
    'https://cdn.example.com/products/tee-red.jpg',
    'https://cdn.example.com/products/tee-red.JPEG',
    'https://cdn.example.com/a/b/c.png?width=800',
    'https://cdn.example.com/a.webp',
    'https://cdn.example.com/a.gif',
    'https://cdn.example.com/a.avif',
    'https://res.cloudinary.com/demo/image/upload/sample',
    'https://images.unsplash.com/photo-123',
  ])('accepts %s', (raw) => {
    const result = validateExternalImageUrl(raw);
    expect(result.ok).toBe(true);
  });

  it('trims surrounding spaces and returns the normalised link', () => {
    const result = validateExternalImageUrl('  https://cdn.example.com/a.jpg  ');
    expect(result).toEqual({ ok: true, url: 'https://cdn.example.com/a.jpg' });
  });

  it('rejects http', () => {
    expect(messageOf('http://cdn.example.com/a.jpg')).toBe('Image link must start with https://');
  });

  it('rejects localhost and its subdomains', () => {
    expect(messageOf('https://localhost/a.jpg')).toBe('Image link must use a public domain name');
    expect(messageOf('https://api.localhost/a.jpg')).toBe('Image link must point to a public server');
    expect(messageOf('https://printer.local/a.jpg')).toBe('Image link must point to a public server');
  });

  it('rejects loopback and private IPv4 literals', () => {
    const ip = 'Image link must use a domain name, not an IP address';
    expect(messageOf('https://127.0.0.1/a.jpg')).toBe(ip);
    expect(messageOf('https://10.0.0.5/a.jpg')).toBe(ip);
    expect(messageOf('https://192.168.1.10/a.jpg')).toBe(ip);
    expect(messageOf('https://169.254.169.254/latest/meta-data.jpg')).toBe(ip);
  });

  it('rejects IPv6 literals', () => {
    expect(messageOf('https://[::1]/a.jpg')).toBe(
      'Image link must use a domain name, not an IP address',
    );
  });

  it('rejects links with a username or password', () => {
    expect(messageOf('https://user:pass@cdn.example.com/a.jpg')).toBe(
      'Image link cannot contain a username or password',
    );
    expect(messageOf('https://user@cdn.example.com/a.jpg')).toBe(
      'Image link cannot contain a username or password',
    );
  });

  it('rejects a link without an image extension', () => {
    expect(messageOf('https://cdn.example.com/product/page')).toBe(
      'Image link must point directly to an image file (.jpg, .jpeg, .png, .webp, .gif or .avif)',
    );
  });

  it('explains Google search thumbnails instead of the generic extension message', () => {
    expect(
      messageOf('https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRgI3fF6&s=10'),
    ).toMatch(/Google search thumbnails can't be used/);
    expect(messageOf('https://www.google.com/imgres?imgurl=x')).toMatch(/Google search thumbnails/);
  });

  it('rejects a link that is too long', () => {
    const long = `https://cdn.example.com/${'a'.repeat(MAX_EXTERNAL_IMAGE_URL_LENGTH)}.jpg`;
    expect(messageOf(long)).toBe(
      `Image link is too long (maximum ${MAX_EXTERNAL_IMAGE_URL_LENGTH} characters)`,
    );
  });

  it('rejects an explicit non-default port', () => {
    expect(messageOf('https://cdn.example.com:8443/a.jpg')).toBe(
      'Image link must use the standard HTTPS port (no custom port)',
    );
  });

  it('rejects empty and unparsable input', () => {
    expect(messageOf('   ')).toBe('Enter an image link');
    expect(messageOf('not a url')).toMatch(/Enter a valid image link/);
  });
});
