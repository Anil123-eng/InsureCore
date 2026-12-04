import { AuthGate, Shell } from '@/components/shell';
import { Providers } from '@/components/providers';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Providers>
      <AuthGate>
        <Shell>{children}</Shell>
      </AuthGate>
    </Providers>
  );
}
