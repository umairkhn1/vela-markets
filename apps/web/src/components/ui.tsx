'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';

export function cx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(' ');
}

/* ------------------------------------------------------------------ button */

type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'subtle' | 'ghost' | 'up' | 'down' | 'danger' | 'link';
type ButtonSize = 'sm' | 'md' | 'lg';

const BUTTON_BASE =
  'inline-flex items-center justify-center gap-1.5 border font-medium transition-[background,color,transform] duration-150 ' +
  'disabled:cursor-not-allowed disabled:opacity-45 disabled:translate-y-0 select-none';

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-ink text-cream border-ink hover:bg-[#2a251d] active:translate-y-px',
  secondary: 'bg-card text-ink border-rule hover:border-ink hover:bg-sand active:translate-y-px',
  outline: 'bg-transparent text-ink border-rule hover:border-ink hover:bg-sand active:translate-y-px',
  subtle: 'bg-sand text-ink-soft border-rule hover:text-ink hover:border-ink active:translate-y-px',
  ghost: 'bg-transparent text-ink-soft border-transparent hover:bg-sand hover:text-ink',
  up: 'bg-up text-cream border-up hover:bg-[#185c41] active:translate-y-px',
  down: 'bg-down text-cream border-down hover:bg-[#93351f] active:translate-y-px',
  danger: 'bg-card text-down border-down/40 hover:bg-down-soft hover:border-down',
  link: 'bg-transparent text-accent border-transparent hover:underline underline-offset-2 px-0',
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: 'h-7 px-2.5 text-[11.5px] tracking-wide rounded-[2px]',
  md: 'h-9 px-3.5 text-[12.5px] tracking-wide rounded-[2px]',
  lg: 'h-11 px-5 text-[13px] tracking-wide rounded-[2px]',
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  className,
  children,
  disabled,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize; loading?: boolean }) {
  return (
    <button
      {...props}
      disabled={disabled || loading}
      className={cx(
        BUTTON_BASE,
        BUTTON_VARIANTS[variant],
        BUTTON_SIZES[size],
        variant === 'link' && 'h-auto p-0',
        className,
      )}
    >
      {loading && <Spinner className="h-3 w-3" />}
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------ loader */

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      className={cx('inline-block h-3.5 w-3.5 animate-spin rounded-full border border-current border-t-transparent', className)}
      aria-label="Loading"
    />
  );
}

/* -------------------------------------------------------------------- card */

export function Card({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div {...props} className={cx('bg-card border border-rule', className)}>
      {children}
    </div>
  );
}

export function SectionTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between border-b border-rule px-4 py-3">
      <h2 className="label label-ink">{children}</h2>
      {action}
    </div>
  );
}

/* ------------------------------------------------------------------- badge */

type Tone = 'neutral' | 'up' | 'down' | 'warn' | 'ink' | 'gold' | 'brand' | 'demo' | 'info';

const TONES: Record<Tone, string> = {
  neutral: 'bg-sand text-ink-soft border-rule',
  up: 'bg-up-soft text-up border-up/25',
  down: 'bg-down-soft text-down border-down/25',
  warn: 'bg-[#f8f0da] text-gold border-gold/30',
  ink: 'bg-ink text-cream border-ink',
  gold: 'bg-[#f7f1de] text-gold border-gold/35',
  brand: 'bg-sand text-accent border-accent/30',
  demo: 'bg-[#f7f1de] text-gold border-gold/35',
  info: 'bg-sand text-ink-soft border-rule',
};

export function Badge({
  tone = 'neutral',
  className,
  children,
}: {
  tone?: Tone;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 border px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.12em] leading-4',
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/* -------------------------------------------------------------- status badge */

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, Tone> = {
    WON: 'up',
    LOST: 'down',
    VOID: 'neutral',
    OPEN: 'ink',
    CONFIRMED: 'up',
    PENDING: 'warn',
    FAILED: 'down',
    EXPIRED: 'neutral',
    APPROVED: 'up',
    REJECTED: 'down',
    REQUESTED: 'warn',
    UNDER_REVIEW: 'warn',
    PAID: 'up',
    CANCELLED: 'neutral',
    ACTIVE: 'up',
    SUSPENDED: 'down',
  };
  return <Badge tone={map[status] ?? 'neutral'}>{status.toLowerCase().replace(/_/g, ' ')}</Badge>;
}

/* ------------------------------------------------------------------- forms */

export function Field({
  label,
  hint,
  error,
  children,
  className,
}: {
  label?: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={cx('block', className)}>
      {label && <span className="label mb-1.5 block">{label}</span>}
      {children}
      {hint && !error && <span className="mt-1.5 block text-[11px] leading-snug text-ink-faint">{hint}</span>}
      {error && <span className="mt-1.5 block text-[11px] leading-snug text-down">{error}</span>}
    </label>
  );
}

export const inputClass =
  'w-full border border-rule bg-card px-3 py-2 text-[13px] text-ink placeholder:text-ink-faint/70 ' +
  'rounded-[2px] transition-colors hover:border-[#c9bda8] focus:border-ink focus:outline-none focus:ring-0 ' +
  'disabled:bg-sand disabled:text-ink-faint';

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx(inputClass, props.className)} />;
}

export function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className={cx(inputClass, 'cursor-pointer appearance-none bg-[length:9px] pr-8', props.className)}
      style={{
        backgroundImage:
          "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'><path d='M1 1l4 4 4-4' fill='none' stroke='%2317140f' stroke-width='1.2'/></svg>\")",
        backgroundRepeat: 'no-repeat',
        backgroundPosition: 'right 10px center',
        ...props.style,
      }}
    />
  );
}

export function Alert({
  tone = 'neutral',
  title,
  children,
  action,
}: {
  tone?: 'neutral' | 'up' | 'down' | 'warn' | 'success' | 'error' | 'info';
  title?: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  const map = {
    neutral: 'border-rule bg-sand/60 text-ink-soft',
    up: 'border-up/25 bg-up-soft text-up',
    down: 'border-down/25 bg-down-soft text-down',
    warn: 'border-gold/35 bg-[#f8f1dc] text-[#7a611f]',
    success: 'border-up/25 bg-up-soft text-up',
    error: 'border-down/25 bg-down-soft text-down',
    info: 'border-rule bg-sand/60 text-ink-soft',
  } as const;
  return (
    <div className={cx('flex items-start justify-between gap-3 border px-3 py-2.5 text-[12px] leading-relaxed', map[tone])}>
      <div>
        {title && <div className="mb-0.5 font-medium">{title}</div>}
        {children}
      </div>
      {action}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="px-4 py-10 text-center">
      <p className="text-[12.5px] font-medium text-ink-soft">{title}</p>
      {children && <p className="mx-auto mt-1.5 max-w-[36ch] text-[11.5px] leading-relaxed text-ink-faint">{children}</p>}
    </div>
  );
}

/* ------------------------------------------------------------------ toasts */

type ToastTone = 'neutral' | 'up' | 'down' | 'success' | 'error';
type Toast = { id: number; msg: string; tone: 'neutral' | 'up' | 'down' };
const ToastCtx = createContext<{ push: (msg: string, tone?: ToastTone) => void }>({ push: () => {} });

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((msg: string, tone: ToastTone = 'neutral') => {
    const id = Date.now() + Math.random();
    const resolved: Toast['tone'] = tone === 'success' ? 'up' : tone === 'error' ? 'down' : tone;
    setItems((prev) => [...prev, { id, msg, tone: resolved }]);
    setTimeout(() => setItems((prev) => prev.filter((t) => t.id !== id)), 4200);
  }, []);
  return (
    <ToastCtx.Provider value={{ push }}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[80] flex w-[320px] flex-col gap-2">
        {items.map((t) => (
          <div
            key={t.id}
            className={cx(
              'rise pointer-events-auto border px-3.5 py-2.5 text-[12px] leading-snug shadow-[2px_2px_0_0_rgba(23,20,15,0.12)]',
              t.tone === 'up' && 'border-up/30 bg-up-soft text-up',
              t.tone === 'down' && 'border-down/30 bg-down-soft text-down',
              t.tone === 'neutral' && 'border-ink bg-card text-ink',
            )}
          >
            {t.msg}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);

/* ------------------------------------------------------------------- modal */

export function Modal({
  open,
  onClose,
  title,
  children,
  width = 460,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  width?: number;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-[#17140f]/35 backdrop-blur-[1px]" onClick={onClose} />
      <div
        className="rise relative w-full border border-ink bg-card shadow-[3px_3px_0_0_rgba(23,20,15,0.2)]"
        style={{ maxWidth: width }}
      >
        <div className="flex items-center justify-between border-b border-rule px-4 py-3">
          <h3 className="text-[14px] font-semibold tracking-tight">{title}</h3>
          <button onClick={onClose} className="text-ink-faint hover:text-ink" aria-label="Close">
            ✕
          </button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------- stat */

export function Stat({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  tone?: 'up' | 'down';
}) {
  return (
    <div className="px-4 py-3.5">
      <div className="label mb-2">{label}</div>
      <div
        className={cx(
          'num text-[21px] font-medium leading-none tracking-tight',
          tone === 'up' && 'text-up',
          tone === 'down' && 'text-down',
          !tone && 'text-ink',
        )}
      >
        {value}
      </div>
      {sub && <div className="mt-2 text-[11px] leading-snug text-ink-faint">{sub}</div>}
    </div>
  );
}

/* --------------------------------------------------------------- segmented */

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  size = 'md',
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  options: Array<{ value: T; label: React.ReactNode }>;
  size?: 'sm' | 'md';
  className?: string;
}) {
  return (
    <div className={cx('inline-flex border border-rule bg-sand/50 p-0.5', className)}>
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            'border transition-colors',
            size === 'sm' ? 'px-2 py-1 text-[11px]' : 'px-3 py-1.5 text-[12px]',
            value === o.value
              ? 'border-ink bg-card text-ink shadow-[1px_1px_0_0_rgba(23,20,15,0.12)]'
              : 'border-transparent text-ink-faint hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
