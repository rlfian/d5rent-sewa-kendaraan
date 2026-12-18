// DriveFive logo: a "5" whose lower bowl is drawn as a road with a dashed centre line.
// Same geometry as public/logo-mark.svg and public/favicon.svg; keep them in sync.
const FIVE = 'M41 13.5H24.5L22.5 29C33 24 44.5 28.5 44.5 38C44.5 48 32.5 52 21 46.5';
const ROAD = 'M22.5 29C33 24 44.5 28.5 44.5 38C44.5 48 32.5 52 21 46.5';

export function BrandMark({ size = 36, className = '', title }) {
  return (
    <svg
      className={`brand-logo-mark ${className}`.trim()}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : 'true'}
      aria-label={title}
      focusable="false"
    >
      <rect width="64" height="64" rx="16" fill="#1CD67B" />
      <path d={FIVE} fill="none" stroke="#0A101D" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
      <path d={ROAD} fill="none" stroke="#FFFFFF" strokeWidth="1.8" strokeDasharray="3.2 3.2" strokeLinecap="round" />
    </svg>
  );
}

// Wordmark "Drive" + "Five"; the second word takes the accent colour of the surface it sits on.
export function BrandLogo({ name = 'DriveFive', size = 36, as: Tag = 'span', className = '' }) {
  const isDefault = name === 'DriveFive';
  return (
    <Tag className={`brand-logo ${className}`.trim()}>
      <BrandMark size={size} />
      <span className="brand-logo-text">
        {isDefault ? (
          <>
            Drive<span className="brand-logo-accent">Five</span>
          </>
        ) : (
          name
        )}
      </span>
    </Tag>
  );
}
