import type { ReactNode } from 'react';
import { BRAND } from '../../shared/brand.ts';
import { useBranding } from '../lib/branding.ts';
import { LangSwitch } from './LangSwitch.tsx';
import { Mark } from './Mark.tsx';
import { LegalFooter } from './LegalFooter.tsx';
import { useText } from '../lang/index.ts';

export function AuthLayout({ children }: { children: ReactNode }) {
  const b = useBranding();
  const tx = useText();
  // Waits for the answer, so an organisation's sign-in page never flashes the product name first.
  const name = b ? (b.name ?? BRAND.name) : '';
  return (
    <div className="auth">
      <aside className="auth-aside">
        <div className="brand">
          <Mark />
          <span>{name}</span>
        </div>
        <p>{tx('auth.tagline')}</p>
      </aside>
      <main className="auth-main">
        <LangSwitch className="auth-lang" iconSize={18} />
        <div className="auth-card">{children}</div>
        <LegalFooter className="auth-legal" />
      </main>
    </div>
  );
}
