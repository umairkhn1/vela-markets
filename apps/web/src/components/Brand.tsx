import Link from 'next/link';

/**
 * Wordmark: a printed serif "Vela" with a hairline rule and small-caps
 * "Markets" — closer to a masthead than a startup logo.
 */
export function Brand({ size = 'md', href = '/' }: { size?: 'sm' | 'md' | 'lg'; href?: string }) {
  const text = { sm: 'text-[17px]', md: 'text-[19px]', lg: 'text-[23px]' }[size];
  const sub = { sm: 'text-[8.5px]', md: 'text-[9px]', lg: 'text-[10px]' }[size];
  return (
    <Link href={href} className="group inline-flex items-baseline gap-2">
      <span className={`font-display font-semibold leading-none tracking-[-0.02em] ${text}`}>Vela</span>
      <span className={`label ${sub} text-ink-faint transition-colors group-hover:text-ink-soft`}>Markets</span>
    </Link>
  );
}
