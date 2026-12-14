'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import { Alert, Button, Field, Input } from '@/components/ui';
import { ApiClientError, post } from '@/lib/api';

function ResetForm() {
  const params = useSearchParams();
  const router = useRouter();
  const token = params.get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password !== confirm) return setError('Passwords do not match');
    setBusy(true);
    try {
      await post('/auth/reset-password', { token, password });
      router.push('/login');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  }

  if (!token) {
    return <Alert tone="error" title="Missing token">Open the link from your reset email.</Alert>;
  }

  return (
    <form onSubmit={submit} className="mt-6 space-y-3.5">
      {error && <Alert tone="error">{error}</Alert>}
      <Field label="New password" hint="10+ chars, letters and numbers">
        <Input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <Field label="Confirm new password">
        <Input type="password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
      </Field>
      <Button type="submit" size="lg" className="w-full" loading={busy}>Set new password</Button>
      <p className="text-center text-[12.5px] text-ink-soft">
        <Link href="/login" className="text-accent hover:text-[#7ea3ff]">Back to sign in</Link>
      </p>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <div className="fade-up">
      <h1 className="text-[24px] font-semibold tracking-[-0.02em]">Choose a new password</h1>
      <p className="mt-1.5 text-[13px] text-ink-soft">This will sign you out of all other sessions.</p>
      <Suspense fallback={<div className="skeleton mt-6 h-40 rounded-xl" />}>
        <ResetForm />
      </Suspense>
    </div>
  );
}
