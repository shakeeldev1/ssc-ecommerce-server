export const ALLOWED_IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp'] as const;

export type ParsedImageName =
  | { ok: true; sku: string; index: number; extension: string }
  | { ok: false; reason: string };

/**
 * Reads "{SKU}_{n}.{ext}" (for example NB-A5-001_2.jpg). The last underscore separates the
 * image number, so SKUs that contain underscores still parse. Folder parts are ignored.
 */
export function parseImageFilename(fileName: string): ParsedImageName {
  const base = fileName.split(/[\\/]/).pop() ?? '';
  const match = /^(.+)_(\d{1,3})\.([A-Za-z]+)$/.exec(base);
  if (!match) {
    return { ok: false, reason: 'File name must look like SKU_1.jpg (SKU, underscore, number, then jpg, png or webp)' };
  }
  const sku = match[1].trim();
  if (!sku) return { ok: false, reason: 'SKU is missing from the file name' };

  const index = Number(match[2]);
  if (index < 1) return { ok: false, reason: 'Image number must start at 1' };

  const extension = match[3].toLowerCase();
  if (!(ALLOWED_IMAGE_EXTENSIONS as readonly string[]).includes(extension)) {
    return { ok: false, reason: `File type .${extension} is not allowed (use jpg, png or webp)` };
  }
  return { ok: true, sku, index, extension };
}
