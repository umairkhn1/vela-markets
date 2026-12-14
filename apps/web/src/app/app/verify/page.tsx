'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Badge, Button, Card, Field, Input, SectionTitle, Select, useToast } from '@/components/ui';
import { ApiClientError, get, post } from '@/lib/api';
import { dateTime } from '@/lib/format';

interface KycResponse {
  record: {
    id: string;
    status: string;
    legalName: string | null;
    country: string | null;
    documentType: string | null;
    dateOfBirth: string | null;
    ageVerified: boolean;
    jurisdictionOk: boolean;
    sanctionsResult: string | null;
    submittedAt: string | null;
    reviewedAt: string | null;
    rejectionReason: string | null;
    hasFront?: boolean;
    documentFrontPath: string | null;
    documentBackPath: string | null;
    selfiePath: string | null;
  } | null;
  eligibility: { eligible: boolean; reasons: string[]; kycStatus: string; sanctions: string };
  policy: { minAge: number; restrictedCountries: string[] };
}

const COUNTRIES = [
  ['PK', 'Pakistan'], ['IN', 'India'], ['NG', 'Nigeria'], ['AE', 'United Arab Emirates'], ['GB', 'United Kingdom'],
  ['US', 'United States'], ['DE', 'Germany'], ['SG', 'Singapore'], ['ZA', 'South Africa'], ['BR', 'Brazil'],
];

function toDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (file.size > 5 * 1024 * 1024) return reject(new Error('Images must be under 5 MB'));
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read the file'));
    reader.readAsDataURL(file);
  });
}

export default function VerifyPage() {
  const { push } = useToast();
  const [data, setData] = useState<KycResponse | null>(null);
  const [form, setForm] = useState({
    legalName: '',
    dateOfBirth: '',
    country: 'PK',
    documentType: 'NATIONAL_ID',
    documentNumber: '',
  });
  const [files, setFiles] = useState<{ front?: string; back?: string; selfie?: string }>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  const load = useCallback(() => {
    get<KycResponse>('/kyc').then(setData).catch(() => {});
  }, []);
  useEffect(load, [load]);

  async function pick(key: 'front' | 'back' | 'selfie', file?: File) {
    if (!file) return;
    try {
      const url = await toDataUrl(file);
      setFiles((f) => ({ ...f, [key]: url }));
    } catch (e) {
      push(e instanceof Error ? e.message : 'Could not read image', 'error');
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!files.front) return setError('Upload the front of your document');
    setBusy(true);
    try {
      await post('/kyc/submit', {
        ...form,
        frontImage: files.front,
        backImage: files.back,
        selfieImage: files.selfie,
      });
      push('Documents submitted for review', 'success');
      setShowForm(false);
      load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Submission failed');
    } finally {
      setBusy(false);
    }
  }

  const record = data?.record;
  const status = record?.status ?? 'NOT_STARTED';

  return (
    <div className="fade-up space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Verification</h1>
          <p className="mt-0.5 text-[12.5px] text-ink-soft">Required before any real-money trading, deposit or withdrawal.</p>
        </div>
        <Badge tone={status === 'APPROVED' ? 'up' : status === 'PENDING' ? 'gold' : status === 'REJECTED' ? 'down' : 'neutral'}>
          {status.replace(/_/g, ' ')}
        </Badge>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.15fr_1fr]">
        <Card>
          <SectionTitle>Identity record</SectionTitle>
          <div className="space-y-2.5 px-5 pb-5 text-[12.5px]">
            <Row label="Status" value={status.replace(/_/g, ' ').toLowerCase()} />
            <Row label="Legal name" value={record?.legalName ?? '—'} />
            <Row label="Date of birth" value={record?.dateOfBirth ? new Date(record.dateOfBirth).toLocaleDateString('en-GB') : '—'} />
            <Row label="Country" value={record?.country ?? '—'} />
            <Row label="Document" value={record?.documentType?.replace(/_/g, ' ').toLowerCase() ?? '—'} />
            <Row label="Age check" value={record ? (record.ageVerified ? 'passed' : 'failed') : 'not run'} ok={record?.ageVerified} />
            <Row label="Jurisdiction" value={record ? (record.jurisdictionOk ? 'eligible' : 'restricted') : 'not run'} ok={record?.jurisdictionOk} />
            <Row label="Sanctions screening" value={(record?.sanctionsResult ?? 'NOT_RUN').toLowerCase()} ok={record?.sanctionsResult === 'CLEAR'} />
            <Row label="Submitted" value={dateTime(record?.submittedAt)} />
            <Row label="Reviewed" value={dateTime(record?.reviewedAt)} />
            {record?.rejectionReason && (
              <Alert tone="error" title="Rejected">{record.rejectionReason}</Alert>
            )}
            {!record || status === 'REJECTED' || status === 'NOT_STARTED' ? (
              <Button className="mt-2 w-full" onClick={() => setShowForm((v) => !v)}>
                {showForm ? 'Hide form' : 'Submit documents'}
              </Button>
            ) : null}
          </div>
        </Card>

        <div className="space-y-4">
          <Card className="p-5">
            <h3 className="text-[13px] font-semibold">What unlocks real money</h3>
            <ul className="mt-2 space-y-1.5 text-[12px] text-ink-soft">
              {[
                'Identity document reviewed and approved',
                'Age confirmed as 18 or over',
                'Country of residence not restricted',
                'Sanctions / PEP screening returned clear',
              ].map((x) => (
                <li key={x} className="flex gap-2">
                  <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-gold" />
                  {x}
                </li>
              ))}
            </ul>
            {data && (
              <Alert tone={data.eligibility.eligible ? 'success' : 'warn'} title={data.eligibility.eligible ? 'Eligible' : 'Not yet eligible'}>
                {data.eligibility.eligible
                  ? 'All checks passed. Real-money access is unlocked by policy, not by this page.'
                  : data.eligibility.reasons.map((r) => r.replace(/_/g, ' ').toLowerCase()).join(' · ')}
              </Alert>
            )}
            <p className="mt-3 text-[11px] leading-relaxed text-ink-faint">
              No sanctions provider is configured in this build, so screening reports <span className="text-gold">not run</span>{' '}
              and real money stays blocked. That is deliberate: the platform never pretends a check happened.
            </p>
          </Card>

          <Card className="p-5">
            <h3 className="text-[13px] font-semibold">Document handling</h3>
            <p className="mt-1.5 text-[12px] leading-relaxed text-ink-soft">
              Uploads are stored outside the web root with content-hashed filenames and 0600 permissions. Only compliance
              and admin roles can read them, and every read is written to the audit log.
            </p>
          </Card>
        </div>
      </div>

      {showForm && (
        <Card>
          <SectionTitle>Submit identity documents</SectionTitle>
          <form onSubmit={submit} className="grid gap-3.5 px-5 pb-5 sm:grid-cols-2">
            {error && <div className="sm:col-span-2"><Alert tone="error">{error}</Alert></div>}
            <Field label="Full legal name">
              <Input required value={form.legalName} onChange={(e) => setForm({ ...form, legalName: e.target.value })} placeholder="As printed on the document" />
            </Field>
            <Field label="Date of birth">
              <Input type="date" required value={form.dateOfBirth} onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })} />
            </Field>
            <Field label="Country of residence">
              <Select value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })}>
                {COUNTRIES.map(([c, n]) => (
                  <option key={c} value={c}>{n}</option>
                ))}
              </Select>
            </Field>
            <Field label="Document type">
              <Select value={form.documentType} onChange={(e) => setForm({ ...form, documentType: e.target.value })}>
                <option value="NATIONAL_ID">National ID</option>
                <option value="PASSPORT">Passport</option>
                <option value="DRIVING_LICENCE">Driving licence</option>
              </Select>
            </Field>
            <Field label="Document number" hint="hashed, never stored in plain text">
              <Input required value={form.documentNumber} onChange={(e) => setForm({ ...form, documentNumber: e.target.value })} />
            </Field>
            <div />
            <FileBox label="Document front" required value={files.front} onChange={(f) => pick('front', f)} />
            <FileBox label="Document back" value={files.back} onChange={(f) => pick('back', f)} />
            <FileBox label="Selfie with document" value={files.selfie} onChange={(f) => pick('selfie', f)} />
            <div className="flex items-end">
              <Button type="submit" className="w-full" loading={busy}>Submit for review</Button>
            </div>
          </form>
        </Card>
      )}

      {data && (
        <Card className="p-5">
          <h3 className="text-[13px] font-semibold">Restricted jurisdictions ({data.policy.restrictedCountries.length})</h3>
          <p className="mt-1 text-[11.5px] leading-relaxed text-ink-faint">
            Fixed-time options are restricted or prohibited for retail clients in these markets, so registration for
            real money is declined: {data.policy.restrictedCountries.slice(0, 30).join(', ')}…
          </p>
        </Card>
      )}
    </div>
  );
}

function Row({ label, value, ok }: { label: string; value: string; ok?: boolean }) {
  return (
    <div className="flex items-center justify-between border-b border-rule-soft pb-2 last:border-0">
      <span className="text-ink-faint">{label}</span>
      <span className={ok === undefined ? 'text-ink' : ok ? 'text-up' : 'text-ink-soft'}>{value}</span>
    </div>
  );
}

function FileBox({
  label,
  required,
  value,
  onChange,
}: {
  label: string;
  required?: boolean;
  value?: string;
  onChange: (f?: File) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div>
      <p className="mb-1.5 text-[12px] font-medium text-ink-soft">
        {label} {required && <span className="text-down">*</span>}
      </p>
      <button
        type="button"
        onClick={() => ref.current?.click()}
        className="flex h-[74px] w-full items-center justify-center gap-2 rounded-xl border border-dashed border-rule bg-card text-[11.5px] text-ink-faint transition-colors hover:border-ink/50 hover:text-ink-soft"
      >
        {value ? (
          <span className="flex items-center gap-2 text-up">
            <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none">
              <path d="M3 8.5l3.2 3L13 4.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Attached
          </span>
        ) : (
          'Choose image'
        )}
      </button>
      <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => onChange(e.target.files?.[0])} />
    </div>
  );
}
