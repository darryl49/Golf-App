/**
 * WHS 2024 UK & Ireland handicap calculations.
 * Course Handicap and Playing Handicap follow the formulas specified for FOREmat.
 */

export function roundHalfUp(value) {
  return Math.round(value);
}

export function courseHandicap(handicapIndex, slopeRating, courseRating, par) {
  const hi = Number(handicapIndex);
  const slope = Number(slopeRating);
  const cr = Number(courseRating);
  const coursePar = Number(par);
  return roundHalfUp(hi * (slope / 113) + (cr - coursePar));
}

export function playingHandicap(courseHcp, allowancePercent) {
  return roundHalfUp(Number(courseHcp) * (Number(allowancePercent) / 100));
}

/**
 * Strokes received on a hole for a (possibly plus) Playing Handicap.
 * Plus handicaps give shots back starting at Stroke Index 18.
 */
export function shotsOnHole(playingHcp, strokeIndex) {
  const ph = Number(playingHcp);
  const si = Number(strokeIndex);
  if (!Number.isFinite(ph) || !Number.isFinite(si) || ph === 0) return 0;

  if (ph > 0) {
    const base = Math.floor(ph / 18);
    const extra = ph % 18;
    return base + (si <= extra ? 1 : 0);
  }

  const plus = Math.abs(ph);
  const base = Math.floor(plus / 18);
  const extra = plus % 18;
  const giveBack = base + (19 - si <= extra ? 1 : 0);
  return giveBack === 0 ? 0 : -giveBack;
}

export function shotMap(playingHcp, holes) {
  return holes.map((hole) => ({
    hole: hole.number,
    strokeIndex: hole.strokeIndex,
    par: hole.par,
    shots: shotsOnHole(playingHcp, hole.strokeIndex),
  }));
}

export function netScore(gross, shots) {
  if (gross == null || Number.isNaN(Number(gross))) return null;
  return Number(gross) - Number(shots || 0);
}

export function stablefordPoints(net, par) {
  if (net == null) return null;
  const diff = Number(net) - Number(par);
  if (diff >= 2) return 0;
  return Math.max(0, 2 - diff);
}

/**
 * WHS recommended scramble team allowances, lowest Course Handicap first.
 */
export function scrambleAllowancesForSize(teamSize) {
  if (teamSize <= 2) return [35, 15];
  if (teamSize === 3) return [30, 20, 10];
  return [25, 20, 15, 10];
}

export function scrambleTeamHandicap(courseHandicaps, allowances) {
  const sorted = [...courseHandicaps].map(Number).sort((a, b) => a - b);
  const pcts = allowances && allowances.length ? allowances : scrambleAllowancesForSize(sorted.length);
  let total = 0;
  for (let i = 0; i < sorted.length; i += 1) {
    const pct = pcts[Math.min(i, pcts.length - 1)] ?? 0;
    total += sorted[i] * (pct / 100);
  }
  return roundHalfUp(total);
}

export function recommendedAllowance(format) {
  if (!format) return 95;
  if (format.allowancePercent != null && format.allowanceLocked) {
    return Number(format.allowancePercent);
  }
  if (format.family === 'scramble') return 100;
  if (format.family === 'strokeplay' && format.competition === 'singles') return 95;
  if (format.competition === 'singles') return 95;
  if (format.family === 'stableford' && format.competition === 'pairs') return 85;
  if (format.competition === 'team' || format.competition === 'pairs') return 85;
  return 95;
}

export function computePlayerHandicaps({
  handicapIndex,
  slopeRating,
  courseRating,
  par,
  allowancePercent,
}) {
  const ch = courseHandicap(handicapIndex, slopeRating, courseRating, par);
  const ph = playingHandicap(ch, allowancePercent);
  return {
    handicapIndex: Number(handicapIndex),
    courseHandicap: ch,
    playingHandicap: ph,
    allowancePercent: Number(allowancePercent),
  };
}
