/**
 * Bytes that start with a real PNG signature, so an upload passes the image check and reaches the
 * storage step. Tests use this when they want to exercise what happens after validation.
 */
export const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
