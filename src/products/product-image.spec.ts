import { imageSummary, imageTypeOf, withImage } from './product-image';

const bytes = (...parts: (number[] | string)[]) =>
  Buffer.concat(parts.map((p) => Buffer.from(p as never)));

describe('imageTypeOf (the first bytes of the file)', () => {
  it('PNG / JPEG / WebP', () => {
    expect(imageTypeOf(bytes([0x89, 0x50, 0x4e, 0x47, 0x0d], 'x'))).toBe(
      'image/png',
    );
    expect(imageTypeOf(bytes([0xff, 0xd8, 0xff, 0xe0], 'x'))).toBe(
      'image/jpeg',
    );
    expect(imageTypeOf(bytes('RIFF', [1, 2, 3, 4], 'WEBPVP8 '))).toBe(
      'image/webp',
    );
  });

  it('anything else -> null (a text, a GIF, a PDF, a WAV that is RIFF too)', () => {
    expect(imageTypeOf(bytes('I am not an image'))).toBeNull();
    expect(imageTypeOf(bytes('GIF89a'))).toBeNull();
    expect(imageTypeOf(bytes('%PDF-1.7'))).toBeNull();
    expect(imageTypeOf(bytes('RIFF', [1, 2, 3, 4], 'WAVEfmt '))).toBeNull();
    expect(
      imageTypeOf(bytes('<svg xmlns="http://www.w3.org/2000/svg"/>')),
    ).toBe(null);
  });

  it('an empty or cut file -> null', () => {
    expect(imageTypeOf(bytes())).toBeNull();
    expect(imageTypeOf(bytes([0x89, 0x50]))).toBeNull();
    expect(imageTypeOf(bytes('RIFF', [1, 2, 3, 4]))).toBeNull();
  });
});

describe('the image of a product answer', () => {
  const createdAt = new Date('2026-12-07T08:00:00Z');

  it('imageSummary: mimeType, sizeBytes, updatedAt and nothing else', () => {
    const row = { mimeType: 'image/png', sizeBytes: 70, createdAt };
    expect(imageSummary(row)).toEqual({
      mimeType: 'image/png',
      sizeBytes: 70,
      updatedAt: createdAt,
    });
    // even when the row was read with its bytes
    const full = { ...row, id: 'i1', data: bytes('secret') };
    expect(Object.keys(imageSummary(full))).toEqual([
      'mimeType',
      'sizeBytes',
      'updatedAt',
    ]);
  });

  it('withImage: no image -> image null, the other keys untouched', () => {
    expect(withImage({ id: 'p1', name: 'فرشة', image: null })).toEqual({
      id: 'p1',
      name: 'فرشة',
      image: null,
    });
  });
});
