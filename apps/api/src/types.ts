export const ROLES = ['USER', 'SUPPORT', 'COMPLIANCE', 'ADMIN'] as const;
export type Role = (typeof ROLES)[number];

export const MODES = ['DEMO', 'REAL'] as const;
export type Mode = (typeof MODES)[number];

export const DIRECTIONS = ['UP', 'DOWN'] as const;
export type Direction = (typeof DIRECTIONS)[number];

export const TRADE_STATUSES = ['OPEN', 'WON', 'LOST', 'VOID'] as const;
export type TradeStatus = (typeof TRADE_STATUSES)[number];

export const LEDGER_TYPES = [
  'DEPOSIT',
  'WITHDRAWAL',
  'TRADE_STAKE',
  'TRADE_PAYOUT',
  'TRADE_REFUND',
  'WITHDRAWAL_RESERVE',
  'WITHDRAWAL_RELEASE',
  'ADJUSTMENT',
  'DEMO_TOPUP',
] as const;
export type LedgerType = (typeof LEDGER_TYPES)[number];

export const ASSET_CLASSES = ['FOREX', 'CRYPTO', 'COMMODITY', 'INDEX', 'STOCK'] as const;
export type AssetClass = (typeof ASSET_CLASSES)[number];

export interface AuthUser {
  id: string;
  email: string;
  role: Role;
  status: string;
  emailVerifiedAt: Date | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
      sessionId?: string;
      requestId?: string;
    }
  }
}
