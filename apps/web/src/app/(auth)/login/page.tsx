'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Alert, Button, Field, Input } from '@/components/ui';
import { ApiClientError, post } from '@/lib/api';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totp, setTotp] = useState('');
  const [needTotp, setNeedTotp] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await post<{ user: { role: string } }>('/auth/login', {
        email,
        password,
        ...(needTotp ? { totp } : {}),
      });
      const role = res.user.role;
      router.push(role === 'ADMIN' || role === 'COMPLIANCE' || role === 'SUPPORT' ? '/admin' : '/app');
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === 'TOTP_REQUIRED') {
          setNeedTotp(true);
          setError('Enter the 6-digit code from your authenticator app.');
        } else if (err.code === 'ACCOUNT_LOCKED') {
          setError('Too many failed attempts. Try again in a few minutes.');
        } else {
          setError(err.message);
        }
      } else setError('Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fade-up">
      <h1 className="text-[24px] font-semibold tracking-[-0.02em]">Sign in</h1>
      <p className="mt-1.5 text-[13px] text-ink-soft">Access your demo and real-money accounts.</p>

      <form onSubmit={submit} className="mt-6 space-y-3.5">
        {error && <Alert tone="error">{error}</Alert>}
        <Field label="Email">
          <Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
        </Field>
        <Field label="Password">
          <Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••••" />
        </Field>
        {needTotp && (
          <Field label="Authenticator code" hint="6 digits">
            <Input inputMode="numeric" maxLength={6} value={totp} onChange={(e) => setTotp(e.target.value.replace(/\D/g, ''))} placeholder="123456" />
          </Field>
        )}
        <div className="flex items-center justify-between text-[12.5px]">
          <Link href="/forgot-password" className="text-ink-soft transition-colors hover:text-ink">Forgot password?</Link>
          <Link href="/register" className="text-accent transition-colors hover:text-[#7ea3ff]">Create account</Link>
        </div>
        <Button type="submit" size="lg" className="w-full" loading={busy}>Sign in</Button>
      </form>

      <div className="mt-6 rounded-xl border border-rule bg-card/60 p-3.5">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-faint">Sandbox credentials</p>
        <p className="mt-1.5 font-mono text-[11.5px] leading-relaxed text-ink-soft">
          trader: demo@vela.markets / DemoPass123!
          <br />
          admin: admin@vela.markets / AdminPass123!
        </p>
      </div>
    </div>
  );
}
