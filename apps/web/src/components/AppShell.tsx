'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Brand } from '@/components/Brand';
import { Badge, Button, Spinner } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useMode } from '@/lib/mode';
import { classNames, dateTime, money } from '@/lib/format';
import { get, post } from '@/lib/api';

const NAV = [
  { href: '/app', label: 'Desk', note: 'overview' },
  { href: '/app/trade', label: 'Trade', note: 'terminal' },
  { href: '/app/wallet', label: 'Wallet', note: 'cash' },
  { href: '/app/history', label: 'History', note: 'records' },
  { href: '/app/verify', label: 'Verification', note: 'kyc' },
  { href: '/app/settings', label: 'Settings', note: 'account' },
];

const TITLES: Record<string, string> = {
  '/app': 'Desk',
  '/app/trade': 'Terminal',
  '/app/wallet': 'Wallet',
  '/app/history': 'History',
  '/app/verify': 'Verification',
  '/app/settings': 'Settings',
  '/admin': 'Administration',
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const { me, loading, logout, refresh } = useAuth();
  const { mode, setMode } = useMode();
  const pathname = usePathname();
  const [unread, setUnread] = useState(0);
  const [bellOpen, setBellOpen] = useState(false);
  const [notes, setNotes] = useState<Array<{ id: string; title: string; body: string; createdAt: string; readAt: string | null }>>([]);

  useEffect(() => {
    if (!me) return;
    get<{ unread: number; notifications: typeof notes }>('/account/notifications')
      .then((d) => {
        setUnread(d.unread);
        setNotes(d.notifications ?? []);
      })
      .catch(() => {});
  }, [me, pathname]);

  if (loading) {
    return (
      <div className="grid min-h-screen place-items-center">
        <div className="flex items-center gap-2.5 text-[12.5px] text-ink-soft">
          <Spinner /> Loading desk…
        </div>
      </div>
    );
  }
  if (!me) return null;

  const account = me.accounts.find((a) => a.mode === mode);
  const isAdmin = me.user.role === 'ADMIN' || me.user.role === 'COMPLIANCE' || me.user.role === 'SUPPORT';
  const initials = (me.user.profile?.firstName || me.user.email).slice(0, 2).toUpperCase();
  const title = TITLES[pathname] ?? 'Desk';

  const markRead = async () => {
    await post('/account/notifications/read-all').catch(() => {});
    setUnread(0);
    setNotes((n) => n.map((x) => ({ ...x, readAt: x.readAt ?? new Date().toISOString() })));
  };

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[212px_1fr]">
      {/* ---------------------------------------------------------- sidebar */}
      <aside className="sticky top-0 hidden h-screen flex-col border-r border-rule bg-card lg:flex">
        <div className="flex h-14 items-center border-b border-rule px-4">
          <Brand size="sm" href="/app" />
        </div>

        <nav className="flex-1 py-3">
          {NAV.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={classNames(
                  'group flex items-center justify-between border-l-2 px-4 py-2 text-[12.5px] transition-colors',
                  active
                    ? 'border-l-ink bg-sand/70 font-medium text-ink'
                    : 'border-l-transparent text-ink-soft hover:bg-sand/40 hover:text-ink',
                )}
              >
                <span>{item.label}</span>
                <span className="label text-[8.5px] opacity-0 transition-opacity group-hover:opacity-100">{item.note}</span>
              </Link>
            );
          })}
          {isAdmin && (
            <Link
              href="/admin"
              className={classNames(
                'mt-2 flex items-center justify-between border-l-2 px-4 py-2 text-[12.5px] transition-colors',
                pathname.startsWith('/admin')
                  ? 'border-l-ink bg-sand/70 font-medium text-ink'
                  : 'border-l-transparent text-ink-soft hover:bg-sand/40 hover:text-ink',
              )}
            >
              <span>Administration</span>
              <span className="label text-[8.5px]">{me.user.role.toLowerCase()}</span>
            </Link>
          )}
        </nav>

        {/* account block */}
        <div className="border-t border-rule p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="label">Account</span>
            <div className="flex border border-rule">
              {(['DEMO', 'REAL'] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setMode(m)}
                  className={classNames(
                    'px-1.5 py-0.5 text-[9.5px] font-medium uppercase tracking-[0.1em] transition-colors',
                    mode === m ? 'bg-ink text-cream' : 'bg-card text-ink-faint hover:text-ink',
                  )}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>
          <div className="border border-rule bg-paper px-2.5 py-2">
            <div className="num text-[16px] font-medium leading-tight">
              {account ? money(account.balanceMinor) : '—'}
            </div>
            <div className="mt-1 flex items-center justify-between">
              <span className="text-[10px] text-ink-faint">
                {mode === 'DEMO' ? 'virtual funds' : account?.locked ? 'locked' : 'available'}
              </span>
              <Badge tone={mode === 'DEMO' ? 'neutral' : me.gates.realTrading ? 'up' : 'warn'}>
                {mode === 'DEMO' ? 'demo' : me.gates.realTrading ? 'live' : 'off'}
              </Badge>
            </div>
          </div>

          <div className="mt-2 flex items-center gap-2 border-t border-rule-soft pt-2">
            <span className="grid h-6 w-6 place-items-center border border-rule bg-sand text-[9.5px] font-medium">
              {initials}
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[11px] text-ink">{me.user.email}</div>
              <div className="text-[9.5px] uppercase tracking-[0.12em] text-ink-faint">{me.user.role}</div>
            </div>
            <button onClick={logout} className="text-[10.5px] text-ink-faint hover:text-down" title="Sign out">
              Exit
            </button>
          </div>
        </div>
      </aside>

      {/* ------------------------------------------------------------- main */}
      <div className="flex min-h-screen flex-col">
        <header className="sticky top-0 z-40 flex h-14 items-center justify-between border-b border-rule bg-paper/95 px-4 backdrop-blur-sm sm:px-6">
          <div className="flex items-center gap-3">
            <span className="lg:hidden">
              <Brand size="sm" href="/app" />
            </span>
            <span className="hidden text-[13px] font-medium tracking-tight lg:block">{title}</span>
            <span className="hidden h-3 w-px bg-rule lg:block" />
            <span className="hidden items-center gap-1.5 text-[11px] text-ink-faint lg:flex">
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-up live-dot text-up" />
              feed live
            </span>
          </div>

          <div className="flex items-center gap-2">
            <div className="hidden items-baseline gap-1.5 border border-rule bg-card px-2.5 py-1 sm:flex">
              <span className="label text-[8.5px]">{mode}</span>
              <span className="num text-[12.5px] font-medium">{account ? money(account.balanceMinor) : '—'}</span>
            </div>
            <Link href="/app/wallet">
              <Button size="sm" variant="secondary">Deposit</Button>
            </Link>
            <div className="relative">
              <button
                onClick={() => setBellOpen((v) => !v)}
                className="relative grid h-7 w-7 place-items-center border border-rule bg-card text-ink-soft hover:border-ink hover:text-ink"
                aria-label="Notifications"
              >
                <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6">
                  <path d="M6 9a6 6 0 1 1 12 0c0 4 1.5 5 2 6H4c.5-1 2-2 2-6z" strokeLinejoin="round" />
                  <path d="M10 19a2 2 0 0 0 4 0" strokeLinecap="round" />
                </svg>
                {unread > 0 && (
                  <span className="absolute -right-1 -top-1 grid h-3.5 min-w-3.5 place-items-center bg-down px-0.5 text-[8px] font-medium text-cream">
                    {unread > 9 ? '9+' : unread}
                  </span>
                )}
              </button>
              {bellOpen && (
                <div className="absolute right-0 top-9 z-50 w-[320px] border border-ink bg-card shadow-[3px_3px_0_0_rgba(23,20,15,0.15)]">
                  <div className="flex items-center justify-between border-b border-rule px-3 py-2">
                    <span className="label">Notifications</span>
                    <button onClick={markRead} className="text-[10.5px] text-accent hover:underline">
                      Mark all read
                    </button>
                  </div>
                  <div className="max-h-[280px] overflow-y-auto">
                    {notes.length === 0 && (
                      <p className="px-3 py-6 text-center text-[11.5px] text-ink-faint">Nothing yet.</p>
                    )}
                    {notes.map((n) => (
                      <div key={n.id} className={classNames('border-b border-rule-soft px-3 py-2.5', !n.readAt && 'bg-sand/40')}>
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-[11.5px] font-medium">{n.title}</span>
                          <span className="text-[9.5px] text-ink-faint">{dateTime(n.createdAt)}</span>
                        </div>
                        <p className="mt-0.5 text-[11px] leading-snug text-ink-soft">{n.body}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <Link href="/app/settings" className="hidden sm:block">
              <span className="grid h-7 w-7 place-items-center border border-rule bg-sand text-[9.5px] font-medium hover:border-ink">
                {initials}
              </span>
            </Link>
          </div>
        </header>

        <main className="flex-1 px-4 py-5 sm:px-6 sm:py-6">{children}</main>

        {/* mobile tab bar */}
        <nav className="sticky bottom-0 z-40 grid grid-cols-5 border-t border-rule bg-card lg:hidden">
          {NAV.slice(0, 5).map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={classNames(
                  'border-t-2 py-2 text-center text-[10px] transition-colors',
                  active ? 'border-t-ink font-medium text-ink' : 'border-t-transparent text-ink-faint',
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
