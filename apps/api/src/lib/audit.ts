import { prisma, type Tx } from '../db.js';
import { log } from './logger.js';

export interface AuditInput {
  actorId?: string | null;
  actorRole?: string | null;
  action: string;
  targetType?: string;
  targetId?: string;
  meta?: Record<string, unknown>;
  ip?: string;
}

/** Append-only audit trail. Never throws into the request path. */
export async function audit(input: AuditInput, tx?: Tx) {
  const data = {
    actorId: input.actorId ?? null,
    actorRole: input.actorRole ?? null,
    action: input.action,
    targetType: input.targetType ?? null,
    targetId: input.targetId ?? null,
    meta: input.meta ? JSON.stringify(input.meta) : null,
    ip: input.ip ?? null,
  };
  try {
    if (tx) await tx.auditLog.create({ data });
    else await prisma.auditLog.create({ data });
  } catch (e) {
    log.error('audit.write_failed', { action: input.action, err: String(e) });
  }
}
