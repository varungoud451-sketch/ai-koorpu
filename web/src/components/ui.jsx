// Shared building blocks for the AI Koorpu design system.

export const ICON = { size: 18, strokeWidth: 1.5 };

export function Button({ variant = 'primary', size = 'md', className = '', children, ...props }) {
  const sizes = {
    sm: 'h-9 px-3.5 text-[13px] rounded-[10px] gap-1.5',
    md: 'h-11 px-5 text-[14px] rounded-[12px] gap-2',
    lg: 'h-14 px-7 text-[16px] rounded-[14px] gap-2.5',
  };
  return (
    <button className={`btn-${variant} inline-flex items-center justify-center font-medium whitespace-nowrap ${sizes[size]} ${className}`} {...props}>
      {children}
    </button>
  );
}

export function Card({ as: Tag = 'section', className = '', children, ...props }) {
  return (
    <Tag className={`rounded-[20px] border border-line bg-white shadow-[var(--shadow-card)] ${className}`} {...props}>
      {children}
    </Tag>
  );
}

/** Colour-coded label: blue = reference, orange = your footage. */
export function Label({ tone = 'blue', children, className = '' }) {
  const tones = {
    blue: 'bg-blue-tint text-blue',
    orange: 'bg-orange-tint text-orange-ink',
    neutral: 'bg-canvas text-muted border border-line',
  };
  const dot = { blue: 'bg-blue', orange: 'bg-orange', neutral: 'bg-faint' };
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-medium ${tones[tone]} ${className}`}>
      <span className={`size-1.5 rounded-full ${dot[tone]}`} aria-hidden="true" />
      {children}
    </span>
  );
}

export function ProgressBar({ value, tone = 'orange', label, className = '' }) {
  const fill = { orange: 'bg-orange', blue: 'bg-blue', both: 'bg-gradient-to-r from-blue to-orange' };
  return (
    <div
      className={`h-1.5 w-full overflow-hidden rounded-full bg-[#f1ede8] ${className}`}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value)}
    >
      <div className={`h-full rounded-full ${fill[tone]} transition-[width] duration-500 ease-out`} style={{ width: `${Math.max(2, value)}%` }} />
    </div>
  );
}

export function ProgressRing({ value, tone = 'blue', size = 56 }) {
  const r = (size - 6) / 2;
  const c = 2 * Math.PI * r;
  const color = tone === 'blue' ? '#2347FF' : '#FF6A2B';
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#F1EDE8" strokeWidth="4" />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={color}
        strokeWidth="4"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - value / 100)}
        style={{ transition: 'stroke-dashoffset 400ms cubic-bezier(.2,.8,.2,1)' }}
      />
    </svg>
  );
}

/** Animated success check in a coloured disc. */
export function SuccessCheck({ tone = 'blue', size = 28 }) {
  const bg = tone === 'blue' ? 'bg-blue' : 'bg-orange';
  return (
    <span className={`inline-flex shrink-0 animate-pop items-center justify-center rounded-full ${bg} text-white shadow-[var(--shadow-float)]`} style={{ width: size, height: size }}>
      <svg viewBox="0 0 24 24" width={size * 0.55} height={size * 0.55} className="check-draw" aria-hidden="true">
        <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

export function Notice({ notice, onDismiss }) {
  if (!notice) return null;
  const error = notice.tone === 'error';
  return (
    <div
      role={error ? 'alert' : 'status'}
      className={`animate-fade-in flex items-start gap-2.5 rounded-[12px] px-3.5 py-2.5 text-[13px] leading-relaxed ${
        error ? 'bg-danger-tint text-[#9b2417]' : 'bg-canvas text-muted'
      }`}
    >
      <span className={`mt-[7px] size-1.5 shrink-0 rounded-full ${error ? 'bg-danger' : 'bg-faint'}`} aria-hidden="true" />
      <p className="flex-1">{notice.text}</p>
      {onDismiss && (
        <button type="button" onClick={onDismiss} className="-my-0.5 rounded-md px-1 text-[12px] font-medium opacity-70 hover:opacity-100">
          Dismiss
        </button>
      )}
    </div>
  );
}
