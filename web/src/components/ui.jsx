// Small shared building blocks.

export function Button({ variant = 'primary', className = '', children, ...props }) {
  const base =
    'inline-flex items-center justify-center gap-2 rounded-[10px] px-4 h-10 text-[14px] font-medium transition-colors duration-150 disabled:cursor-not-allowed';
  const styles = {
    primary: 'bg-accent text-white hover:bg-[#244ae0] disabled:bg-line disabled:text-faint',
    secondary: 'border border-line bg-white text-ink hover:bg-subtle disabled:text-faint disabled:hover:bg-white',
    ghost: 'text-muted hover:text-ink hover:bg-subtle',
  };
  return (
    <button className={`${base} ${styles[variant]} ${className}`} {...props}>
      {children}
    </button>
  );
}

export function Card({ className = '', children, ...props }) {
  return (
    <section className={`rounded-card border border-line bg-white ${className}`} {...props}>
      {children}
    </section>
  );
}

export function ProgressBar({ value, label, className = '' }) {
  return (
    <div
      className={`h-1 w-full overflow-hidden rounded-full bg-line ${className}`}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value)}
    >
      <div className="h-full rounded-full bg-accent transition-[width] duration-500 ease-out" style={{ width: `${value}%` }} />
    </div>
  );
}

export function Tag({ children, className = '' }) {
  return (
    <span className={`inline-flex items-center rounded-md border border-line px-1.5 py-0.5 text-[11px] font-medium text-muted ${className}`}>
      {children}
    </span>
  );
}

export const ICON = { size: 16, strokeWidth: 1.5 };
