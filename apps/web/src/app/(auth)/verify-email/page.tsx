'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Alert, Button, Spinner } from '@/components/ui';
import { post } from '@/lib/api';

function Verifier() {
  const params = useSearchParams();
  const token = params.get('token') ?? '';
  const [state, setState] = useState<'working' | 'ok' | 'error'>('working');

  useEffect(() => {
    if (!token) return setState('error');
    post('/auth/verify-email', { token })
      .then(() => setState('ok'))
      .catch(() => setState('error'));
  }, [token]);

  if (state === 'working') {
    return (
      <div className="flex items-center gap-2.5 text-[13px] text-ink-soft">
        <Spinner className="h-4 w-4" /> Verifying your email…
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {state === 'ok' ? (
        <Alert tone="success" title="Email verified">
          Your account is confirmed. You can sign in now.
        </Alert>
      ) : (
        <Alert tone="error" title="Link invalid or expired">
          Request a new verification email from the sign-in page.
        </Alert>
      )}
      <Link href="/login"><Button className="w-full">{state === 'ok' ? 'Sign in' : 'Back to sign in'}</Button></Link>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <div className="fade-up">
      <h1 className="text-[24px] font-semibold tracking-[-0.02em]">Email verification</h1>
      <p className="mt-1.5 mb-6 text-[13px] text-ink-soft">Confirming the address on your account.</p>
      <Suspense fallback={<div className="skeleton h-16 rounded-xl" />}>
        <Verifier />
      </Suspense>
    </div>
  );
}
