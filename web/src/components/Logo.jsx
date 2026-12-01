import { useId } from 'react';

/** Rounded square split diagonally: blue (reference) and orange (your footage), with a clean cut line. */
export function LogoMark({ size = 28, className = '' }) {
  const id = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" className={className} aria-hidden="true">
      <defs>
        <clipPath id={id}>
          <rect width="32" height="32" rx="9" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${id})`}>
        <path d="M0 0h32L0 32z" fill="#2347FF" />
        <path d="M32 0v32H0z" fill="#FF6A2B" />
        <path d="M27 5L5 27" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" />
      </g>
    </svg>
  );
}

export function Wordmark({ className = '' }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <LogoMark />
      <span className="font-display text-[18px] tracking-[-0.02em]">
        <span className="font-semibold text-muted">AI</span> <span className="font-bold text-ink">Koorpu</span>
      </span>
    </span>
  );
}
