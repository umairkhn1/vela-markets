export class ApiClientError extends Error {
  code: string;
  status: number;
  details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

type Options = Omit<RequestInit, 'body'> & { body?: unknown };

let refreshing: Promise<boolean> | null = null;

async function attemptRefresh(): Promise<boolean> {
  if (!refreshing) {
    refreshing = fetch('/api/auth/refresh', { method: 'POST', credentials: 'same-origin' })
      .then((r) => r.ok)
      .catch(() => false)
      .finally(() => {
        setTimeout(() => (refreshing = null), 500);
      });
  }
  return refreshing;
}

export async function api<T>(path: string, options: Options = {}, retry = true): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...options,
    credentials: 'same-origin',
    headers: {
      // always JSON on mutations: the API rejects cookie-authenticated writes without it (CSRF guard)
      ...(options.method && options.method !== 'GET' ? { 'content-type': 'application/json' } : {}),
      ...(options.headers ?? {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  if (res.status === 401 && retry && !path.startsWith('/auth/')) {
    const ok = await attemptRefresh();
    if (ok) return api<T>(path, options, false);
  }

  const text = await res.text();
  const json = text ? JSON.parse(text) : {};
  if (!res.ok) {
    const err = json?.error ?? {};
    throw new ApiClientError(res.status, err.code ?? 'REQUEST_FAILED', err.message ?? 'Request failed', err.details);
  }
  return json as T;
}

export const get = <T>(path: string) => api<T>(path);
export const post = <T>(path: string, body?: unknown) => api<T>(path, { method: 'POST', body });
export const patch = <T>(path: string, body?: unknown) => api<T>(path, { method: 'PATCH', body });
export const put = <T>(path: string, body?: unknown) => api<T>(path, { method: 'PUT', body });
export const del = <T>(path: string) => api<T>(path, { method: 'DELETE' });

export interface Account {
  id: string;
  mode: 'DEMO' | 'REAL';
  currency: string;
  balanceMinor: number;
  locked: boolean;
}
export interface Me {
  user: {
    id: string;
    email: string;
    role: 'USER' | 'SUPPORT' | 'COMPLIANCE' | 'ADMIN';
    status: string;
    emailVerified: boolean;
    twoFactorEnabled: boolean;
    createdAt: string;
    profile: { firstName?: string | null; lastName?: string | null; country?: string | null } | null;
  };
  accounts: Account[];
  gates: { realTrading: boolean; realDeposits: boolean; realWithdrawals: boolean };
  jurisdiction: { country: string | null; eligible: boolean };
}
export interface Instrument {
  id: string;
  symbol: string;
  name: string;
  assetClass: string;
  pricePrecision: number;
  payoutBps: number;
  minStakeMinor: number;
  maxStakeMinor: number;
  durationsSeconds: number[];
  demoEnabled: boolean;
  realTradingEnabled: boolean;
  dataSource: string;
  price: number | null;
  changePct: number | null;
  tickTs: string | null;
  tickSource: string | null;
  isVerified: boolean;
  isStale: boolean;
  tradeable: boolean;
}
export interface Trade {
  id: string;
  mode: string;
  direction: 'UP' | 'DOWN';
  symbol: string;
  stakeMinor: number;
  payoutBps: number;
  potentialProfitMinor: number;
  potentialReturnMinor: number;
  entryPrice: number;
  entryTs: string;
  expiryTs: string;
  durationSeconds: number;
  status: 'OPEN' | 'WON' | 'LOST' | 'VOID';
  exitPrice: number | null;
  exitTs: string | null;
  payoutMinor: number | null;
  pnlMinor: number | null;
  pricePrecision: number;
  settlementSource: string | null;
  dataVerified: boolean;
}
export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}
