import { prisma, type Tx } from '../db.js';

export async function notify(
  userId: string,
  kind: 'TRADE' | 'WALLET' | 'KYC' | 'SECURITY' | 'SYSTEM',
  title: string,
  body: string,
  tx?: Tx,
) {
  const data = { userId, kind, title, body };
  if (tx) return tx.notification.create({ data });
  return prisma.notification.create({ data });
}
