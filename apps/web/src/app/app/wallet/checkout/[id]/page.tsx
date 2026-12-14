'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Alert, Badge, Button, Card, Spinner, useToast } from '@/components/ui';
import { get, post } from '@/lib/api';
import { dateTime, money } from '@/lib/format';
import { useAuth } from '@/lib/auth';

interface Deposit {
  id: string;
  amountMinor: number;
  currency: string;
  method: string;
  status: string;
  providerRef: string | null;
  createdAt: string;
}

export default function CheckoutPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { refresh } = useAuth();
  const { push } = useToast();
  const [deposit, setDeposit] = useState<Deposit | null>(null);
  const [busy, setBusy] = useState<'pay' | 'fail' | null>(null);
  const [result, setResult] = useState<string | null>(null);

  useEffect(() => {
    get<{ deposit: Deposit }>(`/wallet/deposits/${id}`)
      .then((d) => setDeposit(d.deposit))
      .catch(() => setDeposit(null));
  }, [id]);

  async function simulate(outcome: 'succeeded' | 'failed') {
    setBusy(outcome === 'succeeded' ? 'pay' : 'fail');
    try {
      const res = await post<{ status: string }>('/webhooks/sandbox/simulate', { depositId: id, outcome });
      setResult(res.status);
      if (outcome === 'succeeded') {
        push('Deposit confirmed by the signed webhook', 'success');
        await refresh();
        setTimeout(() => router.push('/app/wallet'), 1200);
      } else {
        push('Payment declined', 'error');
      }
    } catch (e) {
      push(e instanceof Error ? e.message : 'Sandbox payment failed', 'error');
    } finally {
      setBusy(null);
    }
  }

  if (!deposit) {
    return (
      <div className="grid place-items-center py-20">
        <Spinner className="h-5 w-5 text-ink-soft" />
      </div>
    );
  }

  return (
    <div className="fade-up mx-auto max-w-lg space-y-4">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Sandbox checkout</h1>
        <p className="mt-0.5 text-[12.5px] text-ink-soft">Simulated payment page — the same webhook contract a live provider uses.</p>
      </div>

      <Card className="overflow-hidden">
        <div className="border-b border-rule-soft bg-card/60 px-5 py-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] uppercase tracking-[0.14em] text-ink-faint">Vela sandbox pay</span>
            <Badge tone={deposit.status === 'CONFIRMED' ? 'up' : deposit.status === 'FAILED' ? 'down' : 'gold'}>{deposit.status}</Badge>
          </div>
        </div>
        <div className="space-y-3 p-5">
          <div className="flex items-baseline justify-between">
            <span className="text-[13px] text-ink-soft">Amount</span>
            <span className="tabular text-[24px] font-semibold">{money(deposit.amountMinor, deposit.currency)}</span>
          </div>
          <dl className="space-y-1.5 border-t border-rule-soft pt-3 text-[12px]">
            <div className="flex justify-between"><dt className="text-ink-faint">Method</dt><dd>{deposit.method.replace(/_/g, ' ').toLowerCase()}</dd></div>
            <div className="flex justify-between"><dt className="text-ink-faint">Reference</dt><dd className="font-mono text-[11px]">{deposit.providerRef}</dd></div>
            <div className="flex justify-between"><dt className="text-ink-faint">Created</dt><dd>{dateTime(deposit.createdAt)}</dd></div>
            <div className="flex justify-between"><dt className="text-ink-faint">Credited to</dt><dd>Real-money account</dd></div>
          </dl>

          {result ? (
            <Alert tone={result === 'CONFIRMED' ? 'success' : 'error'}>
              {result === 'CONFIRMED' ? 'Payment confirmed. Returning to your wallet…' : 'Payment failed. No balance change was made.'}
            </Alert>
          ) : (
            <div className="space-y-2 pt-1">
              <Button className="w-full" size="lg" onClick={() => simulate('succeeded')} loading={busy === 'pay'} disabled={deposit.status !== 'PENDING'}>
                Pay {money(deposit.amountMinor)}
              </Button>
              <Button variant="ghost" className="w-full" onClick={() => simulate('failed')} loading={busy === 'fail'} disabled={deposit.status !== 'PENDING'}>
                Simulate a declined payment
              </Button>
            </div>
          )}

          <p className="pt-1 text-[10.5px] leading-relaxed text-ink-faint">
            This button builds a JSON event, signs it with HMAC-SHA256 and posts it to the verified webhook route. The
            ledger is credited only if the signature, replay window, amount and event id all pass.
          </p>
        </div>
      </Card>
    </div>
  );
}
