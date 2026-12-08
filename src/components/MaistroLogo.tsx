/** MAISTRO brand: helmet mark + "MAISTRO / SMART WORK" wordmark. Pure SVG + text, no image request. */
type Props = {
  /** Mark height in px. */
  size?: number;
  showText?: boolean;
  className?: string;
};

export function MaistroMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <path d="M10 42a22 22 0 0 1 44 0z" fill="var(--m-accent)" />
      <rect x="28" y="21" width="8" height="21" rx="2" fill="#C97A28" />
      <rect x="4" y="42" width="56" height="8" rx="4" fill="var(--m-accent)" />
    </svg>
  );
}

export function MaistroLogo({ size = 28, showText = true, className = '' }: Props) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`} aria-label="MAISTRO Smart Work">
      <MaistroMark size={size} />
      {showText ? (
        <span className="flex flex-col leading-none text-left">
          <span
            className="font-extrabold tracking-wide"
            style={{ color: 'var(--m-text)', fontSize: Math.round(size * 0.62) }}
          >
            MAISTRO
          </span>
          <span
            className="font-semibold tracking-[0.18em] mt-0.5"
            style={{ color: 'var(--m-muted)', fontSize: Math.max(8, Math.round(size * 0.3)) }}
          >
            SMART WORK
          </span>
        </span>
      ) : null}
    </span>
  );
}
