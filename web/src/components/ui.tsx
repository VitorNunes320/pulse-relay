import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';
import { cx } from '../lib/cx';

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="shrink-0">
      <rect width="32" height="32" rx="7" fill="currentColor" />
      <circle cx="9" cy="16" r="3.5" fill="#fff" />
      <path d="M14.5 16h3" stroke="var(--color-signal)" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="23" cy="16" r="3" fill="none" stroke="#fff" strokeWidth="2" />
    </svg>
  );
}

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

const buttonStyles: Record<ButtonVariant, string> = {
  primary: 'bg-ink text-white hover:bg-ink-soft',
  secondary: 'bg-surface text-ink border border-line hover:border-subtle',
  ghost: 'text-muted hover:text-ink hover:bg-black/5',
  danger: 'text-rose-700 hover:text-rose-900 hover:bg-rose-50',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: 'sm' | 'md' }) {
  return (
    <button
      type="button"
      {...props}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 font-medium rounded-md transition-colors disabled:opacity-50 shrink-0',
        size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3.5 py-2 text-sm',
        buttonStyles[variant],
        className
      )}
    />
  );
}

const controlBase =
  'w-full px-3 py-2 text-sm bg-surface border border-line rounded-md text-ink placeholder:text-subtle disabled:bg-rail disabled:text-subtle';

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx(controlBase, className)} />;
}

export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cx(controlBase, className)} />;
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cx(controlBase, className)} />;
}

export function Field({
  label,
  hint,
  htmlFor,
  children,
  className,
}: {
  label: string;
  hint?: ReactNode;
  htmlFor?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="block text-xs font-medium text-muted mb-1.5">
        {label}
      </label>
      {children}
      {hint && <p className="text-xs text-subtle mt-1.5">{hint}</p>}
    </div>
  );
}

/** A titled block separated by a hairline, used instead of wrapping everything in cards. */
export function Section({
  title,
  aside,
  children,
  className,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={className}>
      <div className="flex items-baseline justify-between gap-3 border-b border-line pb-2 mb-4">
        <h2 className="text-sm font-semibold text-ink">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

const statusStyles: Record<string, { dot: string; label: string }> = {
  Delivered: { dot: 'bg-emerald-600', label: 'Delivered' },
  Queued: { dot: 'bg-sky-600', label: 'Queued' },
  Pending: { dot: 'bg-subtle', label: 'Pending' },
  Retrying: { dot: 'bg-amber-500', label: 'Retrying' },
  DeadLettered: { dot: 'bg-rose-600', label: 'Dead-lettered' },
};

export function StatusBadge({ status }: { status: string }) {
  const style = statusStyles[status] ?? statusStyles.Pending;
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-ink-soft whitespace-nowrap">
      <span className={cx('w-2 h-2 rounded-full', style.dot)} />
      {style.label}
    </span>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted py-6">{children}</p>;
}
