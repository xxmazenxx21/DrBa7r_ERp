import { Prisma } from '../../generated/prisma/client.js';

/** The biggest image the upload accepts (multer's limits.fileSize): 1 MB. */
export const MAX_IMAGE_BYTES = 1_048_576;

export type ImageMimeType = 'image/png' | 'image/jpeg' | 'image/webp';

/**
 * PURE: the type of an image, from the FIRST BYTES of the file (its "magic
 * bytes"), never from its name or the browser's mimetype, which anyone can
 * change. null = not a PNG, JPEG or WebP.
 *   PNG   89 50 4E 47
 *   JPEG  FF D8 FF
 *   WebP  "RIFF" + 4 bytes of size + "WEBP"
 */
export function imageTypeOf(bytes: Uint8Array): ImageMimeType | null {
  const startsWith = (expected: number[], at = 0) =>
    expected.every((byte, i) => bytes[at + i] === byte);
  if (startsWith([0x89, 0x50, 0x4e, 0x47])) return 'image/png';
  if (startsWith([0xff, 0xd8, 0xff])) return 'image/jpeg';
  const riff = [0x52, 0x49, 0x46, 0x46];
  const webp = [0x57, 0x45, 0x42, 0x50];
  if (startsWith(riff) && startsWith(webp, 8)) return 'image/webp';
  return null;
}

/**
 * What a query may read of a ProductImage: everything but `data`. The bytes
 * are read in ONE place only, GET /products/:id/image (Week 8 rule 1).
 */
export const imageSelect = {
  mimeType: true,
  sizeBytes: true,
  createdAt: true,
} satisfies Prisma.ProductImageSelect;

type ImageRow = Prisma.ProductImageGetPayload<{ select: typeof imageSelect }>;

/** The `image` of every product answer. */
export interface ImageSummary {
  mimeType: string;
  sizeBytes: number;
  updatedAt: Date; // when it was uploaded: an image is never edited, only deleted and uploaded again
}

export function imageSummary(row: ImageRow): ImageSummary {
  return {
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    updatedAt: row.createdAt,
  };
}

/** A product read with `image: { select: imageSelect }` -> the same with its image summary (null = none). */
export function withImage<T extends { image: ImageRow | null }>(
  product: T,
): Omit<T, 'image'> & { image: ImageSummary | null } {
  return {
    ...product,
    image: product.image ? imageSummary(product.image) : null,
  };
}
