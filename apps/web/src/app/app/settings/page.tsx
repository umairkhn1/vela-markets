'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Badge, Button, Card, Field, Input, Modal, SectionTitle, Select, useToast } from '@/components/ui';
import { ApiClientError, del, get, patch, post } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { useAuth } from '@/lib/auth';

interface SessionRow {
  id: string;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  revoked: boolean;
  current: boolean;
}
interface LoginEvent {
  id: string;
  ip: string | null;
  success: boolean;
  reason: string | null;
  createdAt: string;
}

export default function SettingsPage() {
  const { me, refresh, logout } = useAuth();
  const { push } = useToast();
  const [profile, setProfile] = useState({ firstName: '', lastName: '', phone: '', city: '', country: 'PK' });
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [logins, setLogins] = useState<LoginEvent[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [twoFa, setTwoFa] = useState<{ secret: string; qrDataUrl: string } | null>(null);
  const [code, setCode] = useState('');
  const [disableOpen, setDisableOpen] = useState(false);
  const [disableForm, setDisableForm] = useState({ password: '', code: '' });

  const loadSecurity = useCallback(() => {
    get<{ sessions: SessionRow[] }>('/auth/sessions').then((d) => setSessions(d.sessions)).catch(() => {});
    get<{ events: LoginEvent[] }>('/auth/login-history').then((d) => setLogins(d.events)).catch(() => {});
  }, []);

  useEffect(() => {
    if (me?.user.profile) {
      setProfile({
        firstName: me.user.profile.firstName ?? '',
        lastName: me.user.profile.lastName ?? '',
        phone: '',
        city: '',
        country: me.user.profile.country ?? 'PK',
      });
    }
    loadSecurity();
  }, [me, loadSecurity]);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setBusy('profile');
    try {
      await patch('/account/profile', profile);
      await refresh();
      push('Profile saved', 'success');
    } catch (err) {
      push(err instanceof ApiClientError ? err.message : 'Could not save', 'error');
    } finally {
      setBusy(null);
    }
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    if (pw.newPassword !== pw.confirm) return push('Passwords do not match', 'error');
    setBusy('password');
    try {
      await post('/auth/change-password', { currentPassword: pw.currentPassword, newPassword: pw.newPassword });
      push('Password updated. Other sessions were signed out.', 'success');
      setPw({ currentPassword: '', newPassword: '', confirm: '' });
      loadSecurity();
    } catch (err) {
      push(err instanceof ApiClientError ? err.message : 'Could not change password', 'error');
    } finally {
      setBusy(null);
    }
  }

  async function startTwoFa() {
    setBusy('2fa');
    try {
      const res = await post<{ secret: string; qrDataUrl: string }>('/auth/2fa/setup');
      setTwoFa(res);
    } catch (err) {
      push(err instanceof ApiClientError ? err.message : 'Could not start 2FA setup', 'error');
    } finally {
      setBusy(null);
    }
  }

  async function enableTwoFa() {
    setBusy('2fa-enable');
    try {
      await post('/auth/2fa/enable', { code });
      await refresh();
      setTwoFa(null);
      setCode('');
      push('Two-factor authentication enabled', 'success');
    } catch (err) {
      push(err instanceof ApiClientError ? err.message : 'Invalid code', 'error');
    } finally {
      setBusy(null);
    }
  }

  async function disableTwoFa() {
    setBusy('2fa-disable');
    try {
      await post('/auth/2fa/disable', disableForm);
      await refresh();
      setDisableOpen(false);
      setDisableForm({ password: '', code: '' });
      push('Two-factor authentication disabled', 'success');
    } catch (err) {
      push(err instanceof ApiClientError ? err.message : 'Could not disable 2FA', 'error');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="fade-up space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Settings</h1>
        <p className="mt-0.5 text-[12.5px] text-ink-soft">Profile, security and session management.</p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <SectionTitle>Profile</SectionTitle>
          <form onSubmit={saveProfile} className="space-y-3.5 px-5 pb-5">
            <div className="grid grid-cols-2 gap-3">
              <Field label="First name">
                <Input value={profile.firstName} onChange={(e) => setProfile({ ...profile, firstName: e.target.value })} />
              </Field>
              <Field label="Last name">
                <Input value={profile.lastName} onChange={(e) => setProfile({ ...profile, lastName: e.target.value })} />
              </Field>
            </div>
            <Field label="Email" hint="contact support to change">
              <Input value={me?.user.email ?? ''} disabled />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Phone">
                <Input value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} placeholder="+92 300 0000000" />
              </Field>
              <Field label="City">
                <Input value={profile.city} onChange={(e) => setProfile({ ...profile, city: e.target.value })} />
              </Field>
            </div>
            <Field label="Country">
              <Select value={profile.country} onChange={(e) => setProfile({ ...profile, country: e.target.value })}>
                <option value="PK">Pakistan</option>
                <option value="AE">United Arab Emirates</option>
                <option value="GB">United Kingdom</option>
                <option value="US">United States</option>
                <option value="IN">India</option>
                <option value="NG">Nigeria</option>
              </Select>
            </Field>
            <Button type="submit" loading={busy === 'profile'}>Save profile</Button>
          </form>
        </Card>

        <div className="space-y-4">
          <Card>
            <SectionTitle action={<Badge tone={me?.user.twoFactorEnabled ? 'up' : 'neutral'}>{me?.user.twoFactorEnabled ? 'enabled' : 'off'}</Badge>}>
              Two-factor authentication
            </SectionTitle>
            <div className="space-y-3 px-5 pb-5">
              <p className="text-[12px] leading-relaxed text-ink-soft">
                TOTP codes from any authenticator app. Required at every sign-in once enabled.
              </p>
              {me?.user.twoFactorEnabled ? (
                <Button variant="danger" size="sm" onClick={() => setDisableOpen(true)}>Disable 2FA</Button>
              ) : (
                <Button size="sm" onClick={startTwoFa} loading={busy === '2fa'}>Set up 2FA</Button>
              )}
            </div>
          </Card>

          <Card>
            <SectionTitle>Change password</SectionTitle>
            <form onSubmit={changePassword} className="space-y-3 px-5 pb-5">
              <Field label="Current password">
                <Input type="password" required value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="New password">
                  <Input type="password" required value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} />
                </Field>
                <Field label="Confirm">
                  <Input type="password" required value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} />
                </Field>
              </div>
              <Button type="submit" variant="outline" size="sm" loading={busy === 'password'}>Update password</Button>
            </form>
          </Card>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <SectionTitle action={<span className="text-[11px] text-ink-faint">{sessions.filter((s) => !s.revoked).length} active</span>}>
            Sessions
          </SectionTitle>
          <div className="divide-y divide-rule-soft">
            {sessions.map((s) => (
              <div key={s.id} className="flex items-center justify-between gap-3 px-5 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-[12px] font-medium">
                    {s.userAgent?.slice(0, 42) ?? 'Unknown client'} {s.current && <Badge tone="brand">this device</Badge>}
                  </p>
                  <p className="text-[10.5px] text-ink-faint">{s.ip ?? '—'} · last used {dateTime(s.lastUsedAt)}</p>
                </div>
                {!s.revoked && !s.current && (
                  <button
                    onClick={async () => {
                      await del(`/auth/sessions/${s.id}`).catch(() => {});
                      loadSecurity();
                    }}
                    className="text-[11px] text-ink-faint transition-colors hover:text-down"
                  >
                    Revoke
                  </button>
                )}
              </div>
            ))}
          </div>
          <div className="border-t border-rule-soft p-3">
            <Button variant="ghost" size="sm" onClick={logout}>Sign out everywhere</Button>
          </div>
        </Card>

        <Card>
          <SectionTitle>Login history</SectionTitle>
          <div className="max-h-[320px] divide-y divide-rule-soft overflow-y-auto">
            {logins.map((l) => (
              <div key={l.id} className="flex items-center justify-between px-5 py-2">
                <div>
                  <p className="text-[12px]">{l.success ? 'Successful sign-in' : 'Failed attempt'}</p>
                  <p className="text-[10.5px] text-ink-faint">{l.ip ?? '—'} · {dateTime(l.createdAt)}</p>
                </div>
                <Badge tone={l.success ? 'up' : 'down'}>{l.reason ?? (l.success ? 'ok' : 'fail')}</Badge>
              </div>
            ))}
            {!logins.length && <p className="px-5 py-6 text-center text-[12px] text-ink-faint">No sign-in history yet.</p>}
          </div>
        </Card>
      </div>

      <Modal open={!!twoFa} onClose={() => setTwoFa(null)} title="Set up two-factor authentication">
        {twoFa && (
          <div className="space-y-3.5">
            <p className="text-[12.5px] text-ink-soft">Scan this with your authenticator app, then enter the 6-digit code.</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={twoFa.qrDataUrl} alt="2FA QR code" className="mx-auto h-44 w-44 rounded-lg bg-white p-2" />
            <div className="rounded-lg border border-rule bg-card px-3 py-2 text-center">
              <p className="text-[10.5px] uppercase tracking-[0.12em] text-ink-faint">Manual key</p>
              <p className="mt-1 font-mono text-[12px]">{twoFa.secret}</p>
            </div>
            <Field label="Authenticator code">
              <Input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} maxLength={6} inputMode="numeric" placeholder="123456" />
            </Field>
            <Button className="w-full" onClick={enableTwoFa} loading={busy === '2fa-enable'} disabled={code.length !== 6}>
              Enable 2FA
            </Button>
          </div>
        )}
      </Modal>

      <Modal open={disableOpen} onClose={() => setDisableOpen(false)} title="Disable two-factor authentication">
        <div className="space-y-3.5">
          <Alert tone="warn">This lowers the security of your account.</Alert>
          <Field label="Password">
            <Input type="password" value={disableForm.password} onChange={(e) => setDisableForm({ ...disableForm, password: e.target.value })} />
          </Field>
          <Field label="Authenticator code">
            <Input value={disableForm.code} onChange={(e) => setDisableForm({ ...disableForm, code: e.target.value.replace(/\D/g, '') })} maxLength={6} />
          </Field>
          <Button variant="danger" className="w-full" onClick={disableTwoFa} loading={busy === '2fa-disable'}>Disable</Button>
        </div>
      </Modal>
    </div>
  );
}
