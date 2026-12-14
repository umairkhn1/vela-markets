'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Alert, Badge, Button, Card, Empty, Field, Input, Modal, SectionTitle, Select, useToast, StatusBadge } from '@/components/ui';
import { Brand } from '@/components/Brand';
import { AuthProvider, useAuth } from '@/lib/auth';
import { ApiClientError, get, patch, post, put } from '@/lib/api';
import { classNames, dateTime, money, price, signedMoney } from '@/lib/format';

const TABS = ['overview', 'users', 'kyc', 'money', 'instruments', 'trades', 'audit', 'reports'] as const;
type Tab = (typeof TABS)[number];

function AdminInner() {
  const { me, loading, logout } = useAuth();
  const { push } = useToast();
  const [tab, setTab] = useState<Tab>('overview');

  if (loading) return <div className="grid min-h-screen place-items-center text-[13px] text-ink-soft">Loading admin…</div>;
  if (!me) return null;
  const role = me.user.role;
  if (role !== 'ADMIN' && role !== 'COMPLIANCE' && role !== 'SUPPORT') {
    return (
      <div className="grid min-h-screen place-items-center px-6">
        <Card className="max-w-sm p-6 text-center">
          <p className="text-[15px] font-semibold">Not authorised</p>
          <p className="mt-1 text-[12.5px] text-ink-soft">This account does not have an admin role.</p>
          <Link href="/app" className="mt-4 block"><Button variant="outline" className="w-full">Back to terminal</Button></Link>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-rule-soft bg-paper/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-5">
          <div className="flex items-center gap-4">
            <Brand size="sm" href="/app" />
            <Badge tone="gold">admin console</Badge>
          </div>
          <div className="flex items-center gap-3 text-[12px] text-ink-soft">
            <span className="hidden sm:inline">{me.user.email}</span>
            <Badge tone="brand">{role}</Badge>
            <Link href="/app" className="text-accent hover:underline">Terminal</Link>
            <button onClick={logout} className="text-ink-faint hover:text-down">Sign out</button>
          </div>
        </div>
        <div className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 pb-2">
          {TABS.map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={classNames(
                'shrink-0 rounded-lg px-3 py-1.5 text-[12.5px] font-medium capitalize transition-colors',
                tab === t ? 'bg-sand-deep text-ink' : 'text-ink-faint hover:text-ink-soft',
              )}
            >
              {t}
            </button>
          ))}
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-5 py-6">
        {tab === 'overview' && <Overview />}
        {tab === 'users' && <Users role={role} />}
        {tab === 'kyc' && <KycQueue />}
        {tab === 'money' && <Money />}
        {tab === 'instruments' && <Instruments role={role} />}
        {tab === 'trades' && <Trades />}
        {tab === 'audit' && <Audit />}
        {tab === 'reports' && <Reports />}
      </main>
      <div className="pb-10" />
    </div>
  );
}

interface OverviewData {
  users: { total: number; emailVerified: number };
  queues: { kycPending: number; depositsPending: number; withdrawalsPending: number };
  money: { totalDepositsMinor: number; totalWithdrawalsMinor: number; realBalancesMinor: number; demoBalancesMinor: number; platformLiabilityMinor: number };
  trading: { trades24h: number; openTrades: number; volume24hMinor: number };
  system: { lastTickAt: string | null; lastTickSource: string | null; marketDataStale: boolean; gates: Record<string, boolean> };
  settings: Record<string, unknown>;
}

function Overview() {
  const [data, setData] = useState<OverviewData | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const { push } = useToast();

  const load = useCallback(() => {
    get<OverviewData>('/admin/overview').then(setData).catch(() => {});
  }, []);
  useEffect(() => {
    load();
    const t = window.setInterval(load, 10000);
    return () => window.clearInterval(t);
  }, [load]);

  async function maintenance(kind: 'settle' | 'refresh-prices') {
    setBusy(kind);
    try {
      const res = await post<Record<string, unknown>>(`/admin/maintenance/${kind}`);
      push(`${kind}: ${JSON.stringify(res)}`, 'success');
      load();
    } catch (e) {
      push(e instanceof ApiClientError ? e.message : 'Action failed', 'error');
    } finally {
      setBusy(null);
    }
  }

  if (!data) return <div className="skeleton h-40 rounded-2xl" />;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 divide-rule border border-rule bg-card sm:grid-cols-4 sm:divide-x">
        <Metric label="Users" value={data.users.total} sub={`${data.users.emailVerified} verified`} />
        <Metric label="Real balances" value={money(data.money.realBalancesMinor)} sub="platform liability" tone="gold" />
        <Metric label="Deposits (all time)" value={money(data.money.totalDepositsMinor)} sub="confirmed only" />
        <Metric label="Trades 24h" value={data.trading.trades24h} sub={`${money(data.trading.volume24hMinor)} staked`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="p-5">
          <h3 className="text-[13px] font-semibold">Review queues</h3>
          <div className="mt-3 space-y-2 text-[12.5px]">
            <QueueRow label="KYC pending" value={data.queues.kycPending} />
            <QueueRow label="Deposits pending" value={data.queues.depositsPending} />
            <QueueRow label="Withdrawals pending" value={data.queues.withdrawalsPending} />
          </div>
        </Card>

        <Card className="p-5">
          <h3 className="text-[13px] font-semibold">System</h3>
          <div className="mt-3 space-y-2 text-[12.5px]">
            <div className="flex items-center justify-between">
              <span className="text-ink-faint">Market data</span>
              <Badge tone={data.system.marketDataStale ? 'down' : 'up'}>{data.system.marketDataStale ? 'stale' : 'live'}</Badge>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-ink-faint">Last tick</span>
              <span className="text-[11.5px]">{dateTime(data.system.lastTickAt)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-ink-faint">Source</span>
              <span className="text-[11.5px]">{data.system.lastTickSource ?? '—'}</span>
            </div>
          </div>
          <div className="mt-3 flex gap-2">
            <Button size="sm" variant="subtle" onClick={() => maintenance('refresh-prices')} loading={busy === 'refresh-prices'}>Refresh prices</Button>
            <Button size="sm" variant="subtle" onClick={() => maintenance('settle')} loading={busy === 'settle'}>Settle due</Button>
          </div>
        </Card>

        <Card className="p-5">
          <h3 className="text-[13px] font-semibold">Feature gates</h3>
          <div className="mt-3 space-y-2 text-[12.5px]">
            {Object.entries(data.system.gates).map(([k, v]) => (
              <div key={k} className="flex items-center justify-between">
                <span className="capitalize text-ink-faint">{k.replace(/([A-Z])/g, ' $1')}</span>
                <Badge tone={v ? 'up' : 'gold'}>{v ? 'enabled' : 'disabled'}</Badge>
              </div>
            ))}
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-ink-faint">
            Gates are environment variables and cannot be flipped from this console.
          </p>
        </Card>
      </div>

      <Card className="p-5">
        <h3 className="text-[13px] font-semibold">Configuration</h3>
        <div className="mt-3 grid gap-2 text-[12.5px] sm:grid-cols-3">
          {Object.entries(data.settings).map(([k, v]) => (
            <div key={k} className="rounded-lg border border-rule bg-card px-3 py-2">
              <p className="text-[10.5px] uppercase tracking-[0.1em] text-ink-faint">{k}</p>
              <p className="tabular mt-0.5 font-medium">{String(v)}</p>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

function Metric({ label, value, sub, tone }: { label: string; value: React.ReactNode; sub?: string; tone?: 'gold' }) {
  return (
    <Card className="p-4">
      <p className="text-[10.5px] uppercase tracking-[0.12em] text-ink-faint">{label}</p>
      <p className={classNames('tabular mt-1 text-[20px] font-semibold', tone === 'gold' ? 'text-gold' : 'text-ink')}>{value}</p>
      {sub && <p className="mt-0.5 text-[11px] text-ink-faint">{sub}</p>}
    </Card>
  );
}

function QueueRow({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-ink-faint">{label}</span>
      <span className={classNames('tabular font-semibold', value > 0 ? 'text-gold' : 'text-ink-soft')}>{value}</span>
    </div>
  );
}

interface AdminUser {
  id: string;
  email: string;
  role: string;
  status: string;
  emailVerified: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  name: string | null;
  country: string | null;
  accounts: { mode: string; balanceMinor: number; locked: boolean }[];
  kycStatus: string;
  tradeCount: number;
}

function Users({ role }: { role: string }) {
  const [rows, setRows] = useState<AdminUser[]>([]);
  const [q, setQ] = useState('');
  const { push } = useToast();

  const load = useCallback(() => {
    get<{ users: AdminUser[] }>(`/admin/users?q=${encodeURIComponent(q)}`).then((d) => setRows(d.users)).catch(() => {});
  }, [q]);
  useEffect(load, [load]);

  async function setStatus(id: string, status: string) {
    try {
      await post(`/admin/users/${id}/status`, { status });
      push(`User ${status.toLowerCase()}`, 'success');
      load();
    } catch (e) {
      push(e instanceof ApiClientError ? e.message : 'Failed', 'error');
    }
  }

  async function setRole(id: string, newRole: string) {
    try {
      await post(`/admin/users/${id}/role`, { role: newRole });
      push(`Role changed to ${newRole}`, 'success');
      load();
    } catch (e) {
      push(e instanceof ApiClientError ? e.message : 'Failed', 'error');
    }
  }

  return (
    <Card>
      <SectionTitle action={
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search email or name" className="h-8 w-[220px] text-[12px]" />
      }>
        Users ({rows.length})
      </SectionTitle>
      <div className="overflow-x-auto">
        <table className="w-full text-[12px]">
          <thead>
            <tr className="border-y border-rule-soft text-left text-[10px] uppercase tracking-[0.1em] text-ink-faint">
              <th className="px-5 py-2 font-medium">User</th>
              <th className="px-3 py-2 font-medium">Country</th>
              <th className="px-3 py-2 font-medium">KYC</th>
              <th className="px-3 py-2 text-right font-medium">Demo</th>
              <th className="px-3 py-2 text-right font-medium">Real</th>
              <th className="px-3 py-2 text-right font-medium">Trades</th>
              <th className="px-3 py-2 font-medium">Role</th>
              <th className="px-5 py-2 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-rule-soft">
            {rows.map((u) => (
              <tr key={u.id} className="hover:bg-sand/40">
                <td className="px-5 py-2.5">
                  <p className="font-medium">{u.email}</p>
                  <p className="text-[10.5px] text-ink-faint">{u.name ?? '—'} · joined {dateTime(u.createdAt)}</p>
                </td>
                <td className="px-3 py-2.5 text-ink-soft">{u.country ?? '—'}</td>
                <td className="px-3 py-2.5">
                  <Badge tone={u.kycStatus === 'APPROVED' ? 'up' : u.kycStatus === 'PENDING' ? 'gold' : u.kycStatus === 'REJECTED' ? 'down' : 'neutral'}>
                    {u.kycStatus.replace(/_/g, ' ')}
                  </Badge>
                </td>
                <td className="tabular px-3 py-2.5 text-right text-ink-soft">{money(u.accounts.find((a) => a.mode === 'DEMO')?.balanceMinor ?? 0)}</td>
                <td className="tabular px-3 py-2.5 text-right text-ink-soft">{money(u.accounts.find((a) => a.mode === 'REAL')?.balanceMinor ?? 0)}</td>
                <td className="tabular px-3 py-2.5 text-right text-ink-soft">{u.tradeCount}</td>
                <td className="px-3 py-2.5">
                  {role === 'ADMIN' ? (
                    <Select value={u.role} onChange={(e) => setRole(u.id, e.target.value)} className="h-7 w-[112px] text-[11px]">
                      {['USER', 'SUPPORT', 'COMPLIANCE', 'ADMIN'].map((r) => <option key={r} value={r}>{r}</option>)}
                    </Select>
                  ) : (
                    <Badge>{u.role}</Badge>
                  )}
                </td>
                <td className="px-5 py-2.5 text-right">
                  {role === 'ADMIN' && (
                    <div className="flex justify-end gap-1.5">
                      <Badge tone={u.status === 'ACTIVE' ? 'up' : 'down'}>{u.status}</Badge>
                      {u.status === 'ACTIVE' ? (
                        <button onClick={() => setStatus(u.id, 'SUSPENDED')} className="text-[11px] text-down hover:underline">Suspend</button>
                      ) : (
                        <button onClick={() => setStatus(u.id, 'ACTIVE')} className="text-[11px] text-up hover:underline">Activate</button>
                      )}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

interface KycRow {
  id: string;
  email: string;
  status: string;
  legalName: string | null;
  country: string | null;
  documentType: string | null;
  ageVerified: boolean;
  jurisdictionOk: boolean;
  sanctionsResult: string | null;
  submittedAt: string | null;
  rejectionReason: string | null;
  hasFront: boolean;
  hasBack: boolean;
  hasSelfie: boolean;
}

function KycQueue() {
  const [rows, setRows] = useState<KycRow[]>([]);
  const [status, setStatus] = useState('PENDING');
  const [rejecting, setRejecting] = useState<KycRow | null>(null);
  const [reason, setReason] = useState('');
  const { push } = useToast();

  const load = useCallback(() => {
    get<{ records: KycRow[] }>(`/admin/kyc?status=${status}`).then((d) => setRows(d.records)).catch(() => {});
  }, [status]);
  useEffect(load, [load]);

  async function review(id: string, decision: 'APPROVE' | 'REJECT', note?: string) {
    try {
      // approving attests that sanctions / PEP screening came back clear
      await post(`/kyc/${id}/review`, { decision, reason: note, ...(decision === 'APPROVE' ? { sanctionsResult: 'CLEAR' } : {}) });
      push(`KYC ${decision.toLowerCase()}d`, 'success');
      setRejecting(null);
      setReason('');
      load();
    } catch (e) {
      push(e instanceof ApiClientError ? e.message : 'Failed', 'error');
    }
  }

  return (
    <Card>
      <SectionTitle action={
        <Select value={status} onChange={(e) => setStatus(e.target.value)} className="h-8 w-[140px] text-[12px]">
          {['PENDING', 'APPROVED', 'REJECTED', 'ALL'].map((s) => <option key={s} value={s}>{s}</option>)}
        </Select>
      }>
        KYC queue
      </SectionTitle>
      {rows.length === 0 ? (
        <Empty title="Queue is clear">No records with this status.</Empty>
      ) : (
        <div className="divide-y divide-rule-soft">
          {rows.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
              <div>
                <p className="text-[12.5px] font-medium">{r.legalName ?? '—'} <span className="text-ink-faint">· {r.email}</span></p>
                <p className="text-[10.5px] text-ink-faint">
                  {r.documentType?.replace(/_/g, ' ').toLowerCase()} · {r.country} · submitted {dateTime(r.submittedAt)}
                </p>
                <div className="mt-1 flex gap-1.5">
                  <Badge tone={r.ageVerified ? 'up' : 'down'}>age</Badge>
                  <Badge tone={r.jurisdictionOk ? 'up' : 'down'}>jurisdiction</Badge>
                  <Badge tone={r.sanctionsResult === 'CLEAR' ? 'up' : 'gold'}>sanctions {r.sanctionsResult?.toLowerCase()}</Badge>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge status={r.status} />
                {r.status === 'PENDING' && (
                  <>
                    <Button size="sm" variant="up" onClick={() => review(r.id, 'APPROVE')} title="Approving records a clear sanctions / PEP screening result">
                      Approve
                    </Button>
                    <Button size="sm" variant="danger" onClick={() => setRejecting(r)}>Reject</Button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="border-t border-rule-soft px-5 py-3">
        <p className="text-[11px] leading-relaxed text-ink-faint">
          Approving a record records a clear sanctions / PEP screening result against it, which is required before the
          real-money account unlocks. With a screening provider configured this happens automatically at submission.
        </p>
      </div>

      <Modal open={!!rejecting} onClose={() => setRejecting(null)} title="Reject verification">
        <div className="space-y-3">
          <Field label="Reason (shown to the user)">
            <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Document photo is unreadable" />
          </Field>
          <Button variant="danger" className="w-full" disabled={!reason} onClick={() => rejecting && review(rejecting.id, 'REJECT', reason)}>
            Reject submission
          </Button>
        </div>
      </Modal>
    </Card>
  );
}

interface DepositRow { id: string; email: string; amountMinor: number; method: string; status: string; createdAt: string; providerRef: string | null }
interface WithdrawalRow { id: string; email: string; amountMinor: number; method: string; status: string; destination: string; createdAt: string; note: string | null }

function Money() {
  const [deposits, setDeposits] = useState<DepositRow[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRow[]>([]);
  const { push } = useToast();

  const load = useCallback(() => {
    get<{ deposits: DepositRow[] }>('/admin/deposits').then((d) => setDeposits(d.deposits)).catch(() => {});
    get<{ withdrawals: WithdrawalRow[] }>('/admin/withdrawals').then((d) => setWithdrawals(d.withdrawals)).catch(() => {});
  }, []);
  useEffect(load, [load]);

  async function review(id: string, decision: 'APPROVE' | 'REJECT' | 'MARK_PAID') {
    try {
      await post(`/admin/withdrawals/${id}/review`, { decision });
      push(`Withdrawal ${decision.toLowerCase().replace('_', ' ')}`, 'success');
      load();
    } catch (e) {
      push(e instanceof ApiClientError ? e.message : 'Failed', 'error');
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <SectionTitle>Deposits</SectionTitle>
        {deposits.length === 0 ? <Empty title="No deposits" /> : (
          <div className="max-h-[520px] divide-y divide-rule-soft overflow-y-auto">
            {deposits.map((d) => (
              <div key={d.id} className="flex items-center justify-between px-5 py-2.5">
                <div>
                  <p className="tabular text-[12.5px] font-medium">{money(d.amountMinor)} <span className="text-ink-faint">· {d.email}</span></p>
                  <p className="text-[10.5px] text-ink-faint">{d.method.replace(/_/g, ' ').toLowerCase()} · {d.providerRef} · {dateTime(d.createdAt)}</p>
                </div>
                <StatusBadge status={d.status} />
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card>
        <SectionTitle>Withdrawals</SectionTitle>
        {withdrawals.length === 0 ? <Empty title="No withdrawals" /> : (
          <div className="max-h-[520px] divide-y divide-rule-soft overflow-y-auto">
            {withdrawals.map((w) => (
              <div key={w.id} className="flex items-center justify-between gap-2 px-5 py-2.5">
                <div>
                  <p className="tabular text-[12.5px] font-medium">{money(w.amountMinor)} <span className="text-ink-faint">· {w.email}</span></p>
                  <p className="text-[10.5px] text-ink-faint">to {w.destination} · {dateTime(w.createdAt)}</p>
                </div>
                <div className="flex items-center gap-1.5">
                  <StatusBadge status={w.status} />
                  {w.status === 'REQUESTED' && (
                    <>
                      <button onClick={() => review(w.id, 'APPROVE')} className="text-[11px] text-up hover:underline">Approve</button>
                      <button onClick={() => review(w.id, 'REJECT')} className="text-[11px] text-down hover:underline">Reject</button>
                    </>
                  )}
                  {w.status === 'APPROVED' && (
                    <button onClick={() => review(w.id, 'MARK_PAID')} className="text-[11px] text-accent hover:underline">Mark paid</button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

interface InstrumentRow {
  id: string;
  symbol: string;
  assetClass: string;
  payoutBps: number;
  minStakeMinor: number;
  maxStakeMinor: number;
  durationsSeconds: number[];
  demoEnabled: boolean;
  realTradingEnabled: boolean;
  isActive: boolean;
  price: number | null;
  pricePrecision: number;
  tickSource: string | null;
  isVerified: boolean;
  isStale: boolean;
}

function Instruments({ role }: { role: string }) {
  const [rows, setRows] = useState<InstrumentRow[]>([]);
  const [editing, setEditing] = useState<InstrumentRow | null>(null);
  const [form, setForm] = useState({ payoutBps: 8000, minStakeMinor: 100, maxStakeMinor: 500000, durations: '60,300,600' });
  const { push } = useToast();

  const load = useCallback(() => {
    get<{ instruments: InstrumentRow[] }>('/admin/instruments').then((d) => setRows(d.instruments)).catch(() => {});
  }, []);
  useEffect(load, [load]);

  async function save() {
    if (!editing) return;
    try {
      await patch(`/admin/instruments/${editing.id}`, {
        payoutBps: Number(form.payoutBps),
        minStakeMinor: Number(form.minStakeMinor),
        maxStakeMinor: Number(form.maxStakeMinor),
        durationsSeconds: form.durations.split(',').map((s) => Number(s.trim())).filter((n) => n > 0),
      });
      push('Instrument updated. Live trades keep their original payout rate.', 'success');
      setEditing(null);
      load();
    } catch (e) {
      push(e instanceof ApiClientError ? e.message : 'Failed', 'error');
    }
  }

  async function toggle(row: InstrumentRow, key: 'demoEnabled' | 'realTradingEnabled' | 'isActive') {
    try {
      await patch(`/admin/instruments/${row.id}`, { [key]: !row[key] });
      load();
    } catch (e) {
      push(e instanceof ApiClientError ? e.message : 'Failed', 'error');
    }
  }

  return (
    <Card>
      <SectionTitle action={<span className="text-[11px] text-ink-faint">changes are audited</span>}>Instruments</SectionTitle>
      <div className="overflow-x-auto">
        <table className="w-full text-[12px]">
          <thead>
            <tr className="border-y border-rule-soft text-left text-[10px] uppercase tracking-[0.1em] text-ink-faint">
              <th className="px-5 py-2 font-medium">Symbol</th>
              <th className="px-3 py-2 text-right font-medium">Price</th>
              <th className="px-3 py-2 font-medium">Source</th>
              <th className="px-3 py-2 text-right font-medium">Payout</th>
              <th className="px-3 py-2 text-right font-medium">Stake range</th>
              <th className="px-3 py-2 font-medium">Demo</th>
              <th className="px-3 py-2 font-medium">Real</th>
              <th className="px-5 py-2 text-right font-medium">Edit</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-rule-soft">
            {rows.map((i) => (
              <tr key={i.id} className="hover:bg-sand/40">
                <td className="px-5 py-2.5 font-medium">{i.symbol}<span className="ml-2 text-[10px] uppercase text-ink-faint">{i.assetClass}</span></td>
                <td className="tabular px-3 py-2.5 text-right">{price(i.price, i.pricePrecision)}</td>
                <td className="px-3 py-2.5">
                  <Badge tone={i.isVerified ? 'up' : 'gold'}>{i.tickSource ?? 'none'}</Badge>
                </td>
                <td className="tabular px-3 py-2.5 text-right">{(i.payoutBps / 100).toFixed(0)}%</td>
                <td className="tabular px-3 py-2.5 text-right text-ink-soft">{money(i.minStakeMinor)}–{money(i.maxStakeMinor)}</td>
                <td className="px-3 py-2.5">
                  <button onClick={() => role === 'ADMIN' && toggle(i, 'demoEnabled')} disabled={role !== 'ADMIN'}>
                    <Badge tone={i.demoEnabled ? 'up' : 'neutral'}>{i.demoEnabled ? 'on' : 'off'}</Badge>
                  </button>
                </td>
                <td className="px-3 py-2.5">
                  <button onClick={() => role === 'ADMIN' && toggle(i, 'realTradingEnabled')} disabled={role !== 'ADMIN'}>
                    <Badge tone={i.realTradingEnabled ? 'up' : 'gold'}>{i.realTradingEnabled ? 'on' : 'off'}</Badge>
                  </button>
                </td>
                <td className="px-5 py-2.5 text-right">
                  {role === 'ADMIN' && (
                    <button
                      onClick={() => {
                        setEditing(i);
                        setForm({
                          payoutBps: i.payoutBps,
                          minStakeMinor: i.minStakeMinor,
                          maxStakeMinor: i.maxStakeMinor,
                          durations: i.durationsSeconds.join(','),
                        });
                      }}
                      className="text-[11px] text-accent hover:underline"
                    >
                      Configure
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Modal open={!!editing} onClose={() => setEditing(null)} title={`Configure ${editing?.symbol ?? ''}`}>
        <div className="space-y-3">
          <Field label="Payout (basis points, 8000 = 80%)">
            <Input value={form.payoutBps} onChange={(e) => setForm({ ...form, payoutBps: Number(e.target.value.replace(/\D/g, '')) })} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Min stake (minor units)">
              <Input value={form.minStakeMinor} onChange={(e) => setForm({ ...form, minStakeMinor: Number(e.target.value.replace(/\D/g, '')) })} />
            </Field>
            <Field label="Max stake (minor units)">
              <Input value={form.maxStakeMinor} onChange={(e) => setForm({ ...form, maxStakeMinor: Number(e.target.value.replace(/\D/g, '')) })} />
            </Field>
          </div>
          <Field label="Durations (seconds, comma separated)">
            <Input value={form.durations} onChange={(e) => setForm({ ...form, durations: e.target.value })} />
          </Field>
          <Alert tone="info">
            Payout changes apply to new trades only. Open trades keep the rate they were opened with.
          </Alert>
          <Button className="w-full" onClick={save}>Save configuration</Button>
        </div>
      </Modal>
    </Card>
  );
}

interface TradeRow {
  id: string;
  email: string;
  symbol: string;
  mode: string;
  direction: string;
  stakeMinor: number;
  entryPrice: number;
  exitPrice: number | null;
  status: string;
  pnlMinor: number | null;
  createdAt: string;
  expiryTs: string;
  settlementSource: string | null;
}

function Trades() {
  const [rows, setRows] = useState<TradeRow[]>([]);
  const [status, setStatus] = useState('ALL');
  const [mode, setMode] = useState('ALL');

  useEffect(() => {
    get<{ trades: TradeRow[] }>(`/admin/trades?status=${status}&mode=${mode}`).then((d) => setRows(d.trades)).catch(() => {});
  }, [status, mode]);

  return (
    <Card>
      <SectionTitle action={
        <div className="flex gap-2">
          <Select value={mode} onChange={(e) => setMode(e.target.value)} className="h-8 w-[100px] text-[12px]">
            {['ALL', 'DEMO', 'REAL'].map((m) => <option key={m} value={m}>{m}</option>)}
          </Select>
          <Select value={status} onChange={(e) => setStatus(e.target.value)} className="h-8 w-[120px] text-[12px]">
            {['ALL', 'OPEN', 'WON', 'LOST', 'VOID'].map((s) => <option key={s} value={s}>{s}</option>)}
          </Select>
        </div>
      }>
        Trade monitor
      </SectionTitle>
      <div className="overflow-x-auto">
        <table className="w-full text-[12px]">
          <thead>
            <tr className="border-y border-rule-soft text-left text-[10px] uppercase tracking-[0.1em] text-ink-faint">
              <th className="px-5 py-2 font-medium">Time</th>
              <th className="px-3 py-2 font-medium">Trader</th>
              <th className="px-3 py-2 font-medium">Market</th>
              <th className="px-3 py-2 font-medium">Mode</th>
              <th className="px-3 py-2 font-medium">Dir</th>
              <th className="px-3 py-2 text-right font-medium">Stake</th>
              <th className="px-3 py-2 text-right font-medium">Entry</th>
              <th className="px-3 py-2 text-right font-medium">Exit</th>
              <th className="px-3 py-2 font-medium">Source</th>
              <th className="px-3 py-2 text-right font-medium">Status</th>
              <th className="px-5 py-2 text-right font-medium">P/L</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-rule-soft">
            {rows.map((t) => (
              <tr key={t.id} className="hover:bg-sand/40">
                <td className="whitespace-nowrap px-5 py-2 text-ink-soft">{dateTime(t.createdAt)}</td>
                <td className="px-3 py-2 text-ink-soft">{t.email}</td>
                <td className="px-3 py-2 font-medium">{t.symbol}</td>
                <td className="px-3 py-2"><Badge tone={t.mode === 'DEMO' ? 'demo' : 'up'}>{t.mode}</Badge></td>
                <td className="px-3 py-2"><Badge tone={t.direction === 'UP' ? 'up' : 'down'}>{t.direction}</Badge></td>
                <td className="tabular px-3 py-2 text-right text-ink-soft">{money(t.stakeMinor)}</td>
                <td className="tabular px-3 py-2 text-right">{t.entryPrice}</td>
                <td className="tabular px-3 py-2 text-right">{t.exitPrice ?? '—'}</td>
                <td className="px-3 py-2 text-[10.5px] text-ink-faint">{t.settlementSource ?? '—'}</td>
                <td className="px-3 py-2 text-right"><StatusBadge status={t.status} /></td>
                <td className={classNames('tabular px-5 py-2 text-right font-medium', (t.pnlMinor ?? 0) > 0 ? 'text-up' : (t.pnlMinor ?? 0) < 0 ? 'text-down' : 'text-ink-faint')}>
                  {t.pnlMinor === null ? '—' : signedMoney(t.pnlMinor)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && <Empty title="No trades match" />}
    </Card>
  );
}

interface AuditRow { id: string; actorEmail: string | null; actorRole: string | null; action: string; targetType: string | null; targetId: string | null; meta: string | null; ip: string | null; createdAt: string }

function Audit() {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [action, setAction] = useState('');

  useEffect(() => {
    get<{ logs: AuditRow[] }>(`/admin/audit?action=${encodeURIComponent(action)}`).then((d) => setRows(d.logs)).catch(() => {});
  }, [action]);

  return (
    <Card>
      <SectionTitle action={<Input value={action} onChange={(e) => setAction(e.target.value)} placeholder="Filter action" className="h-8 w-[200px] text-[12px]" />}>
        Audit log
      </SectionTitle>
      <div className="max-h-[620px] overflow-y-auto">
        <table className="w-full text-[12px]">
          <thead className="sticky top-0 bg-card">
            <tr className="border-y border-rule-soft text-left text-[10px] uppercase tracking-[0.1em] text-ink-faint">
              <th className="px-5 py-2 font-medium">Time</th>
              <th className="px-3 py-2 font-medium">Actor</th>
              <th className="px-3 py-2 font-medium">Action</th>
              <th className="px-3 py-2 font-medium">Target</th>
              <th className="px-5 py-2 font-medium">Meta</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-rule-soft">
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="whitespace-nowrap px-5 py-1.5 text-ink-soft">{dateTime(r.createdAt)}</td>
                <td className="px-3 py-1.5 text-ink-soft">{r.actorEmail ?? 'system'}{r.actorRole && <span className="ml-1 text-[10px] text-ink-faint">({r.actorRole})</span>}</td>
                <td className="px-3 py-1.5 font-medium">{r.action}</td>
                <td className="px-3 py-1.5 text-[10.5px] text-ink-faint">{r.targetType}:{r.targetId?.slice(0, 8)}</td>
                <td className="max-w-[340px] truncate px-5 py-1.5 text-[10.5px] text-ink-faint">{r.meta ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function Reports() {
  const [daily, setDaily] = useState<{ date: string; deposits: number; withdrawals: number; stakes: number; payouts: number }[]>([]);

  useEffect(() => {
    get<{ daily: typeof daily }>('/admin/reports/financial').then((d) => setDaily(d.daily)).catch(() => {});
  }, []);

  const totals = daily.reduce(
    (acc, d) => ({
      deposits: acc.deposits + d.deposits,
      withdrawals: acc.withdrawals + d.withdrawals,
      stakes: acc.stakes + d.stakes,
      payouts: acc.payouts + d.payouts,
    }),
    { deposits: 0, withdrawals: 0, stakes: 0, payouts: 0 },
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 divide-rule border border-rule bg-card sm:grid-cols-4 sm:divide-x">
        <Metric label="Deposits (30d)" value={money(totals.deposits)} />
        <Metric label="Withdrawals (30d)" value={money(totals.withdrawals)} />
        <Metric label="Stakes (30d)" value={money(totals.stakes)} />
        <Metric label="Payouts (30d)" value={money(totals.payouts)} />
      </div>
      <Card>
        <SectionTitle>Daily financial report</SectionTitle>
        {daily.length === 0 ? <Empty title="No activity in the last 30 days" /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-[12px]">
              <thead>
                <tr className="border-y border-rule-soft text-left text-[10px] uppercase tracking-[0.1em] text-ink-faint">
                  <th className="px-5 py-2 font-medium">Date</th>
                  <th className="px-3 py-2 text-right font-medium">Deposits</th>
                  <th className="px-3 py-2 text-right font-medium">Withdrawals</th>
                  <th className="px-3 py-2 text-right font-medium">Stakes</th>
                  <th className="px-5 py-2 text-right font-medium">Payouts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule-soft">
                {daily.map((d) => (
                  <tr key={d.date}>
                    <td className="px-5 py-2">{d.date}</td>
                    <td className="tabular px-3 py-2 text-right text-ink-soft">{money(d.deposits)}</td>
                    <td className="tabular px-3 py-2 text-right text-ink-soft">{money(d.withdrawals)}</td>
                    <td className="tabular px-3 py-2 text-right text-ink-soft">{money(d.stakes)}</td>
                    <td className="tabular px-5 py-2 text-right text-ink-soft">{money(d.payouts)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

export default function AdminPage() {
  return (
    <AuthProvider redirectTo="/login">
      <AdminInner />
    </AuthProvider>
  );
}

export { put };
