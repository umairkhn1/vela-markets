'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Alert, Button, Field, Input, Select } from '@/components/ui';
import { ApiClientError, post } from '@/lib/api';

const COUNTRIES = [
  ['PK', 'Pakistan'], ['AE', 'United Arab Emirates'], ['GB', 'United Kingdom'], ['US', 'United States'],
  ['IN', 'India'], ['NG', 'Nigeria'], ['ZA', 'South Africa'], ['SG', 'Singapore'], ['DE', 'Germany'], ['BR', 'Brazil'],
];

export default function RegisterPage() {
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '', password: '', country: 'PK', acceptTerms: false });
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ devToken?: string } | null>(null);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      const res = await post<{ devVerifyToken?: string }>('/auth/register', form);
      setDone({ devToken: res.devVerifyToken });
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === 'VALIDATION_ERROR' && Array.isArray(err.details)) {
          const map: Record<string, string> = {};
          for (const d of err.details as { path: string; message: string }[]) map[d.path] = d.message;
          setFieldErrors(map);
        }
        setError(err.message);
      } else setError('Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="fade-up">
        <h1 className="text-[24px] font-semibold tracking-[-0.02em]">Check your inbox</h1>
        <p className="mt-2 text-[13px] leading-relaxed text-ink-soft">
          We sent a verification link to <span className="text-ink">{form.email}</span>. Your demo account is already
          funded and waiting.
        </p>
        {done.devToken && (
          <Alert tone="warn" title="Development mode">
            No email provider is configured, so use this link:{' '}
            <Link className="underline" href={`/verify-email?token=${done.devToken}`}>
              verify email now
            </Link>
          </Alert>
        )}
        <Link href="/login" className="mt-5 block">
          <Button variant="outline" className="w-full">Go to sign in</Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="fade-up">
      <h1 className="text-[24px] font-semibold tracking-[-0.02em]">Open an account</h1>
      <p className="mt-1.5 text-[13px] text-ink-soft">Your demo account is funded immediately. Real money requires verification.</p>

      <form onSubmit={submit} className="mt-6 space-y-3.5">
        {error && <Alert tone="error">{error}</Alert>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="First name">
            <Input value={form.firstName} onChange={set('firstName')} placeholder="Ada" />
          </Field>
          <Field label="Last name">
            <Input value={form.lastName} onChange={set('lastName')} placeholder="Lovelace" />
          </Field>
        </div>
        <Field label="Email" error={fieldErrors.email}>
          <Input type="email" required value={form.email} onChange={set('email')} placeholder="you@example.com" />
        </Field>
        <Field label="Password" hint="10+ chars, letters and numbers" error={fieldErrors.password}>
          <Input type="password" required value={form.password} onChange={set('password')} placeholder="••••••••••" />
        </Field>
        <Field label="Country of residence">
          <Select value={form.country} onChange={set('country')}>
            {COUNTRIES.map(([code, name]) => (
              <option key={code} value={code}>{name}</option>
            ))}
          </Select>
        </Field>
        <label className="flex items-start gap-2.5 text-[12px] leading-relaxed text-ink-soft">
          <input type="checkbox" checked={form.acceptTerms} onChange={set('acceptTerms')} className="mt-0.5 h-4 w-4 accent-[#4f7dff]" />
          <span>
            I accept the terms of service, confirm I am 18 or older, and understand that fixed-time trading carries risk
            of loss.
          </span>
        </label>
        <Button type="submit" size="lg" className="w-full" loading={busy} disabled={!form.acceptTerms}>
          Create account
        </Button>
        <p className="text-center text-[12.5px] text-ink-soft">
          Already registered?{' '}
          <Link href="/login" className="text-accent hover:text-[#7ea3ff]">Sign in</Link>
        </p>
      </form>
    </div>
  );
}
