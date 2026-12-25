import { describe, expect, it } from 'vitest';
import { readPaletteKey } from '../../../frontend/lib/keyboard';

const key = (over: Record<string, unknown> = {}) =>
  ({ key: 'k', metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, repeat: false, ...over }) as Parameters<typeof readPaletteKey>[0];

describe('readPaletteKey', () => {
  it('toggles on Cmd+K and Ctrl+K', () => {
    expect(readPaletteKey(key({ metaKey: true }))).toBe('toggle');
    expect(readPaletteKey(key({ ctrlKey: true, key: 'K' }))).toBe('toggle');
  });

  it('holding the keys does not toggle again (typed characters went to a closed palette)', () => {
    expect(readPaletteKey(key({ metaKey: true, repeat: true }))).toBe('repeat');
  });

  it('leaves other keys alone', () => {
    for (const over of [{}, { metaKey: true, shiftKey: true }, { ctrlKey: true, altKey: true }, { metaKey: true, key: 'j' }]) {
      expect(readPaletteKey(key(over))).toBeNull();
    }
  });
});
