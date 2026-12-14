import { describe, expect, it } from 'vitest';
import { formatMinor, parseAmountToMinor, payoutFor } from '../src/lib/money.js';

describe('money helpers', () => {
  it('parses decimal strings into integer minor units', () => {
    expect(parseAmountToMinor('10')).toBe(1000);
    expect(parseAmountToMinor('10.5')).toBe(1050);
    expect(parseAmountToMinor('10.50')).toBe(1050);
    expect(parseAmountToMinor('0.01')).toBe(1);
    expect(parseAmountToMinor(12.34)).toBe(1234);
  });

  it('rejects malformed or over-precise amounts', () => {
    expect(() => parseAmountToMinor('10.555')).toThrow();
    expect(() => parseAmountToMinor('-5')).toThrow();
    expect(() => parseAmountToMinor('abc')).toThrow();
    expect(() => parseAmountToMinor('1e3')).toThrow();
  });

  it('formats minor units for display', () => {
    expect(formatMinor(1050)).toBe('10.50');
    expect(formatMinor(1)).toBe('0.01');
  });

  it('computes payouts with integer maths and floors sub-cent profit', () => {
    expect(payoutFor(10000, 8000)).toEqual({ profitMinor: 8000, totalMinor: 18000 });
    expect(payoutFor(1000, 8250)).toEqual({ profitMinor: 825, totalMinor: 1825 });
    // 333 * 0.8455 = 281.55 -> floored, never rounds in the house's favour silently
    expect(payoutFor(333, 8455).profitMinor).toBe(281);
  });
});
