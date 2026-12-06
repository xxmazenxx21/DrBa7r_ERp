import { isValidLogo, LOGO_MAX_BYTES } from './settings.service';

// The logo rule of PATCH /settings (no DB, Week 5 Task 7).
describe('isValidLogo', () => {
  const dataUrl = (type: string, bytes: number) =>
    `data:image/${type};base64,${Buffer.alloc(bytes, 7).toString('base64')}`;

  it('accepts a PNG / JPEG data URL up to 500KB (decoded)', () => {
    expect(isValidLogo(dataUrl('png', 100))).toBe(true);
    expect(isValidLogo(dataUrl('jpeg', LOGO_MAX_BYTES))).toBe(true);
    expect(isValidLogo(dataUrl('png', LOGO_MAX_BYTES - 1))).toBe(true); // "=" padding
  });

  it('refuses a picture over 500KB', () => {
    expect(isValidLogo(dataUrl('png', LOGO_MAX_BYTES + 1))).toBe(false);
    expect(isValidLogo(dataUrl('png', 600 * 1024))).toBe(false);
  });

  it('refuses anything that is not a PNG / JPEG base64 data URL', () => {
    expect(isValidLogo('hello')).toBe(false);
    expect(isValidLogo(dataUrl('gif', 10))).toBe(false);
    expect(isValidLogo('data:image/png,iVBORw0KGgo=')).toBe(false); // not base64
    expect(isValidLogo('data:image/png;base64,abc')).toBe(false); // bad length
    expect(isValidLogo('data:image/png;base64,ab!d')).toBe(false);
  });
});
