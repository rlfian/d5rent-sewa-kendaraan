import React from 'react';

// Deterministic matrix SVG representing the booking QR code without external network dependency
export default function QrCodeSvg({ value, size = 104 }) {
  const str = String(value || 'DRIVEFIVE');
  const grid = 15;
  const cells = [];

  const isFinder = (r, c) =>
    (r < 5 && c < 5) ||
    (r < 5 && c >= grid - 5) ||
    (r >= grid - 5 && c < 5);

  const finderFilled = (r, c, top, left) => {
    const lr = r - top;
    const lc = c - left;
    return lr === 0 || lr === 4 || lc === 0 || lc === 4 || (lr === 2 && lc === 2);
  };

  for (let r = 0; r < grid; r++) {
    for (let c = 0; c < grid; c++) {
      let on = false;
      if (r < 5 && c < 5) on = finderFilled(r, c, 0, 0);
      else if (r < 5 && c >= grid - 5) on = finderFilled(r, c, 0, grid - 5);
      else if (r >= grid - 5 && c < 5) on = finderFilled(r, c, grid - 5, 0);
      else if (!isFinder(r, c)) {
        const ch = str.charCodeAt((r * grid + c) % str.length);
        on = ((ch + r * 7 + c * 13) % 3) === 0;
      }
      if (on) cells.push(<rect key={`${r}-${c}`} x={c} y={r} width="1" height="1" fill="currentColor" />);
    }
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${grid} ${grid}`}
      role="img"
      aria-label={`Kode QR untuk ${str}`}
      style={{ backgroundColor: 'var(--color-card)', color: 'var(--color-foreground)', padding: '6px', borderRadius: '8px', border: '1px solid var(--color-border)' }}
    >
      {cells}
    </svg>
  );
}
