'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Alert, Button, Field, Input } from '@/components/ui';
import { post } from '@/lib/api';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    await post('/auth/forgot-password', { email }).catch(() => {});
    setBusy(false);
    setSent(true);
  }

  return (
    <div className="fade-up">
      <h1 className="text-[24px] font-semibold tracking-[-0.02em]">Reset your password</h1>
      <p className="mt-1.5 text-[13px] text-ink-soft">We will email a single-use link that expires in one hour.</p>
      {sent ? (
        <div className="mt-5 space-y-4">
          <Alert tone="success" title="Request received">
            If an account exists for {email}, a reset link is on its way.
          </Alert>
          <Link href="/login"><Button variant="outline" className="w-full">Back to sign in</Button></Link>
        </div>
      ) : (
        <form onSubmit={submit} className="mt-6 space-y-3.5">
          <Field label="Email">
            <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          </Field>
          <Button type="submit" size="lg" className="w-full" loading={busy}>Send reset link</Button>
          <p className="text-center text-[12.5px] text-ink-soft">
            <Link href="/login" className="text-accent hover:text-[#7ea3ff]">Back to sign in</Link>
          </p>
        </form>
      )}
    </div>
  );
}
