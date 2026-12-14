import { prisma } from '../db.js';
import { log } from './logger.js';
import { isProd } from '../env.js';

/**
 * Development mail transport: writes to the OutboxMessage table so verification and
 * reset links can be inspected without an email provider. Swap sendMail() for an ESP
 * (Postmark/SES/Resend) in production — the call sites do not change.
 */
export async function sendMail(to: string, kind: string, subject: string, body: string) {
  const row = await prisma.outboxMessage.create({ data: { to, kind, subject, body } });
  if (!isProd) {
    log.info('mail.queued', { to, kind, outboxId: row.id });
    const link = body.match(/https?:\/\/\S+/)?.[0];
    if (link) console.log(`\n  [mail:${kind}] ${to}\n  ${link}\n`);
  }
  return row;
}

export function verifyEmailBody(name: string, link: string) {
  return `Hi ${name},\n\nConfirm your Vela Markets email address:\n${link}\n\nThis link expires in 24 hours. If you did not create an account, ignore this message.`;
}

export function resetPasswordBody(name: string, link: string) {
  return `Hi ${name},\n\nReset your Vela Markets password:\n${link}\n\nThis link expires in 1 hour and can be used once.`;
}
