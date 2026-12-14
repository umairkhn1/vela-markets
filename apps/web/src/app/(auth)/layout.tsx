import Link from 'next/link';
import { Brand } from '@/components/Brand';

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen bg-paper lg:grid-cols-[1fr_0.92fr]">
      {/* editorial side */}
      <div className="relative hidden flex-col justify-between border-r border-rule bg-card p-10 lg:flex">
        <Brand size="lg" />

        <div className="max-w-[42ch]">
          <p className="label mb-5">Dual-mode trading desk</p>
          <h2 className="font-display text-[34px] leading-[1.1] tracking-[-0.02em]">
            Every trade leaves a paper trail.
          </h2>
          <p className="mt-4 text-[13px] leading-relaxed text-ink-soft">
            Prices are stamped by the feed, settlements are stamped by the engine, and balances are reconciled
            against an append-only ledger. If a number is on screen, it can be traced.
          </p>

          <dl className="mt-8 divide-y divide-rule-soft border-y border-rule">
            {[
              ['Demo desk', 'Funded on signup, never withdrawable'],
              ['Real money', 'Hard-disabled until licensed'],
              ['Payout rate', 'Frozen when the trade opens'],
            ].map(([k, v]) => (
              <div key={k} className="flex items-baseline justify-between gap-4 py-3">
                <dt className="label">{k}</dt>
                <dd className="text-right text-[12px] text-ink-soft">{v}</dd>
              </div>
            ))}
          </dl>
        </div>

        <p className="max-w-[52ch] text-[10.5px] leading-relaxed text-ink-faint">
          Fixed-time options are restricted or prohibited for retail customers in several jurisdictions. This
          deployment runs the demo desk only. Trading involves risk.
        </p>
      </div>

      {/* form side */}
      <div className="flex min-h-screen flex-col">
        <div className="flex h-16 items-center justify-between border-b border-rule px-5">
          <span className="lg:hidden">
            <Brand />
          </span>
          <span className="hidden lg:block" />
          <Link href="/" className="text-[12px] text-ink-soft transition-colors hover:text-ink">
            ← Back to site
          </Link>
        </div>
        <div className="flex flex-1 items-center justify-center px-5 py-10">
          <div className="w-full max-w-[392px]">{children}</div>
        </div>
      </div>
    </div>
  );
}
