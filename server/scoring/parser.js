import { recommendedAllowance, scrambleAllowancesForSize } from './handicap.js';

export const QUICK_FORMATS = [
  {
    id: 'stableford-singles',
    label: 'Singles Stableford',
    text: 'Singles Stableford, 95% handicap',
  },
  {
    id: 'betterball',
    label: 'Fourball Betterball',
    text: 'Fourball betterball Stableford, 85% handicap, best 1 counts',
  },
  {
    id: 'pairs-betterball',
    label: 'Pairs betterball Stableford',
    text: 'Pairs betterball Stableford, 4BBB, A&B vs C&D, 85% handicap',
  },
  {
    id: 'best-two',
    label: 'Fourball best 2 Stableford',
    text: 'Fourball best 2 Stableford, 85% handicap, best two scores count',
  },
  {
    id: 'shambles',
    label: '4-ball Shambles',
    text: '4-ball shambles, 85% handicap, 3 drives each, best 2 stableford count',
  },
  {
    id: 'shambles-par3',
    label: 'Shambles + Par 3s',
    text: '4-ball shambles, 85% handicap, 3 drives each, best 2 stableford count, all 4 on par 3s',
  },
  {
    id: 'vegas',
    label: 'Vegas Pairs',
    text: 'Vegas pairs, A&B vs C&D, birdie flip, lowest total wins',
  },
  {
    id: 'scramble',
    label: 'Texas Scramble',
    text: 'Texas scramble 4-ball, 25/20/15/10 team handicap, 3 drives each',
  },
  {
    id: 'waltz',
    label: 'Waltz 1-2-3',
    text: 'Waltz cha-cha-cha 1-2-3, 4-ball Stableford, 85% handicap',
  },
  {
    id: 'yellow-ball',
    label: 'Yellow Ball',
    text: 'Yellow ball, rotating player counts double Stableford plus best 1 other',
  },
  {
    id: 'multiplier',
    label: 'Multiplier',
    text: 'Multiplier, multiply best 2 Stableford scores on each hole',
  },
  {
    id: 'sixes',
    label: '6-6-6 Sixes',
    text: '6-6-6 sixes, rotating pairs every 6 holes',
  },
  {
    id: 'medal',
    label: 'Strokeplay / Medal',
    text: 'Strokeplay medal, 95% handicap, lowest net wins',
  },
];

function detectPairsBetterball(text) {
  return /\b4bbb\b/.test(text)
    || /\bpairs?\s+better\s*ball\b/.test(text)
    || /\bbetter\s*ball\s+pairs?\b/.test(text)
    || /\bpairs?\s+betterball\b/.test(text)
    || /\bbetterball\s+pairs?\b/.test(text);
}

function detectBestTwo(text) {
  return /\bbest\s*(2|two)\s*of\s*(4|four)\b/.test(text)
    || /\b(fourball|4[-\s]?ball)\s+best\s*(2|two)\b/.test(text)
    || /\bteam\s+of\s+(4|four)\s+best\s*(2|two)\b/.test(text)
    || /\bbest\s*(2|two)\s+(stableford|scores?)\b/.test(text);
}

function detectFamily(text) {
  if (/\bvegas\b/.test(text)) return 'vegas';
  if (/\b(texas\s+)?scramble\b/.test(text)) return 'scramble';
  if (/\bshambles\b/.test(text)) return 'shambles';
  if (/\b(waltz|cha[-\s]?cha([-\s]?cha)?)\b/.test(text)) return 'waltz';
  if (/\byellow\s*ball\b/.test(text)) return 'yellow_ball';
  if (/\bmultiplier\b/.test(text) || /\bmultiply\b/.test(text)) return 'multiplier';
  if (/\b(6\s*[-–]\s*6\s*[-–]\s*6|sixes)\b/.test(text)) return 'sixes';
  if (/\b(stroke\s*play|strokeplay|medal)\b/.test(text)) return 'strokeplay';
  if (detectPairsBetterball(text)) return 'pairs_betterball';
  if (detectBestTwo(text)) return 'best_two';
  if (/\b(better\s*ball|betterball|fourball|4[-\s]?ball)\b/.test(text)) return 'stableford';
  if (/\bstableford\b/.test(text)) return 'stableford';
  return 'stableford';
}

function detectCompetition(text, family) {
  if (family === 'vegas' || family === 'sixes' || family === 'pairs_betterball') return 'pairs';
  if (family === 'best_two') return 'team';
  if (/\bsingles?\b/.test(text) && !/\b(2[-\s]?ball|4[-\s]?ball|fourball|pairs?|doubles)\b/.test(text)) {
    return 'singles';
  }
  if (/\b(pairs?|doubles|2[-\s]?ball)\b/.test(text) && !/\b(4[-\s]?ball|fourball)\b/.test(text)) {
    return 'pairs';
  }
  if (family === 'scramble' || family === 'shambles' || family === 'waltz' || family === 'yellow_ball' || family === 'multiplier') {
    if (/\b(2[-\s]?ball|pairs?|doubles)\b/.test(text)) return 'pairs';
    return 'team';
  }
  if (/\b(4[-\s]?ball|fourball|better\s*ball|betterball)\b/.test(text)) return 'team';
  if (family === 'strokeplay' || family === 'stableford') {
    if (/\b(pairs?|doubles)\b/.test(text)) return 'pairs';
    if (/\b(4[-\s]?ball|fourball|team)\b/.test(text)) return 'team';
    return 'singles';
  }
  return 'team';
}

function detectAllowance(text, family, competition) {
  const pct = text.match(/(\d{1,3})\s*%/);
  if (pct) return clampAllowance(Number(pct[1]));
  if (family === 'scramble') return 100;
  if (competition === 'singles') return 95;
  return 85;
}

function detectBestN(text, family, competition) {
  const best = text.match(/best\s+(\d)/);
  if (best) return Number(best[1]);
  const bestWord = text.match(/best\s+(one|two|three|four)\b/);
  if (bestWord) return { one: 1, two: 2, three: 3, four: 4 }[bestWord[1]];
  const allCount = /\ball\s*(4|four|2|two)?\s*(scores?\s*)?(count|counting)\b/.test(text)
    || /\b(\d)\s*scores?\s*count/.test(text);
  if (/\ball\s*4\b/.test(text) && !/\bpar\s*3/.test(text)) return 4;
  if (family === 'shambles' || family === 'best_two') return 2;
  if (family === 'yellow_ball') return 1;
  if (family === 'multiplier') return 2;
  if (family === 'waltz') return 1;
  if (family === 'pairs_betterball') return 1;
  if (competition === 'singles') return 1;
  if (competition === 'pairs') return 1;
  if (family === 'stableford' && competition === 'team') return 1;
  if (allCount) return 4;
  return 1;
}

function detectMinDrives(text, family) {
  if (/\b(no minimum drives|drives?\s+off|minimum drives?\s+off|0\s*drives?)\b/.test(text)) return 0;
  const drives = text.match(/(\d{1,2})\s*drives?/);
  if (drives) return clampMinDrives(Number(drives[1]));
  if (family === 'shambles' || family === 'scramble') return 3;
  return 0;
}

export function clampAllowance(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(100, Math.round(n)));
}

export function clampMinDrives(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(18, Math.round(n)));
}

function detectWaltzPattern(text) {
  if (/3\s*[-–\/]\s*2\s*[-–\/]\s*1/.test(text)) return [3, 2, 1];
  return [1, 2, 3];
}

function detectScrambleAllowances(text, teamSize) {
  const four = text.match(/25\s*[\/]\s*20\s*[\/]\s*15\s*[\/]\s*10/);
  if (four) return [25, 20, 15, 10];
  const two = text.match(/35\s*[\/]\s*15/);
  if (two) return [35, 15];
  const three = text.match(/30\s*[\/]\s*20\s*[\/]\s*10/);
  if (three) return [30, 20, 10];
  return scrambleAllowancesForSize(teamSize);
}

function detectPar3AllCount(text) {
  return /\ball\s*(4|four)?\s*(on\s*)?par\s*3/.test(text)
    || /\bpar\s*3s?\s*(all[-\s]?count|all\s*count|count\s*all)/.test(text)
    || /\bpar[-\s]?3\s*all[-\s]?count\b/.test(text);
}

function familyLabel(family) {
  return {
    stableford: 'Stableford',
    pairs_betterball: 'Pairs betterball Stableford',
    best_two: 'Fourball best 2 Stableford',
    shambles: 'Shambles',
    vegas: 'Vegas Pairs',
    scramble: 'Texas Scramble',
    waltz: 'Waltz / Cha-Cha-Cha',
    yellow_ball: 'Yellow Ball',
    multiplier: 'Multiplier',
    sixes: '6-6-6 Sixes',
    strokeplay: 'Strokeplay / Medal',
  }[family] || 'Stableford';
}

export function describeFormat(format) {
  const lines = [];
  const teamWord = format.competition === 'singles'
    ? 'Singles'
    : format.competition === 'pairs'
      ? `${format.teamSize}-ball pairs`
      : `${format.teamSize}-ball teams`;

  lines.push(`${familyLabel(format.family)} · ${teamWord}`);

  if (format.family === 'vegas') {
    lines.push(`Playing handicaps at ${format.allowancePercent}%.`);
    lines.push('Inside each fourball, Pair 1 (A & B) plays Pair 2 (C & D).');
    lines.push('Each pair combines two hole scores into a two-digit number, lowest digit first (4 & 5 = 45).');
    if (format.vegasFlip) {
      lines.push('Birdie or eagle flips the opposing pair’s digits (45 becomes 54).');
    }
    lines.push('The round total is the cumulative sum of every two-digit hole score. Lowest total wins.');
    return lines;
  }

  if (format.family === 'pairs_betterball') {
    lines.push(`Playing handicaps at ${format.allowancePercent}%. Highest Stableford total wins.`);
    lines.push('Inside each fourball, Pair 1 is A and B, and Pair 2 is C and D. Standalone pairs score on their own.');
    lines.push('Pairs play their own ball; the better Stableford score counts on every hole.');
    lines.push('If both partners score the same points, that shared score counts once.');
    return lines;
  }

  if (format.family === 'best_two') {
    lines.push(`Playing handicaps at ${format.allowancePercent}%. Highest Stableford total wins.`);
    lines.push('Fourball team play; every player plays their own ball from tee to green.');
    lines.push('The best two Stableford scores count on every hole.');
    if (format.par3AllCount) {
      lines.push('On every par 3, all four Stableford scores count.');
    }
    return lines;
  }

  if (format.family === 'scramble') {
    if (format.scrambleUseTeamSplit === false) {
      lines.push(`Playing handicaps at ${format.allowancePercent}%. Team handicap is the average Playing Handicap.`);
    } else {
      lines.push(`Team handicap uses ${format.scrambleAllowances.join('% / ')}% from lowest to highest Course Handicap.`);
    }
    lines.push('The fourball plays one team ball. Lowest net team score wins.');
    if (format.minDrives) {
      lines.push(`Each player must have at least ${format.minDrives} drives used.`);
    } else {
      lines.push('No minimum drives per player.');
    }
    return lines;
  }

  if (format.family === 'strokeplay') {
    lines.push(`Playing handicaps at ${format.allowancePercent}%. Lowest net score wins.`);
    return lines;
  }

  lines.push(`Playing handicaps at ${format.allowancePercent}%. Highest Stableford total wins.`);

  if (format.family === 'shambles') {
    lines.push('Each hole the fourball picks one drive, then everyone plays their own ball.');
    lines.push(`Best ${format.countBest} Stableford scores count on each hole.`);
    if (format.minDrives) {
      lines.push(`Minimum ${format.minDrives} drives each, tracked live.`);
    } else {
      lines.push('No minimum drives per player.');
    }
  } else if (format.family === 'waltz') {
    lines.push(`Best ${format.waltzPattern.join(', then ')} Stableford scores count across repeating three-hole cycles.`);
  } else if (format.family === 'yellow_ball') {
    lines.push('The Yellow Ball player rotates each hole. Their Stableford points count double, plus the best one other score.');
  } else if (format.family === 'multiplier') {
    lines.push('The best two Stableford scores on each hole are multiplied together.');
  } else if (format.family === 'sixes') {
    lines.push('Pairs rotate every six holes: 1–6 A&B vs C&D, 7–12 A&C vs B&D, 13–18 A&D vs B&C.');
    lines.push('Each six is scored as betterball Stableford.');
  } else if (format.competition !== 'singles') {
    lines.push(`Best ${format.countBest} Stableford score${format.countBest === 1 ? '' : 's'} count on each hole.`);
  }

  if (format.par3AllCount) {
    lines.push('On every par 3, all four Stableford scores count.');
  }

  return lines;
}

export function parseFormat(input) {
  const raw = String(input || '').trim();
  const text = raw.toLowerCase();
  const family = detectFamily(text);
  const competition = detectCompetition(text, family);
  const teamSize = competition === 'singles' ? 1 : competition === 'pairs' ? 2 : 4;
  const allowancePercent = detectAllowance(text, family, competition);
  const countBest = detectBestN(text, family, competition);
  const minDrives = detectMinDrives(text, family);
  const par3AllCount = detectPar3AllCount(text);
  const waltzPattern = family === 'waltz' ? detectWaltzPattern(text) : null;
  const vegasFlip = family === 'vegas' ? !/\bno\s*flip\b/.test(text) : false;
  const scrambleAllowances = family === 'scramble' ? detectScrambleAllowances(text, teamSize === 1 ? 4 : teamSize) : null;
  const requiresDrive = family === 'shambles' || family === 'scramble';
  const resolvedMinDrives = family === 'pairs_betterball' || family === 'best_two' ? 0 : minDrives;
  const lowestWins = family === 'vegas' || family === 'strokeplay' || family === 'scramble';
  const allowanceLocked = /(\d{1,3})\s*%/.test(text);

  const format = {
    family,
    name: familyLabel(family),
    competition: family === 'scramble' || family === 'shambles' || family === 'waltz' || family === 'yellow_ball' || family === 'multiplier' || family === 'best_two'
      ? (teamSize === 2 ? 'pairs' : 'team')
      : competition,
    teamSize: family === 'vegas' || family === 'sixes' || family === 'pairs_betterball' || family === 'best_two' ? 4 : (family === 'scramble' && teamSize === 1 ? 4 : teamSize),
    scoring: family === 'vegas' ? 'vegas' : family === 'strokeplay' || family === 'scramble' ? 'stroke' : 'stableford',
    allowancePercent,
    allowanceLocked,
    countBest,
    minDrives: resolvedMinDrives,
    minDrivesPerPlayer: resolvedMinDrives,
    requiresDrive,
    par3AllCount,
    waltzPattern,
    vegasFlip,
    vegasUseNet: family === 'vegas' ? !/\bgross\b/.test(text) : false,
    scrambleAllowances,
    scrambleUseTeamSplit: family === 'scramble' ? !allowanceLocked : false,
    yellowBall: family === 'yellow_ball',
    multiplier: family === 'multiplier',
    sixes: family === 'sixes',
    lowestWins,
    sourceText: raw,
  };

  if (!format.allowanceLocked) {
    format.allowancePercent = recommendedAllowance(format);
    if (family === 'scramble') format.allowancePercent = 100;
  }

  format.handicapAllowance = format.allowancePercent;
  format.minDrivesPerPlayer = format.minDrives;
  format.preview = describeFormat(format);
  format.summary = format.preview.join(' ');
  return format;
}

export function applyFormatOverrides(format, overrides = {}) {
  const next = { ...format };
  const requestedSplit = overrides.scrambleUseTeamSplit;
  const requestedAllowance = overrides.handicapAllowance ?? overrides.allowancePercent;
  const requestedDrives = overrides.minDrivesPerPlayer ?? overrides.minDrives;

  if (next.family === 'scramble' && requestedSplit === true) {
    next.scrambleUseTeamSplit = true;
    next.allowancePercent = 100;
    next.allowanceLocked = false;
  } else if (requestedAllowance != null && requestedAllowance !== '') {
    const pct = clampAllowance(requestedAllowance);
    if (pct != null) {
      next.allowancePercent = pct;
      next.allowanceLocked = true;
      if (next.family === 'scramble') next.scrambleUseTeamSplit = false;
    }
  } else if (next.family === 'scramble' && requestedSplit === false) {
    next.scrambleUseTeamSplit = false;
    next.allowanceLocked = true;
  }

  if (requestedDrives != null && requestedDrives !== '') {
    const drives = clampMinDrives(requestedDrives);
    if (drives != null) next.minDrives = drives;
  }
  if (next.family === 'pairs_betterball' || next.family === 'best_two') {
    next.minDrives = 0;
    next.requiresDrive = false;
  }

  next.handicapAllowance = next.allowancePercent;
  next.minDrivesPerPlayer = next.minDrives;
  if (next.family !== 'scramble') next.scrambleUseTeamSplit = false;
  next.preview = describeFormat(next);
  next.summary = next.preview.join(' ');
  return next;
}

export function formatFromRequest(body = {}) {
  const text = String(body.text || body.formatText || '').trim();
  let format;
  if (text) {
    format = parseFormat(text);
  } else if (body.format?.family) {
    format = { ...parseFormat(body.format.sourceText || body.format.name || ''), ...body.format };
  } else {
    format = defaultFormat();
  }
  return applyFormatOverrides(format, {
    handicapAllowance: body.handicapAllowance,
    allowancePercent: body.allowancePercent,
    minDrivesPerPlayer: body.minDrivesPerPlayer,
    minDrives: body.minDrives,
    scrambleUseTeamSplit: body.scrambleUseTeamSplit,
  });
}

export function roundOrganiserFields(format) {
  return {
    handicapAllowance: format.handicapAllowance ?? format.allowancePercent ?? null,
    minDrivesPerPlayer: format.minDrivesPerPlayer ?? format.minDrives ?? 0,
  };
}

export function defaultFormat() {
  return parseFormat('Singles Stableford, 95% handicap');
}
