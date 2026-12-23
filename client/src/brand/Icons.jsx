function Icon({ children, size = 22 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

export function IconScorecard() {
  return (
    <Icon>
      <rect x="5" y="3" width="14" height="18" rx="2" />
      <path d="M8 8h8M8 12h8M8 16h5" />
    </Icon>
  );
}

export function IconLeaderboard() {
  return (
    <Icon>
      <path d="M5 19V10M12 19V5M19 19v-7" />
    </Icon>
  );
}

export function IconGroups() {
  return (
    <Icon>
      <circle cx="9" cy="8" r="3" />
      <circle cx="16" cy="9" r="2.5" />
      <path d="M3.5 19c.6-3 2.8-4.5 5.5-4.5S14 16 14.5 19" />
      <path d="M14 14.8c1.8.2 3.4 1.4 4 4.2" />
    </Icon>
  );
}

export function IconHandicaps() {
  return (
    <Icon>
      <path d="M4 19V5h16v14H4z" />
      <path d="M8 9h8M8 13h5" />
    </Icon>
  );
}

export function IconOrganiser() {
  return (
    <Icon>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" />
    </Icon>
  );
}

export function IconLock() {
  return (
    <Icon size={16}>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </Icon>
  );
}

export function IconMinus() {
  return (
    <Icon size={22}>
      <path d="M6 12h12" />
    </Icon>
  );
}

export function IconPlus() {
  return (
    <Icon size={22}>
      <path d="M12 6v12M6 12h12" />
    </Icon>
  );
}

export function IconHome() {
  return (
    <Icon>
      <path d="M4 11.5 12 4l8 7.5" />
      <path d="M7 10.5V20h10v-9.5" />
    </Icon>
  );
}
