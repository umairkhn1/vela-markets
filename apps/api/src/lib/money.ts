/**
 * Money is always handled as integer minor units (cents). No floats, ever.
 * Parsing accepts "10", "10.5", "10.50" and rejects more than 2 decimals.
 */
export function parseAmountToMinor(input: string | number): number {
  const raw = typeof input === 'number' ? input.toFixed(2) : String(input).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) throw new Error('INVALID_AMOUNT');
  const [whole, frac = ''] = raw.split('.');
  const minor = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  if (!Number.isSafeInteger(minor)) throw new Error('INVALID_AMOUNT');
  return minor;
}

export function formatMinor(minor: number): string {
  return (minor / 100).toFixed(2);
}

/** Profit for a winning fixed-time trade, in minor units, floored to the cent. */
export function payoutFor(stakeMinor: number, payoutBps: number): { profitMinor: number; totalMinor: number } {
  const profitMinor = Math.floor((stakeMinor * payoutBps) / 10000);
  return { profitMinor, totalMinor: stakeMinor + profitMinor };
}
