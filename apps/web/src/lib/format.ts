export const money = (minor: number, currency = 'USD') =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: 2 }).format(minor / 100);

export const moneyPlain = (minor: number) => (minor / 100).toFixed(2);

export const signedMoney = (minor: number) => `${minor >= 0 ? '+' : '-'}${moneyPlain(Math.abs(minor))}`;

export const price = (value: number | null | undefined, precision = 2) =>
  value === null || value === undefined ? '—' : value.toFixed(precision);

export const pct = (value: number | null | undefined) =>
  value === null || value === undefined ? '—' : `${value > 0 ? '+' : ''}${value.toFixed(2)}%`;

export function timeLeft(expiryIso: string, now = Date.now()) {
  const ms = new Date(expiryIso).getTime() - now;
  if (ms <= 0) return '00:00';
  const total = Math.floor(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const durationLabel = (seconds: number) => {
  if (seconds < 60) return `${seconds}s`;
  if (seconds % 60 === 0 && seconds < 3600) return `${seconds / 60}m`;
  if (seconds % 3600 === 0) return `${seconds / 3600}h`;
  return `${Math.round(seconds / 60)}m`;
};

export const dateTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—';

export const dateOnly = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

export const payoutPct = (bps: number) => `${(bps / 100).toFixed(0)}%`;

export const classNames = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ');
