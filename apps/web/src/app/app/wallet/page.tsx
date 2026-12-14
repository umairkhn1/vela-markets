'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Badge, Button, Empty, Field, Input, Select, StatusBadge, useToast } from '@/components/ui';
import { ApiClientError, get, post } from '@/lib/api';
import { classNames, dateTime, money, signedMoney } from '@/lib/format';
import { useAuth } from '@/lib/auth';
import { useMode } from '@/lib/mode';

interface WalletData {
  accounts: { id: string; mode: string; currency: string; balanceMinor: number; locked: boolean }[];
  deposits: { id: string; amountMinor: number; method: string; status: string; createdAt: string; providerRef: string | null }[];
  withdrawals: { id: string; amountMinor: number; method: string; status: string; destination: string; createdAt: string; note: string | null }[];
  eligibility: { eligible: boolean; reasons: string[]; kycStatus: string };
  gates: { trading: boolean; deposits: boolean; withdrawals: boolean };
}

interface LedgerEntry {
  id: string;
  entryType: string;
  direction: 'CREDIT' | 'DEBIT';
  amountMinor: number;
  balanceAfterMinor: number;
  memo: string | null;
  createdAt: string;
}

type Tab = 'deposit' | 'withdraw' | 'ledger';

export default function WalletPage() {
  const { me, refresh } = useAuth();
  const { mode } = useMode();
  const { push } = useToast();
  const router = useRouter();
  const [data, setData] = useState<WalletData | null>(null);
  const [tab, setTab] = useState<Tab>('deposit');
  const [amount, setAmount] = useState('100');
  const [method, setMethod] = useState('SANDBOX_CARD');
  const [destination, setDestination] = useState('');
  const [busy, setBusy] = useState(false);
  const [entries, setEntries] = useState<LedgerEntry[]>([]);

  const load = useCallback(() => {
    get<WalletData>('/wallet').then(setData).catch(() => {});
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (tab !== 'ledger') return;
    get<{ entries: LedgerEntry[] }>(`/wallet/transactions?mode=${mode}&take=60`)
      .then((d) => setEntries(d.entries))
      .catch(() => setEntries([]));
  }, [tab, mode]);

  const real = data?.accounts.find((a) => a.mode === 'REAL');
  const demo = data?.accounts.find((a) => a.mode === 'DEMO');
  const amountMinor = Math.round(Number(amount || 0) * 100);
  const depositsBlocked = data ? !data.gates.deposits : false;
  const withdrawalsBlocked = data ? !data.gates.withdrawals : false;

  async function startDeposit() {
    setBusy(true);
    try {
      const intent = await post<{ depositId: string }>('/wallet/deposits', {
        amountMinor,
        method,
        idempotencyKey: `dep-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      });
      router.push(`/app/wallet/checkout/${intent.depositId}`);
    } catch (e) {
      push(e instanceof ApiClientError ? e.message : 'Could not start the deposit', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function requestWithdrawal() {
    setBusy(true);
    try {
      await post('/wallet/withdrawals', { amountMinor, method: 'SANDBOX_BANK', destination });
      push('Withdrawal requested. Funds are held until review.', 'success');
      setDestination('');
      load();
      refresh();
    } catch (e) {
      push(e instanceof ApiClientError ? e.message : 'Could not request the withdrawal', 'error');
    } finally {
      setBusy(false);
    }
  }

  const cells = [
    { label: 'Demo balance', value: demo ? money(demo.balanceMinor) : '—', sub: 'virtual · never withdrawable' },
    {
      label: 'Real balance',
      value: real ? money(real.balanceMinor) : '—',
      sub: real?.locked ? 'locked pending verification' : 'available for withdrawal',
    },
    {
      label: 'Pending deposits',
      value: String(data?.deposits.filter((d) => d.status === 'PENDING').length ?? 0),
      sub: 'awaiting provider confirmation',
    },
    { label: 'Withdrawals', value: String(data?.withdrawals.length ?? 0), sub: 'all-time requests' },
  ];

  const TABS: Array<{ id: Tab; label: string }> = [
    { id: 'deposit', label: 'Deposit' },
    { id: 'withdraw', label: 'Withdraw' },
    { id: 'ledger', label: 'Ledger' },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="label mb-1.5">Wallet · {mode.toLowerCase()} account</p>
          <h1 className="font-display text-[27px] leading-none tracking-[-0.02em]">Cash and settlements</h1>
        </div>
        <Badge tone={data?.gates.deposits ? 'up' : 'warn'}>
          {data?.gates.deposits ? 'deposits open' : 'deposits closed'}
        </Badge>
      </div>

      <div className="grid grid-cols-2 divide-rule border border-rule bg-card sm:grid-cols-4 sm:divide-x">
        {cells.map((c, i) => (
          <div key={c.label} className={classNames('px-4 py-3.5', i < 2 && 'border-b border-rule sm:border-b-0')}>
            <div className="label mb-2">{c.label}</div>
            <div className="num text-[20px] font-medium leading-none tracking-tight">{c.value}</div>
            <div className="mt-1.5 text-[10.5px] leading-snug text-ink-faint">{c.sub}</div>
          </div>
        ))}
      </div>

      {data && (depositsBlocked || withdrawalsBlocked) && (
        <Alert tone="warn" title="Real-money funding is switched off on this deployment">
          The sandbox rail below is fully wired and signature-verified. It stays closed until a payment provider is
          authorised and the gates are opened.
        </Alert>
      )}

      <div className="grid gap-4 xl:grid-cols-[1fr_1fr]">
        {/* form */}
        <section className="border border-rule bg-card">
          <div className="flex border-b border-rule">
            {TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={classNames(
                  'flex-1 border-b-2 px-3 py-2.5 text-[11px] font-medium uppercase tracking-[0.12em] transition-colors',
                  tab === t.id
                    ? 'border-b-ink text-ink'
                    : 'border-b-transparent text-ink-faint hover:text-ink',
                )}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="p-4">
            {tab === 'deposit' && (
              <div className="space-y-3">
                <Field label="Amount (USD)" hint="Sandbox deposits are credited only after a signed webhook confirms.">
                  <Input
                    value={amount}
                    onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))}
                    inputMode="decimal"
                    className="num"
                  />
                </Field>
                <div className="grid grid-cols-4 gap-1">
                  {[50, 100, 250, 500].map((v) => (
                    <button
                      key={v}
                      onClick={() => setAmount(String(v))}
                      className={classNames(
                        'border py-1 text-[10.5px] transition-colors',
                        amount === String(v) ? 'border-ink bg-sand text-ink' : 'border-rule text-ink-faint hover:text-ink',
                      )}
                    >
                      ${v}
                    </button>
                  ))}
                </div>
                <Field label="Method">
                  <Select value={method} onChange={(e) => setMethod(e.target.value)}>
                    <option value="SANDBOX_CARD">Sandbox card</option>
                    <option value="SANDBOX_BANK">Sandbox bank transfer</option>
                  </Select>
                </Field>
                <Button className="w-full" loading={busy} onClick={startDeposit} disabled={amountMinor <= 0 || depositsBlocked}>
                  Continue to checkout
                </Button>
                <p className="text-[10.5px] leading-relaxed text-ink-faint">
                  Deposits credit the real account only. Demo funds can never be converted or withdrawn.
                </p>
              </div>
            )}

            {tab === 'withdraw' && (
              <div className="space-y-3">
                <Field
                  label="Amount (USD)"
                  hint={`Available ${real ? money(real.balanceMinor) : '—'} · requests are held for manual review`}
                >
                  <Input
                    value={amount}
                    onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))}
                    inputMode="decimal"
                    className="num"
                  />
                </Field>
                <Field label="Destination (masked on save)">
                  <Input
                    value={destination}
                    onChange={(e) => setDestination(e.target.value)}
                    placeholder="IBAN or account reference"
                  />
                </Field>
                <Button
                  className="w-full"
                  variant="secondary"
                  loading={busy}
                  onClick={requestWithdrawal}
                  disabled={amountMinor <= 0 || !destination || withdrawalsBlocked}
                >
                  Request withdrawal
                </Button>
                {withdrawalsBlocked && <Alert tone="warn">Withdrawals are disabled on this deployment.</Alert>}
                <p className="text-[10.5px] leading-relaxed text-ink-faint">
                  Funds are reserved from the balance immediately, so the same money cannot be staked while a request
                  is open. A rejection releases the hold automatically.
                </p>
              </div>
            )}

            {tab === 'ledger' && (
              <div>
                {entries.length === 0 ? (
                  <Empty title="No entries for this account">
                    Every stake, payout, deposit and adjustment posts here with the balance after the entry.
                  </Empty>
                ) : (
                  <div className="overflow-x-auto">
<table className="ledger">
                    <thead>
                      <tr>
                        <th>Type</th>
                        <th className="num text-right">Amount</th>
                        <th className="num text-right">Balance</th>
                        <th className="text-right">When</th>
                      </tr>
                    </thead>
                    <tbody>
                      {entries.map((e) => (
                        <tr key={e.id}>
                          <td className="text-[11px] uppercase tracking-[0.08em] text-ink-soft">
                            {e.entryType.toLowerCase().replace(/_/g, ' ')}
                          </td>
                          <td className={classNames('num text-right', e.direction === 'CREDIT' ? 'text-up' : 'text-down')}>
                            {e.direction === 'CREDIT' ? '+' : '-'}
                            {money(e.amountMinor)}
                          </td>
                          <td className="num text-right text-ink-soft">{money(e.balanceAfterMinor)}</td>
                          <td className="num text-right text-[10.5px] text-ink-faint">{dateTime(e.createdAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
</div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* history */}
        <div className="space-y-4">
          <section className="border border-rule bg-card">
            <div className="flex items-center justify-between border-b border-rule px-4 py-2.5">
              <h2 className="label label-ink">Deposits</h2>
              <span className="num text-[10.5px] text-ink-faint">{data?.deposits.length ?? 0}</span>
            </div>
            {!data || data.deposits.length === 0 ? (
              <Empty title="No deposits yet" />
            ) : (
              <div className="overflow-x-auto">
<table className="ledger">
                <thead>
                  <tr>
                    <th className="num text-right">Amount</th>
                    <th>Method</th>
                    <th>Status</th>
                    <th className="text-right">Created</th>
                  </tr>
                </thead>
                <tbody>
                  {data.deposits.slice(0, 8).map((d) => (
                    <tr key={d.id}>
                      <td className="num text-right font-medium">{money(d.amountMinor)}</td>
                      <td className="text-[11px] text-ink-soft">{d.method.replace('SANDBOX_', '').toLowerCase()}</td>
                      <td>
                        <StatusBadge status={d.status} />
                      </td>
                      <td className="num text-right text-[10.5px] text-ink-faint">{dateTime(d.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
</div>
            )}
          </section>

          <section className="border border-rule bg-card">
            <div className="flex items-center justify-between border-b border-rule px-4 py-2.5">
              <h2 className="label label-ink">Withdrawals</h2>
              <span className="num text-[10.5px] text-ink-faint">{data?.withdrawals.length ?? 0}</span>
            </div>
            {!data || data.withdrawals.length === 0 ? (
              <Empty title="No withdrawal requests" />
            ) : (
              <div className="overflow-x-auto">
<table className="ledger">
                <thead>
                  <tr>
                    <th className="num text-right">Amount</th>
                    <th>Destination</th>
                    <th>Status</th>
                    <th className="text-right">Created</th>
                  </tr>
                </thead>
                <tbody>
                  {data.withdrawals.slice(0, 8).map((w) => (
                    <tr key={w.id}>
                      <td className="num text-right font-medium">{money(w.amountMinor)}</td>
                      <td className="num text-[10.5px] text-ink-soft">{w.destination}</td>
                      <td>
                        <StatusBadge status={w.status} />
                      </td>
                      <td className="num text-right text-[10.5px] text-ink-faint">{dateTime(w.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
</div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
