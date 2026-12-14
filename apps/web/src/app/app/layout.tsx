import { AuthProvider } from '@/lib/auth';
import { ModeProvider } from '@/lib/mode';
import { AppShell } from '@/components/AppShell';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider redirectTo="/login">
      <ModeProvider>
        <AppShell>{children}</AppShell>
      </ModeProvider>
    </AuthProvider>
  );
}
