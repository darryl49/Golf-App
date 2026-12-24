export const SIDE_COMP_OFF = 'off';
export const SIDE_COMP_MATCH_PLAY = 'pairs_match_play';
export const SIDE_COMP_BETTERBALL = 'pairs_betterball_stableford';
export const SIDE_COMP_COMBINED = 'pairs_combined_stableford';

export const SIDE_COMP_FORMATS = [
  SIDE_COMP_OFF,
  SIDE_COMP_MATCH_PLAY,
  SIDE_COMP_BETTERBALL,
  SIDE_COMP_COMBINED,
];

export const SIDE_COMP_OPTIONS = [
  { id: SIDE_COMP_OFF, label: 'Off', desc: 'No side competition in this fourball.' },
  { id: SIDE_COMP_MATCH_PLAY, label: 'Pairs Match Play', desc: 'Pair 1 versus Pair 2. Best net score wins the hole.' },
  { id: SIDE_COMP_BETTERBALL, label: 'Pairs Betterball Stableford', desc: 'Pair 1 versus Pair 2. Best Stableford score on each hole.' },
  { id: SIDE_COMP_COMBINED, label: 'Pairs Combined Stableford', desc: 'Pair 1 versus Pair 2. Both players’ Stableford points added together.' },
];

export function normalizeSideCompFormat(value) {
  const raw = String(value || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!raw || raw === '0' || raw === 'false' || raw === 'none') return SIDE_COMP_OFF;
  if (raw === 'pairs_match_play' || raw === 'match_play' || raw === 'matchplay') return SIDE_COMP_MATCH_PLAY;
  if (raw === 'pairs_betterball_stableford' || raw === 'betterball' || raw === 'pairs_betterball') {
    return SIDE_COMP_BETTERBALL;
  }
  if (raw === 'pairs_combined_stableford' || raw === 'combined' || raw === 'pairs_combined') {
    return SIDE_COMP_COMBINED;
  }
  if (SIDE_COMP_FORMATS.includes(raw)) return raw;
  return SIDE_COMP_OFF;
}

export function isSideCompOn(value) {
  return normalizeSideCompFormat(value) !== SIDE_COMP_OFF;
}

export function sideCompLabel(value) {
  const format = normalizeSideCompFormat(value);
  return SIDE_COMP_OPTIONS.find((option) => option.id === format)?.label || 'Off';
}

export function sideCompFromLegacy({ sideCompFormat, inFourballPairs } = {}) {
  const stored = sideCompFormat == null || sideCompFormat === ''
    ? null
    : normalizeSideCompFormat(sideCompFormat);
  if (stored && stored !== SIDE_COMP_OFF) return stored;
  if (stored === SIDE_COMP_OFF) return SIDE_COMP_OFF;
  if (inFourballPairs) return SIDE_COMP_BETTERBALL;
  return SIDE_COMP_OFF;
}

function scoredMembers(results, pairIds) {
  return (pairIds || [])
    .map((id) => (results || []).find((row) => row.playerId === id))
    .filter((row) => row && row.gross != null);
}

export function pairHasScore(results, pairIds) {
  return scoredMembers(results, pairIds).length > 0;
}

export function pairBestNet(results, pairIds) {
  const nets = scoredMembers(results, pairIds)
    .map((row) => row.net)
    .filter((net) => net != null);
  if (!nets.length) return null;
  return Math.min(...nets);
}

export function pairBestStableford(results, pairIds) {
  const points = scoredMembers(results, pairIds)
    .map((row) => row.points)
    .filter((value) => value != null);
  if (!points.length) return null;
  return Math.max(...points);
}

export function pairCombinedStableford(results, pairIds) {
  const members = (pairIds || [])
    .map((id) => (results || []).find((row) => row.playerId === id))
    .filter(Boolean);
  if (!members.length) return null;
  if (members.some((row) => row.gross == null || row.points == null)) return null;
  return members.reduce((sum, row) => sum + Number(row.points || 0), 0);
}

export function holeMatchPlayResult(hole, pair1Net, pair2Net) {
  if (pair1Net == null || pair2Net == null) return null;
  if (pair1Net < pair2Net) return `Hole ${hole}: Pair 1 won (net ${pair1Net} vs net ${pair2Net})`;
  if (pair2Net < pair1Net) return `Hole ${hole}: Pair 2 won (net ${pair2Net} vs net ${pair1Net})`;
  return `Hole ${hole}: Halved (net ${pair1Net} each)`;
}

export function matchPlayMatchStatus({
  pair1Wins = 0,
  pair2Wins = 0,
  holesPlayed = 0,
  totalHoles = 18,
  clinched = null,
} = {}) {
  if (clinched?.status) return clinched.status;
  const played = Number(holesPlayed) || 0;
  if (!played) return 'No holes yet';
  const lead = Number(pair1Wins || 0) - Number(pair2Wins || 0);
  const remaining = Math.max(0, Number(totalHoles) - played);
  if (remaining === 0 || played >= totalHoles) {
    if (!lead) return 'Match halved';
    if (lead > 0) return `Pair 1 wins ${lead} up`;
    return `Pair 2 wins ${Math.abs(lead)} up`;
  }
  if (!lead) return 'All square';
  const up = Math.abs(lead);
  const leader = lead > 0 ? 'Pair 1' : 'Pair 2';
  if (up > remaining) return `${leader} wins ${up}&${remaining}`;
  const dormie = up === remaining && remaining > 0;
  return dormie ? `${leader} · ${up} up (dormie)` : `${leader} · ${up} up`;
}

export function stablefordLeadStatus(pair1Total, pair2Total) {
  const a = Number(pair1Total || 0);
  const b = Number(pair2Total || 0);
  if (a === b) return `Pair 1 · ${a} pts · Pair 2 · ${b} pts · All square`;
  if (a > b) return `Pair 1 · ${a} pts · Pair 2 · ${b} pts · Pair 1 by ${a - b}`;
  return `Pair 1 · ${a} pts · Pair 2 · ${b} pts · Pair 2 by ${b - a}`;
}

export function scoreSideCompetition({
  group,
  players,
  holes,
  scores,
  format,
  maxHole = 18,
  playerHoleResult,
  holeScoreMap,
  groupPairIds,
  pairLabel,
}) {
  const sideCompFormat = sideCompFromLegacy(group);
  if (sideCompFormat === SIDE_COMP_OFF) return null;

  const scoreMap = scores instanceof Map ? scores : holeScoreMap(scores || []);
  const { pair1: pair1Ids, pair2: pair2Ids } = groupPairIds(group);
  const holeRows = [];
  let pair1Total = 0;
  let pair2Total = 0;
  let pair1Wins = 0;
  let pair2Wins = 0;
  let holesHalved = 0;
  let holesPlayed = 0;
  let thru = 0;
  let clinched = null;
  let lastHoleResult = null;

  const playerById = (id) => (players || []).find((player) => player.id === id);

  for (const hole of holes || []) {
    if (hole.number > maxHole) break;
    const results = (group.playerIds || []).map((id) => (
      playerHoleResult(playerById(id), hole, scoreMap.get(`${id}:${hole.number}`), id)
    ));

    let pair1Score = null;
    let pair2Score = null;
    let complete = false;
    let holeResult = null;
    let winner = null;

    if (sideCompFormat === SIDE_COMP_MATCH_PLAY) {
      complete = pairHasScore(results, pair1Ids) && pairHasScore(results, pair2Ids);
      pair1Score = complete ? pairBestNet(results, pair1Ids) : null;
      pair2Score = complete ? pairBestNet(results, pair2Ids) : null;
      if (complete && pair1Score != null && pair2Score != null) {
        holeResult = holeMatchPlayResult(hole.number, pair1Score, pair2Score);
        if (pair1Score < pair2Score) winner = 1;
        else if (pair2Score < pair1Score) winner = 2;
        else winner = 0;
      }
    } else if (sideCompFormat === SIDE_COMP_COMBINED) {
      pair1Score = pairCombinedStableford(results, pair1Ids);
      pair2Score = pairCombinedStableford(results, pair2Ids);
      complete = pair1Score != null && pair2Score != null;
      if (complete) {
        holeResult = `Hole ${hole.number}: Pair 1 · ${pair1Score} pts · Pair 2 · ${pair2Score} pts`;
        if (pair1Score > pair2Score) winner = 1;
        else if (pair2Score > pair1Score) winner = 2;
        else winner = 0;
      }
    } else {
      complete = pairHasScore(results, pair1Ids) && pairHasScore(results, pair2Ids);
      pair1Score = complete ? pairBestStableford(results, pair1Ids) : null;
      pair2Score = complete ? pairBestStableford(results, pair2Ids) : null;
      if (complete && pair1Score != null && pair2Score != null) {
        holeResult = `Hole ${hole.number}: Pair 1 · ${pair1Score} pts · Pair 2 · ${pair2Score} pts`;
        if (pair1Score > pair2Score) winner = 1;
        else if (pair2Score > pair1Score) winner = 2;
        else winner = 0;
      }
    }

    if (complete && pair1Score != null && pair2Score != null) {
      holesPlayed += 1;
      thru = hole.number;
      lastHoleResult = holeResult;
      if (sideCompFormat === SIDE_COMP_MATCH_PLAY) {
        if (winner === 1) pair1Wins += 1;
        else if (winner === 2) pair2Wins += 1;
        else holesHalved += 1;
        pair1Total = pair1Wins;
        pair2Total = pair2Wins;
        if (!clinched) {
          const remaining = Math.max(0, 18 - holesPlayed);
          const lead = pair1Wins - pair2Wins;
          if (Math.abs(lead) > remaining) {
            clinched = {
              hole: hole.number,
              remaining,
              lead,
              status: matchPlayMatchStatus({
                pair1Wins,
                pair2Wins,
                holesPlayed,
                totalHoles: 18,
              }),
            };
          } else if (holesPlayed >= 18) {
            clinched = {
              hole: hole.number,
              remaining: 0,
              lead,
              status: matchPlayMatchStatus({
                pair1Wins,
                pair2Wins,
                holesPlayed,
                totalHoles: 18,
              }),
            };
          }
        }
      } else {
        pair1Total += pair1Score;
        pair2Total += pair2Score;
        if (winner === 1) pair1Wins += 1;
        else if (winner === 2) pair2Wins += 1;
        else holesHalved += 1;
      }
    }

    const remaining = Math.max(0, 18 - holesPlayed);
    holeRows.push({
      hole: hole.number,
      complete,
      pair1Score,
      pair2Score,
      pair1Net: sideCompFormat === SIDE_COMP_MATCH_PLAY ? pair1Score : null,
      pair2Net: sideCompFormat === SIDE_COMP_MATCH_PLAY ? pair2Score : null,
      winner,
      holeResult,
      holesPlayed,
      holesRemaining: remaining,
      status: complete
        ? (sideCompFormat === SIDE_COMP_MATCH_PLAY
          ? matchPlayMatchStatus({ pair1Wins, pair2Wins, holesPlayed, totalHoles: 18, clinched })
          : stablefordLeadStatus(pair1Total, pair2Total))
        : null,
    });
  }

  const remaining = Math.max(0, 18 - holesPlayed);
  const matchStatus = sideCompFormat === SIDE_COMP_MATCH_PLAY
    ? matchPlayMatchStatus({ pair1Wins, pair2Wins, holesPlayed, totalHoles: 18, clinched })
    : (holesPlayed ? stablefordLeadStatus(pair1Total, pair2Total) : 'No holes yet');

  return {
    enabled: true,
    scoring: sideCompFormat,
    sideCompFormat,
    label: sideCompLabel(sideCompFormat),
    pair1: {
      playerIds: pair1Ids,
      name: pairLabel(players, pair1Ids),
      total: pair1Total,
    },
    pair2: {
      playerIds: pair2Ids,
      name: pairLabel(players, pair2Ids),
      total: pair2Total,
    },
    pair1Wins,
    pair2Wins,
    holesHalved,
    holesPlayed,
    holesRemaining: remaining,
    thru,
    clinched: Boolean(clinched && Math.abs(clinched.lead) > (clinched.remaining || 0)),
    clinchedResult: clinched?.status || null,
    playedOut: Boolean(clinched && holesPlayed > (clinched.hole || 0) && Math.abs(clinched.lead) > 0),
    lastHoleResult,
    matchStatus,
    holes: holeRows,
    lowestWins: sideCompFormat === SIDE_COMP_MATCH_PLAY,
    mainFormat: format?.family || null,
  };
}
