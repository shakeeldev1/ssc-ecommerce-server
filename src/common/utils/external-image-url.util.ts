/**
 * Validates an image link a vendor or admin pastes instead of uploading a file.
 *
 * The server never fetches the link. It only stores it, so this check exists to keep the
 * shopper-facing page from pointing at internal hosts, login-protected links, or pages that
 * are not images. It is a pure function so it can be tested without a network.
 */

export const MAX_EXTERNAL_IMAGE_URL_LENGTH = 2048;

const IMAGE_EXTENSION = /\.(jpe?g|png|webp|gif|avif)$/;

/** Well-known image hosts whose links often carry no file extension. */
const KNOWN_IMAGE_HOSTS = new Set(['res.cloudinary.com', 'images.unsplash.com', 'i.imgur.com']);

const INTERNAL_SUFFIXES = ['.localhost', '.local', '.internal', '.localdomain', '.lan'];

export type ExternalImageUrlResult = { ok: true; url: string } | { ok: false; message: string };

export function validateExternalImageUrl(raw: string): ExternalImageUrlResult {
  const input = (raw ?? '').trim();

  if (input.length === 0) {
    return { ok: false, message: 'Enter an image link' };
  }
  if (input.length > MAX_EXTERNAL_IMAGE_URL_LENGTH) {
    return {
      ok: false,
      message: `Image link is too long (maximum ${MAX_EXTERNAL_IMAGE_URL_LENGTH} characters)`,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(input);
  } catch {
    return { ok: false, message: 'Enter a valid image link, for example https://example.com/photo.jpg' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, message: 'Image link must start with https://' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, message: 'Image link cannot contain a username or password' };
  }
  if (parsed.port !== '') {
    return { ok: false, message: 'Image link must use the standard HTTPS port (no custom port)' };
  }

  const host = parsed.hostname.toLowerCase();

  // IP literals (both IPv4 and IPv6) are refused outright. That covers loopback, private,
  // link-local and reserved ranges without maintaining a list of them. Real image hosts have names.
  if (host.startsWith('[') || /^[\d.]+$/.test(host)) {
    return { ok: false, message: 'Image link must use a domain name, not an IP address' };
  }
  if (!host.includes('.')) {
    return { ok: false, message: 'Image link must use a public domain name' };
  }
  if (host === 'localhost' || INTERNAL_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    return { ok: false, message: 'Image link must point to a public server' };
  }

  // Google search thumbnails (gstatic.com, google.com) are temporary copies served for search, not the
  // product's own image, and they carry no file extension. Say so, rather than the generic message.
  if (host === 'gstatic.com' || host.endsWith('.gstatic.com') || host === 'google.com' || host.endsWith('.google.com')) {
    return {
      ok: false,
      message:
        "Google search thumbnails can't be used. Upload the photo, or copy the image address from the product's own website.",
    };
  }

  const isKnownHost = KNOWN_IMAGE_HOSTS.has(host);
  if (!isKnownHost && !IMAGE_EXTENSION.test(parsed.pathname.toLowerCase())) {
    return {
      ok: false,
      message:
        'Image link must point directly to an image file (.jpg, .jpeg, .png, .webp, .gif or .avif)',
    };
  }

  return { ok: true, url: parsed.href };
}
