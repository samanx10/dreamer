import { describe, expect, it } from 'vitest';
import { formatDuration } from '../../../frontend/lib/format';

describe('formatDuration', () => {
  it.each([
    [400, '0s'],
    [45_000, '45s'],
    [154_000, '2m 34s'],
    [3_599_000, '59m 59s'],
    [3_600_000, '1h 00m'],
    [10_843_000, '3h 00m'],
  ])('%i ms is %s', (ms, text) => expect(formatDuration(ms)).toBe(text));
});
