import { prisma } from '../db.js';
import { env } from '../env.js';

const DEFAULTS: Record<string, unknown> = {
  demoStartingBalanceMinor: env.DEMO_STARTING_BALANCE_MINOR,
  demoResetPerDay: 3,
  defaultPayoutBps: 8000,
  minWithdrawalMinor: 2000,
  maxOpenTradesPerUser: 10,
  maintenanceMode: false,
};

export async function getSetting<T = unknown>(key: string): Promise<T> {
  const row = await prisma.systemSetting.findUnique({ where: { key } });
  if (!row) return DEFAULTS[key] as T;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return DEFAULTS[key] as T;
  }
}

export async function setSetting(key: string, value: unknown, updatedBy: string) {
  return prisma.systemSetting.upsert({
    where: { key },
    create: { key, value: JSON.stringify(value), updatedBy },
    update: { value: JSON.stringify(value), updatedBy },
  });
}

export async function allSettings() {
  const rows = await prisma.systemSetting.findMany();
  const out: Record<string, unknown> = { ...DEFAULTS };
  for (const r of rows) {
    try {
      out[r.key] = JSON.parse(r.value);
    } catch {
      out[r.key] = r.value;
    }
  }
  return out;
}
