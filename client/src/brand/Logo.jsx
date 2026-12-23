export function Wordmark({ main = '#14201B', ring = '#D9380F', className = '' }) {
  return (
    <svg
      role="img"
      aria-label="FOREmat"
      viewBox="0 0 582 100"
      xmlns="http://www.w3.org/2000/svg"
      className={`wordmark-svg ${className}`}
    >
      <g fill="none" stroke={main} strokeWidth="20">
        <path d="M10 100V10H62M10 52H54" />
        <path d="M190 100V10H218A24 24 0 0 1 218 58H190" />
        <path d="M326 10H274V90H326M274 50H320" />
        <path d="M352 100V28M352 60A22 22 0 0 1 396 60V100M396 60A22 22 0 0 1 440 60V100" />
        <circle cx="496" cy="64" r="26" />
        <path d="M522 28V100M556 8V76A14 14 0 0 0 570 90H582M540 38H582" />
      </g>
      <path d="M203 60H227L252 100H227Z" fill={main} />
      <circle cx="118" cy="50" r="40" fill="none" stroke={ring} strokeWidth="20" />
    </svg>
  );
}

export function FlagMark({ main = '#FFFFFF', className = '' }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 94 120" xmlns="http://www.w3.org/2000/svg" className={`flag-svg ${className}`}>
      <g fill={main}>
        <rect x="0" y="0" width="24" height="120" />
        <path d="M0 0L94 27L0 54Z" />
        <rect x="0" y="68" width="46" height="22" />
      </g>
    </svg>
  );
}
