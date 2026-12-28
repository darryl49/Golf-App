export const FORMAT_CARDS = [
  { id: 'stableford-singles', name: 'Singles Stableford', text: 'Singles Stableford, 95% handicap', desc: 'Each player scores their own Stableford points.' },
  { id: 'betterball', name: 'Fourball betterball', text: 'Fourball betterball Stableford, 85% handicap, best 1 counts', desc: 'Best Stableford score in the fourball counts.' },
  { id: 'pairs-betterball', name: 'Pairs betterball Stableford', text: 'Pairs betterball Stableford, 4BBB, A&B vs C&D, 85% handicap', desc: 'Pairs play their own ball; the better Stableford score counts on every hole.' },
  { id: 'best-two', name: 'Fourball best 2 Stableford', text: 'Fourball best 2 Stableford, 85% handicap, best two scores count', desc: 'Fourball team play; the best two Stableford scores count on every hole.' },
  { id: 'shambles', name: 'Fourball Shambles', text: '4-ball shambles, 85% handicap, 3 drives each, best 2 stableford count', desc: 'Pick a drive, then best two Stableford scores count.' },
  { id: 'shambles-par3', name: 'Shambles and par 3s', text: '4-ball shambles, 85% handicap, 3 drives each, best 2 stableford count, all 4 on par 3s', desc: 'Best two count, and all four count on par 3s.' },
  { id: 'vegas', name: 'Vegas pairs', text: 'Vegas pairs, A&B vs C&D, birdie flip, lowest total wins', desc: 'A and B versus C and D. Lowest total wins.' },
  { id: 'scramble', name: 'Texas Scramble', text: 'Texas scramble 4-ball, 25/20/15/10 team handicap, 3 drives each', desc: 'One team ball, with a shared team handicap.' },
  { id: 'waltz', name: 'Waltz 1-2-3', text: 'Waltz cha-cha-cha 1-2-3, 4-ball Stableford, 85% handicap', desc: 'One, then two, then three scores count.' },
  { id: 'yellow-ball', name: 'Yellow ball', text: 'Yellow ball, rotating player counts double Stableford plus best 1 other', desc: 'The Yellow ball score counts double each hole.' },
  { id: 'multiplier', name: 'Multiplier', text: 'Multiplier, multiply best 2 Stableford scores on each hole', desc: 'Best two Stableford scores are multiplied.' },
  { id: 'sixes', name: 'Sixes', text: '6-6-6 sixes, rotating pairs every 6 holes', desc: 'Pairs change every six holes.' },
  { id: 'medal', name: 'Strokeplay', text: 'Strokeplay medal, 95% handicap, lowest net wins', desc: 'Lowest net score wins.' },
];

export const ALLOWANCE_PRESETS = [100, 95, 90, 85, 80, 75];
export const DRIVE_PRESETS = [0, 2, 3, 4, 5];
export const DEFAULT_COURSE_ID = 'secret-valley';
export const CYPRUS_COURSE_IDS = ['secret-valley', 'elea-estate', 'aphrodite-hills', 'minthis'];

export function clampAllowanceValue(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

export function clampDriveValue(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(18, Math.round(n)));
}

export function needsDriveControl(format) {
  return format?.family === 'shambles' || format?.family === 'scramble';
}

export function syncFormatText(text, { allowance, minDrives, scrambleUseTeamSplit, family }) {
  let next = String(text || '').trim();
  if (family === 'scramble' && scrambleUseTeamSplit) {
    next = next.replace(/,?\s*\d{1,3}\s*%\s*(handicap)?/gi, '');
    if (!/25\s*\/\s*20\s*\/\s*15\s*\/\s*10/.test(next) && !/35\s*\/\s*15/.test(next) && !/30\s*\/\s*20\s*\/\s*10/.test(next)) {
      next = `${next.replace(/[,\s]+$/, '')}, 25/20/15/10 team handicap`;
    }
  } else if (allowance != null) {
    if (/\d{1,3}\s*%/.test(next)) next = next.replace(/\d{1,3}\s*%/, `${allowance}%`);
    else next = `${next.replace(/[,\s]+$/, '')}, ${allowance}% handicap`;
  }

  if (family === 'shambles' || family === 'scramble') {
    if (Number(minDrives) === 0) {
      if (/\d+\s*drives?( each)?/i.test(next)) next = next.replace(/\d+\s*drives?( each)?/i, 'no minimum drives');
      else if (!/no minimum drives/i.test(next)) next = `${next.replace(/[,\s]+$/, '')}, no minimum drives`;
    } else if (minDrives != null) {
      if (/\d+\s*drives?/i.test(next)) next = next.replace(/\d+\s*drives?/i, `${minDrives} drives`);
      else if (/no minimum drives/i.test(next)) next = next.replace(/no minimum drives/i, `${minDrives} drives each`);
      else next = `${next.replace(/[,\s]+$/, '')}, ${minDrives} drives each`;
    }
  }

  return next.replace(/\s+,/g, ',').replace(/,{2,}/g, ',').replace(/^,\s*/, '').trim();
}

export function formatPayload({ text, preview, allowance, minDrives, scrambleUseTeamSplit }) {
  return {
    text,
    formatText: text,
    handicapAllowance: preview?.family === 'scramble' && scrambleUseTeamSplit ? 100 : allowance,
    minDrivesPerPlayer: needsDriveControl(preview) ? minDrives : 0,
    scrambleUseTeamSplit: preview?.family === 'scramble' ? scrambleUseTeamSplit : false,
  };
}

export function roundSetupSnapshot(data) {
  if (!data?.round) return null;
  return {
    courseId: data.round.courseId,
    teeId: data.round.teeId,
    formatText: data.round.formatText || '',
    allowance: data.round.format?.allowancePercent ?? data.round.handicapAllowance ?? 95,
    minDrives: data.round.format?.minDrives ?? data.round.minDrivesPerPlayer ?? 0,
    scrambleUseTeamSplit: data.round.format?.family === 'scramble'
      ? data.round.format.scrambleUseTeamSplit !== false
      : true,
    blackoutAfterHole: data.event?.blackoutAfterHole ?? 'off',
  };
}

export function setupIsDirty(draft, snapshot) {
  if (!draft || !snapshot) return false;
  return (
    draft.courseId !== snapshot.courseId
    || draft.teeId !== snapshot.teeId
    || String(draft.formatText || '') !== String(snapshot.formatText || '')
    || Number(draft.allowance) !== Number(snapshot.allowance)
    || Number(draft.minDrives) !== Number(snapshot.minDrives)
    || Boolean(draft.scrambleUseTeamSplit) !== Boolean(snapshot.scrambleUseTeamSplit)
    || String(draft.blackoutAfterHole ?? 'off') !== String(snapshot.blackoutAfterHole ?? 'off')
  );
}
