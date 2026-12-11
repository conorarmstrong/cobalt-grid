import { describe, expect, it } from 'vitest';
import { daysUntil } from '../apps/demos/src/demos/daysUntil';

describe('daysUntil', () => {
  it('counts whole calendar days at any time of day', () => {
    for (const time of ['00:00:00', '00:00:01', '12:00:00', '23:59:59']) {
      const now = new Date(`2026-03-10T${time}`);
      expect(daysUntil('2026-03-10', now)).toBe(0);
      expect(daysUntil('2026-03-11', now)).toBe(1);
      expect(daysUntil('2026-03-09', now)).toBe(-1);
      expect(daysUntil('2026-04-10', now)).toBe(31);
    }
  });
});
