function markFor(score, par) {
  if (score == null || par == null) return 'empty';
  const diff = Number(score) - Number(par);
  if (diff <= -2) return 'eagle';
  if (diff === -1) return 'birdie';
  if (diff === 0) return 'par';
  if (diff === 1) return 'bogey';
  return 'double';
}

export default function ScoreSymbol({ score, par, size = 64, tone = 'light' }) {
  const kind = markFor(score, par);
  const stroke = Math.max(3, size * 0.05);
  const circle = tone === 'dark' ? '#FF7A52' : '#D9380F';
  const square = tone === 'dark' ? '#B9C9BD' : '#14201B';
  const ink = tone === 'dark' ? '#FFFFFF' : '#14201B';
  const inset = stroke + 2;
  const inner = size - inset * 2;

  return (
    <span
      className="score-symbol"
      style={{ width: size, height: size }}
      aria-label={score == null ? 'No score' : `Score ${score}`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        {kind === 'eagle' && (
          <>
            <circle cx={size / 2} cy={size / 2} r={(size - stroke) / 2} fill="none" stroke={circle} strokeWidth={stroke} />
            <circle cx={size / 2} cy={size / 2} r={(size - stroke) / 2 - stroke - 2} fill="none" stroke={circle} strokeWidth={stroke} />
          </>
        )}
        {kind === 'birdie' && (
          <circle cx={size / 2} cy={size / 2} r={(size - stroke) / 2} fill="none" stroke={circle} strokeWidth={stroke} />
        )}
        {kind === 'bogey' && (
          <rect x={stroke / 2} y={stroke / 2} width={size - stroke} height={size - stroke} rx="4" fill="none" stroke={square} strokeWidth={stroke} />
        )}
        {kind === 'double' && (
          <>
            <rect x={stroke / 2} y={stroke / 2} width={size - stroke} height={size - stroke} rx="4" fill="none" stroke={square} strokeWidth={stroke} />
            <rect
              x={inset}
              y={inset}
              width={inner}
              height={inner}
              rx="4"
              fill="none"
              stroke={square}
              strokeWidth={stroke}
            />
          </>
        )}
      </svg>
      <span className="score-symbol-num" style={{ color: ink, fontSize: size * 0.42 }}>
        {score == null ? '–' : score}
      </span>
    </span>
  );
}
