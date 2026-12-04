import { describe, expect, it } from 'vitest';
import {
  addDaysInput,
  formatDate,
  formatDateTime,
  formatMoney,
  humanise,
  statusTone,
  toDateInput,
} from '../lib/format';

describe('format helpers', () => {
  it('formats money safely, including empty and malformed values', () => {
    expect(formatMoney('1234.50')).toBe('$1,234.50');
    expect(formatMoney(0)).toBe('$0.00');
    expect(formatMoney(null)).toBe('—');
    expect(formatMoney('')).toBe('—');
    expect(formatMoney('not-money')).toBe('not-money');
    expect(formatMoney('99.9', 'EUR')).toContain('€');
  });

  it('formats dates without timezone drift', () => {
    expect(formatDate('2026-12-04')).toBe('04 Dec 2026');
    expect(formatDate('')).toBe('—');
    expect(formatDate('not-a-date')).toBe('not-a-date');
    expect(formatDateTime('2026-12-04T09:30:00.000Z')).toContain('2026');
  });

  it('humanises statuses and maps them to badge tones', () => {
    expect(humanise('under_review')).toBe('Under Review');
    expect(humanise(null)).toBe('—');
    expect(statusTone('approved')).toBe('badge-green');
    expect(statusTone('rejected')).toBe('badge-red');
    expect(statusTone('appealing')).toBe('badge-purple');
    expect(statusTone('something-new')).toBe('badge-grey');
    expect(statusTone(undefined)).toBe('badge-grey');
  });

  it('produces ISO date input values', () => {
    expect(toDateInput(new Date('2026-12-04T23:00:00.000Z'))).toBe('2026-12-04');
    expect(addDaysInput(0)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
