import {
  netScore,
  roundHalfUp,
  scrambleTeamHandicap,
  shotsOnHole,
  stablefordPoints,
} from './handicap.js';
import { defaultPairs, matchPlayStatus, normalizePairs, pairLabel } from '../pairs.js';
import {
  SIDE_COMP_OFF,
  scoreSideCompetition as scoreSideCompetitionHoles,
  sideCompFromLegacy,
} from '../sideComp.js';

function playerById(players, id) {
  return players.find((p) => p.id === id);
}

function holeForPlayer(player, hole) {
  if (!hole) return hole;
  const holes = player?.holes;
  if (Array.isArray(holes) && holes.length) {
    return holes.find((item) => Number(item.number) === Number(hole.number)) || hole;
  }
  return hole;
}

function holeScoreMap(scores, roundId) {
  const map = new Map();
  for (const row of scores) {
    if (roundId && row.roundId !== roundId) continue;
    map.set(`${row.playerId}:${row.hole}`, row);
  }
  return map;
}

function teamHoleMap(teamHoles, roundId) {
  const map = new Map();
  for (const row of teamHoles || []) {
    if (roundId && row.roundId !== roundId) continue;
    map.set(`${row.groupId}:${row.hole}`, row);
  }
  return map;
}

export function countBestForHole(format, hole) {
  if (format.par3AllCount && hole.par === 3) return 4;
  if (format.family === 'waltz' && format.waltzPattern) {
    return format.waltzPattern[(hole.number - 1) % 3];
  }
  if (format.family === 'yellow_ball') return 2;
  if (format.family === 'multiplier') return 2;
  if (format.family === 'best_two') return format.countBest || 2;
  if (format.family === 'pairs_betterball') return 1;
  if (format.competition === 'singles') return 1;
  return format.countBest || 1;
}

export function betterballCountingIds(results) {
  const ranked = (results || []).filter((row) => row && row.points != null).sort((a, b) => b.points - a.points);
  if (!ranked.length) return [];
  const best = ranked[0].points;
  return ranked.filter((row) => row.points === best).map((row) => row.playerId);
}

export function yellowBallPlayerId(groupPlayerIds, holeNumber) {
  if (!groupPlayerIds.length) return null;
  return groupPlayerIds[(holeNumber - 1) % groupPlayerIds.length];
}

export function sixesPairs(groupPlayerIds, holeNumber) {
  const [a, b, c, d] = groupPlayerIds;
  if (holeNumber <= 6) return { pair1: [a, b], pair2: [c, d], label: 'A&B vs C&D' };
  if (holeNumber <= 12) return { pair1: [a, c], pair2: [b, d], label: 'A&C vs B&D' };
  return { pair1: [a, d], pair2: [b, c], label: 'A&D vs B&C' };
}

export function vegasNumber(scoreA, scoreB) {
  if (scoreA == null || scoreB == null) return null;
  const lo = Math.min(Number(scoreA), Number(scoreB));
  const hi = Math.max(Number(scoreA), Number(scoreB));
  return Number(`${lo}${hi}`);
}

export function flipVegasNumber(value) {
  if (value == null) return null;
  const digits = String(value);
  if (digits.length < 2) return value;
  return Number(digits.split('').reverse().join(''));
}

function madeBirdieOrBetter(net, par) {
  return net != null && net <= par - 1;
}

function ghostNetParGross(par, shots) {
  return par + shots;
}

function applyGhostScores({
  players,
  holes,
  scores,
  groups,
  format,
  maxHole,
}) {
  const resolved = scores.map((s) => ({ ...s }));
  const byKey = holeScoreMap(resolved);
  const realPlayers = players.filter((p) => !p.isGhost);

  for (const ghost of players.filter((p) => p.isGhost)) {
    const group = groups.find((g) => g.playerIds.includes(ghost.id));
    for (const hole of holes) {
      if (hole.number > maxHole) continue;
      const key = `${ghost.id}:${hole.number}`;
      if (byKey.get(key)?.gross != null) continue;

      const ghostHole = holeForPlayer(ghost, hole);
      const shots = shotsOnHole(ghost.playingHandicap, ghostHole.strokeIndex);
      let gross = null;

      if (ghost.ghostRule === 'blind_draw') {
        const sourceId = ghost.ghostSourcePlayerId
          || group?.playerIds.find((id) => id !== ghost.id && !playerById(players, id)?.isGhost);
        const source = sourceId ? byKey.get(`${sourceId}:${hole.number}`) : null;
        if (source?.gross != null) gross = source.gross;
      } else if (ghost.ghostRule === 'field_average') {
        const vals = [];
        for (const p of realPlayers) {
          const row = byKey.get(`${p.id}:${hole.number}`);
          if (row?.gross != null) {
            const playerHole = holeForPlayer(p, hole);
            const pShots = shotsOnHole(p.playingHandicap, playerHole.strokeIndex);
            vals.push(netScore(row.gross, pShots));
          }
        }
        if (vals.length) {
          const avgNet = vals.reduce((a, b) => a + b, 0) / vals.length;
          gross = Math.round(avgNet) + shots;
        }
      } else {
        gross = ghostNetParGross(ghostHole.par, shots);
      }

      if (gross != null) {
        const row = {
          roundId: scores[0]?.roundId,
          groupId: group?.id,
          playerId: ghost.id,
          hole: hole.number,
          gross,
          driveUsed: false,
          ghostGenerated: true,
        };
        resolved.push(row);
        byKey.set(key, row);
      }
    }
  }

  return resolved;
}

function playerHoleResult(player, hole, scoreRow, playerId = player?.id) {
  if (!player) {
    return {
      playerId,
      hole: hole?.number,
      par: hole?.par,
      strokeIndex: hole?.strokeIndex,
      shots: 0,
      gross: scoreRow?.gross ?? null,
      net: null,
      points: null,
      driveUsed: Boolean(scoreRow?.driveUsed),
    };
  }
  const playerHole = holeForPlayer(player, hole);
  const shots = shotsOnHole(player.playingHandicap, playerHole.strokeIndex);
  const gross = scoreRow?.gross ?? null;
  const net = gross == null ? null : netScore(gross, shots);
  const points = net == null ? null : stablefordPoints(net, playerHole.par);
  return {
    playerId: player.id,
    hole: hole.number,
    par: playerHole.par,
    strokeIndex: playerHole.strokeIndex,
    shots,
    gross,
    net,
    points,
    driveUsed: Boolean(scoreRow?.driveUsed),
  };
}

function bestNSum(values, n) {
  const nums = values.filter((v) => v != null).sort((a, b) => b - a);
  if (!nums.length) return null;
  return nums.slice(0, n).reduce((a, b) => a + b, 0);
}

function driveCounts(group, scores, maxHole) {
  const counts = {};
  for (const id of group.playerIds) counts[id] = 0;
  for (const row of scores) {
    if (row.groupId && row.groupId !== group.id) continue;
    if (!group.playerIds.includes(row.playerId)) continue;
    if (row.hole > maxHole) continue;
    if (row.driveUsed) counts[row.playerId] = (counts[row.playerId] || 0) + 1;
  }
  return counts;
}

function thruHoleForGroup(group, holes, scoreMap, teamMap, format, maxHole) {
  let thru = 0;
  for (const hole of holes) {
    if (hole.number > maxHole) break;
    if (format.family === 'scramble') {
      const team = teamMap.get(`${group.id}:${hole.number}`);
      if (team?.gross == null) break;
      thru = hole.number;
      continue;
    }
    const complete = group.playerIds.every((pid) => scoreMap.get(`${pid}:${hole.number}`)?.gross != null);
    if (!complete) break;
    thru = hole.number;
  }
  return thru;
}

function groupHasLockedHoles(group, scores, teamHoles, blackoutAfterHole) {
  if (!blackoutAfterHole) return false;
  const laterPlayer = scores.some(
    (s) => group.playerIds.includes(s.playerId) && s.hole > blackoutAfterHole && s.gross != null,
  );
  const laterTeam = (teamHoles || []).some(
    (s) => s.groupId === group.id && s.hole > blackoutAfterHole && s.gross != null,
  );
  return laterPlayer || laterTeam;
}

export function groupPairIds(group) {
  const ids = group?.playerIds || [];
  if ((group?.pair1Ids || []).length || (group?.pair2Ids || []).length) {
    return normalizePairs(ids, group.pair1Ids, group.pair2Ids);
  }
  return defaultPairs(ids);
}

function scoreVegasGroup({ group, players, holes, scoreMap, format, maxHole }) {
  const ids = group.playerIds;
  const { pair1: pair1Ids, pair2: pair2Ids } = groupPairIds(group);
  const holeRows = [];
  let pair1Total = 0;
  let pair2Total = 0;
  let thru = 0;

  for (const hole of holes) {
    if (hole.number > maxHole) break;
    const results = ids.map((id) => playerHoleResult(playerById(players, id), hole, scoreMap.get(`${id}:${hole.number}`), id));
    const p1 = pair1Ids.map((id) => results.find((r) => r.playerId === id));
    const p2 = pair2Ids.map((id) => results.find((r) => r.playerId === id));
    const ready = pair1Ids.length === 2
      && pair2Ids.length === 2
      && [...p1, ...p2].every((r) => r && (format.vegasUseNet ? r.net != null : r.gross != null));
    if (!ready) {
      holeRows.push({ hole: hole.number, complete: false, players: results });
      continue;
    }

    const s1 = p1.map((r) => (format.vegasUseNet ? r.net : r.gross));
    const s2 = p2.map((r) => (format.vegasUseNet ? r.net : r.gross));
    let n1 = vegasNumber(s1[0], s1[1]);
    let n2 = vegasNumber(s2[0], s2[1]);
    const raw1 = n1;
    const raw2 = n2;
    let flipped1 = false;
    let flipped2 = false;

    if (format.vegasFlip) {
      const pair1Birdie = p1.some((r) => madeBirdieOrBetter(format.vegasUseNet ? r.net : r.gross, r.par ?? hole.par));
      const pair2Birdie = p2.some((r) => madeBirdieOrBetter(format.vegasUseNet ? r.net : r.gross, r.par ?? hole.par));
      if (pair1Birdie) {
        n2 = flipVegasNumber(n2);
        flipped2 = n2 !== raw2;
      }
      if (pair2Birdie) {
        n1 = flipVegasNumber(n1);
        flipped1 = n1 !== raw1;
      }
    }

    pair1Total += n1;
    pair2Total += n2;
    thru = hole.number;
    holeRows.push({
      hole: hole.number,
      complete: true,
      par: hole.par,
      players: results,
      pair1: { playerIds: pair1Ids, scores: s1, raw: raw1, number: n1, flipped: flipped1, birdie: p1.some((r) => madeBirdieOrBetter(format.vegasUseNet ? r.net : r.gross, hole.par)) },
      pair2: { playerIds: pair2Ids, scores: s2, raw: raw2, number: n2, flipped: flipped2, birdie: p2.some((r) => madeBirdieOrBetter(format.vegasUseNet ? r.net : r.gross, hole.par)) },
    });
  }

  return {
    groupId: group.id,
    thru,
    holes: holeRows,
    pairs: [
      {
        id: `${group.id}-pair1`,
        name: `${playerById(players, pair1Ids[0])?.name || 'A'} & ${playerById(players, pair1Ids[1])?.name || 'B'}`,
        playerIds: pair1Ids,
        total: pair1Total,
        thru,
      },
      {
        id: `${group.id}-pair2`,
        name: `${playerById(players, pair2Ids[0])?.name || 'C'} & ${playerById(players, pair2Ids[1])?.name || 'D'}`,
        playerIds: pair2Ids,
        total: pair2Total,
        thru,
      },
    ],
  };
}

function pairDefinitions(group) {
  const ids = Array.isArray(group) ? group : (group?.playerIds || []);
  const pairs = Array.isArray(group) ? defaultPairs(ids) : groupPairIds(group);
  if (ids.length <= 2) {
    return [{ key: 'pair1', playerIds: ids.filter(Boolean) }];
  }
  return [
    { key: 'pair1', playerIds: (pairs.pair1 || []).filter(Boolean) },
    { key: 'pair2', playerIds: (pairs.pair2 || []).filter(Boolean) },
  ].filter((pair) => pair.playerIds.length);
}

function pairDisplayName(players, pairIds) {
  const names = pairIds.map((id) => playerById(players, id)?.name).filter(Boolean);
  if (names.length >= 2) return `${names[0]} & ${names[1]}`;
  return names[0] || 'Pair';
}

function scorePairsBetterballGroup({ group, players, holes, scoreMap, maxHole }) {
  const pairDefs = pairDefinitions(group);
  const holeRows = [];
  const pairState = pairDefs.map((pair) => ({
    ...pair,
    id: `${group.id}-${pair.key}`,
    name: pairDisplayName(players, pair.playerIds),
    total: 0,
    thru: 0,
  }));

  for (const hole of holes) {
    if (hole.number > maxHole) break;
    const results = group.playerIds.map((id) => playerHoleResult(playerById(players, id), hole, scoreMap.get(`${id}:${hole.number}`), id));
    const countingPlayerIds = [];
    const pairRows = {};

    for (const pair of pairState) {
      const members = pair.playerIds.map((id) => results.find((row) => row.playerId === id)).filter(Boolean);
      const complete = members.length > 0 && members.every((row) => row.gross != null);
      const counting = complete ? betterballCountingIds(members) : [];
      const holeScore = complete && counting.length
        ? members.find((row) => row.playerId === counting[0])?.points ?? null
        : null;
      if (complete && holeScore != null) {
        pair.total += holeScore;
        pair.thru = hole.number;
      }
      countingPlayerIds.push(...counting);
      pairRows[pair.key] = {
        playerIds: pair.playerIds,
        scores: members.map((row) => row.points),
        holeScore,
        countingPlayerIds: counting,
        complete,
        tied: counting.length > 1,
      };
    }

    const complete = pairState.every((pair) => pairRows[pair.key]?.complete);
    holeRows.push({
      hole: hole.number,
      complete,
      par: hole.par,
      players: results,
      countBest: 1,
      countingPlayerIds,
      pair1: pairRows.pair1 || null,
      pair2: pairRows.pair2 || null,
      holeScore: pairState.reduce((sum, pair) => sum + (pairRows[pair.key]?.holeScore || 0), 0) || null,
    });
  }

  return {
    groupId: group.id,
    thru: pairState.length ? Math.min(...pairState.map((pair) => pair.thru)) : 0,
    holes: holeRows,
    pairs: pairState.map((pair) => ({
      id: pair.id,
      name: pair.name,
      playerIds: pair.playerIds,
      total: pair.total,
      thru: pair.thru,
    })),
  };
}

function scoreTeamHole({ format, hole, group, players, scoreMap, teamMap }) {
  const results = group.playerIds.map((id) => {
    const player = playerById(players, id);
    return playerHoleResult(player, hole, scoreMap.get(`${id}:${hole.number}`), id);
  });

  const countBest = countBestForHole(format, hole);
  const yellowId = format.family === 'yellow_ball' ? yellowBallPlayerId(group.playerIds, hole.number) : null;

  if (format.family === 'scramble') {
    const team = teamMap.get(`${group.id}:${hole.number}`);
    const teamHcp = group.teamPlayingHandicap ?? 0;
    const shots = shotsOnHole(teamHcp, hole.strokeIndex);
    const gross = team?.gross ?? null;
    const net = gross == null ? null : netScore(gross, shots);
    return {
      hole: hole.number,
      par: hole.par,
      countBest,
      yellowBallPlayerId: yellowId,
      players: results,
      teamGross: gross,
      teamNet: net,
      teamShots: shots,
      drivePlayerId: team?.drivePlayerId || results.find((r) => r.driveUsed)?.playerId || null,
      holeScore: net,
      countingPlayerIds: [],
      complete: gross != null,
    };
  }

  if (format.family === 'strokeplay' && format.competition === 'singles') {
    return {
      hole: hole.number,
      par: hole.par,
      countBest: 1,
      players: results,
      holeScore: results[0]?.net ?? null,
      countingPlayerIds: results[0] ? [results[0].playerId] : [],
      complete: results[0]?.gross != null,
    };
  }

  const points = results.map((r) => r.points);
  let holeScore = null;
  let countingPlayerIds = [];

  if (format.family === 'yellow_ball') {
    const yellow = results.find((r) => r.playerId === yellowId);
    const others = results.filter((r) => r.playerId !== yellowId && r.points != null).sort((a, b) => b.points - a.points);
    if (yellow?.points != null && others[0]) {
      holeScore = yellow.points * 2 + others[0].points;
      countingPlayerIds = [yellow.playerId, others[0].playerId];
    } else if (yellow?.points != null && results.every((r) => r.playerId === yellowId || r.points != null || true)) {
      if (results.filter((r) => r.points != null).length >= 2) {
        const bestOther = others[0];
        if (bestOther) {
          holeScore = yellow.points * 2 + bestOther.points;
          countingPlayerIds = [yellow.playerId, bestOther.playerId];
        }
      }
    }
  } else if (format.family === 'multiplier') {
    const ranked = results.filter((r) => r.points != null).sort((a, b) => b.points - a.points);
    if (ranked.length >= 2) {
      holeScore = ranked[0].points * ranked[1].points;
      countingPlayerIds = [ranked[0].playerId, ranked[1].playerId];
    }
  } else if (format.competition === 'singles') {
    holeScore = results[0]?.points ?? null;
    countingPlayerIds = results[0]?.points != null ? [results[0].playerId] : [];
  } else if (format.family === 'strokeplay') {
    const nets = results.map((r) => r.net).filter((n) => n != null).sort((a, b) => a - b);
    if (nets.length) {
      holeScore = nets.slice(0, countBest).reduce((a, b) => a + b, 0);
      countingPlayerIds = results.filter((r) => r.net != null).sort((a, b) => a.net - b.net).slice(0, countBest).map((r) => r.playerId);
    }
  } else {
    const ranked = results.filter((r) => r.points != null).sort((a, b) => b.points - a.points);
    if (ranked.length) {
      const take = Math.min(countBest, ranked.length);
      holeScore = ranked.slice(0, take).reduce((a, b) => a + b.points, 0);
      countingPlayerIds = ranked.slice(0, take).map((r) => r.playerId);
    }
  }

  const complete = format.family === 'scramble'
    ? false
    : results.every((r) => r.gross != null);

  return {
    hole: hole.number,
    par: hole.par,
    countBest,
    yellowBallPlayerId: yellowId,
    players: results,
    holeScore: complete || holeScore != null ? holeScore : holeScore,
    countingPlayerIds,
    complete: results.some((r) => r.gross != null) && (format.competition === 'singles' ? results[0]?.gross != null : rankedComplete(results, format)),
    drivePlayerId: results.find((r) => r.driveUsed)?.playerId || null,
  };
}

function rankedComplete(results, format) {
  if (format.family === 'multiplier' || format.family === 'yellow_ball') {
    return results.filter((r) => r.gross != null).length >= 2;
  }
  return results.every((r) => r.gross != null);
}

function holeBetterball(results, pairIds) {
  const members = (pairIds || []).map((id) => results.find((row) => row.playerId === id)).filter(Boolean);
  const complete = members.length > 0 && members.every((row) => row.gross != null);
  const counting = complete ? betterballCountingIds(members) : [];
  const holeScore = complete && counting.length
    ? members.find((row) => row.playerId === counting[0])?.points ?? null
    : null;
  return { members, complete, counting, holeScore };
}

export function scoreSideCompetition(args) {
  return scoreSideCompetitionHoles({
    ...args,
    playerHoleResult,
    holeScoreMap,
    groupPairIds,
    pairLabel,
  });
}

export function scoreInFourballPairs({
  group,
  players,
  holes,
  scores,
  format,
  maxHole = 18,
}) {
  const sideCompFormat = sideCompFromLegacy(group);
  if (sideCompFormat !== SIDE_COMP_OFF) {
    return scoreSideCompetition({
      group: { ...group, sideCompFormat },
      players,
      holes,
      scores,
      format,
      maxHole,
    });
  }
  const scoreMap = scores instanceof Map ? scores : holeScoreMap(scores || []);
  const { pair1: pair1Ids, pair2: pair2Ids } = groupPairIds(group);
  const vegas = format?.family === 'vegas';
  const holeRows = [];
  let pair1Total = 0;
  let pair2Total = 0;
  let pair1Wins = 0;
  let pair2Wins = 0;
  let thru = 0;

  for (const hole of holes || []) {
    if (hole.number > maxHole) break;
    const results = (group.playerIds || []).map((id) => (
      playerHoleResult(playerById(players, id), hole, scoreMap.get(`${id}:${hole.number}`), id)
    ));

    let pair1Score = null;
    let pair2Score = null;
    let complete = false;

    if (vegas) {
      const p1 = pair1Ids.map((id) => results.find((row) => row.playerId === id));
      const p2 = pair2Ids.map((id) => results.find((row) => row.playerId === id));
      complete = pair1Ids.length === 2
        && pair2Ids.length === 2
        && [...p1, ...p2].every((row) => row && (format.vegasUseNet ? row.net != null : row.gross != null));
      if (complete) {
        const s1 = p1.map((row) => (format.vegasUseNet ? row.net : row.gross));
        const s2 = p2.map((row) => (format.vegasUseNet ? row.net : row.gross));
        let n1 = vegasNumber(s1[0], s1[1]);
        let n2 = vegasNumber(s2[0], s2[1]);
        if (format.vegasFlip) {
          const pair1Birdie = p1.some((row) => madeBirdieOrBetter(format.vegasUseNet ? row.net : row.gross, row.par ?? hole.par));
          const pair2Birdie = p2.some((row) => madeBirdieOrBetter(format.vegasUseNet ? row.net : row.gross, row.par ?? hole.par));
          if (pair1Birdie) n2 = flipVegasNumber(n2);
          if (pair2Birdie) n1 = flipVegasNumber(n1);
        }
        pair1Score = n1;
        pair2Score = n2;
      }
    } else {
      const p1 = holeBetterball(results, pair1Ids);
      const p2 = holeBetterball(results, pair2Ids);
      complete = p1.complete && p2.complete;
      pair1Score = p1.holeScore;
      pair2Score = p2.holeScore;
    }

    if (complete && pair1Score != null && pair2Score != null) {
      pair1Total += pair1Score;
      pair2Total += pair2Score;
      thru = hole.number;
      if (vegas) {
        if (pair1Score < pair2Score) pair1Wins += 1;
        else if (pair2Score < pair1Score) pair2Wins += 1;
      } else if (pair1Score > pair2Score) pair1Wins += 1;
      else if (pair2Score > pair1Score) pair2Wins += 1;
    }

    holeRows.push({
      hole: hole.number,
      complete,
      pair1Score,
      pair2Score,
      status: complete ? matchPlayStatus(
        pair1Wins,
        pair2Wins,
      ) : null,
    });
  }

  return {
    enabled: true,
    scoring: vegas ? 'vegas' : 'betterball',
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
    thru,
    matchStatus: thru ? matchPlayStatus(pair1Wins, pair2Wins) : 'No holes yet',
    holes: holeRows,
    lowestWins: vegas,
  };
}

function scoreSixesGroup({ group, players, holes, scoreMap, maxHole }) {
  const pairTotals = {};
  const holeRows = [];
  let thru = 0;
  const sixResults = [
    { holes: '1–6', pair1: 0, pair2: 0 },
    { holes: '7–12', pair1: 0, pair2: 0 },
    { holes: '13–18', pair1: 0, pair2: 0 },
  ];

  for (const hole of holes) {
    if (hole.number > maxHole) break;
    const pairing = sixesPairs(group.playerIds, hole.number);
    const results = group.playerIds.map((id) => playerHoleResult(playerById(players, id), hole, scoreMap.get(`${id}:${hole.number}`), id));
    const best = (ids) => bestNSum(ids.map((id) => results.find((r) => r.playerId === id)?.points), 1);
    const p1 = best(pairing.pair1);
    const p2 = best(pairing.pair2);
    const complete = pairing.pair1.concat(pairing.pair2).every((id) => results.find((r) => r.playerId === id)?.gross != null);
    if (complete) {
      thru = hole.number;
      const bucket = hole.number <= 6 ? 0 : hole.number <= 12 ? 1 : 2;
      sixResults[bucket].pair1 += p1 || 0;
      sixResults[bucket].pair2 += p2 || 0;
    }
    holeRows.push({
      hole: hole.number,
      complete,
      pairing,
      pair1Score: p1,
      pair2Score: p2,
      players: results,
      countBest: 1,
      countingPlayerIds: [],
    });
  }

  const ids = group.playerIds;
  const [a, b, c, d] = ids;
  const named = (x, y) => `${playerById(players, x)?.name || '?'} & ${playerById(players, y)?.name || '?'}`;

  return {
    groupId: group.id,
    thru,
    holes: holeRows,
    sixes: sixResults,
    pairs: [
      { id: `${group.id}-ab`, name: named(a, b), total: sixResults[0].pair1, thru },
      { id: `${group.id}-cd`, name: named(c, d), total: sixResults[0].pair2, thru },
      { id: `${group.id}-ac`, name: named(a, c), total: sixResults[1].pair1, thru },
      { id: `${group.id}-bd`, name: named(b, d), total: sixResults[1].pair2, thru },
      { id: `${group.id}-ad`, name: named(a, d), total: sixResults[2].pair1, thru },
      { id: `${group.id}-bc`, name: named(b, c), total: sixResults[2].pair2, thru },
    ],
  };
}

export function scoreRound({
  format,
  holes,
  players,
  groups,
  scores,
  teamHoles = [],
  maxHole = 18,
  blackoutAfterHole = null,
  revealed = true,
}) {
  const visibleMax = revealed || !blackoutAfterHole ? maxHole : Math.min(maxHole, blackoutAfterHole);
  const resolvedScores = applyGhostScores({
    players,
    holes,
    scores,
    groups,
    format,
    maxHole: 18,
  });
  const scoreMap = holeScoreMap(resolvedScores);
  const teamMap = teamHoleMap(teamHoles);

  const groupResults = [];
  const entries = [];
  const inFourballByGroup = {};

  for (const group of groups) {
    const sideCompFormat = sideCompFromLegacy(group);
    if (sideCompFormat !== SIDE_COMP_OFF || group.inFourballPairs) {
      inFourballByGroup[group.id] = scoreInFourballPairs({
        group: { ...group, sideCompFormat },
        players,
        holes,
        scores: scoreMap,
        format,
        maxHole: 18,
      });
    }
    const drives = driveCounts(group, resolvedScores, 18);
    const minDrives = format.minDrives || 0;
    const driveTracker = group.playerIds
      .filter((id) => !playerById(players, id)?.isGhost)
      .map((id) => {
        const used = drives[id] || 0;
        return {
          playerId: id,
          name: playerById(players, id)?.name,
          used,
          required: minDrives,
          met: minDrives ? used >= minDrives : true,
          label: minDrives ? `${used}/${minDrives}${used >= minDrives ? ' met' : ''}` : `${used}`,
        };
      });

    const locked = !revealed && blackoutAfterHole
      ? groupHasLockedHoles(group, scores, teamHoles, blackoutAfterHole)
      : false;
    const thruVisible = thruHoleForGroup(group, holes, scoreMap, teamMap, format, visibleMax);
    const thruActual = thruHoleForGroup(group, holes, scoreMap, teamMap, format, 18);

    if (format.family === 'pairs_betterball') {
      const pairsRound = scorePairsBetterballGroup({ group, players, holes, scoreMap, maxHole: visibleMax });
      const thruVisible = pairsRound.thru;
      groupResults.push({
        ...pairsRound,
        name: group.name,
        driveTracker,
        locked,
        thru: thruVisible,
        thruActual: revealed ? pairsRound.thru : thruVisible,
        statusLabel: locked ? `Finished · 16–18 locked` : thruVisible >= visibleMax && visibleMax < 18 ? `Thru ${visibleMax}` : `Thru ${thruVisible}`,
      });
      for (const pair of pairsRound.pairs) {
        entries.push({
          id: pair.id,
          name: pair.name,
          groupId: group.id,
          groupName: group.name,
          total: pair.total,
          thru: pair.thru,
          locked,
          lowestWins: false,
        });
      }
      continue;
    }

    if (format.family === 'vegas') {
      const vegas = scoreVegasGroup({ group, players, holes, scoreMap, format, maxHole: visibleMax });
      groupResults.push({
        ...vegas,
        name: group.name,
        driveTracker,
        locked,
        thru: thruVisible,
        thruActual: revealed ? thruActual : thruVisible,
        statusLabel: locked ? `Finished · 16–18 locked` : thruVisible >= visibleMax && visibleMax < 18 ? `Thru ${visibleMax}` : `Thru ${thruVisible}`,
      });
      for (const pair of vegas.pairs) {
        entries.push({
          id: pair.id,
          name: pair.name,
          groupId: group.id,
          groupName: group.name,
          total: pair.total,
          thru: pair.thru,
          locked,
          lowestWins: true,
        });
      }
      continue;
    }

    if (format.family === 'sixes') {
      const sixes = scoreSixesGroup({ group, players, holes, scoreMap, maxHole: visibleMax });
      groupResults.push({
        ...sixes,
        name: group.name,
        driveTracker,
        locked,
        thru: thruVisible,
        statusLabel: locked ? `Finished · 16–18 locked` : `Thru ${thruVisible}`,
      });
      const sixPoints = sixes.sixes.reduce((sum, block) => {
        if (block.pair1 > block.pair2) return sum + 1;
        if (block.pair2 > block.pair1) return sum - 1;
        return sum;
      }, 0);
      entries.push({
        id: group.id,
        name: group.name,
        groupId: group.id,
        total: sixPoints,
        thru: sixes.thru,
        locked,
        lowestWins: false,
        detail: sixes.sixes,
      });
      continue;
    }

    const holeRows = [];
    let total = 0;
    for (const hole of holes) {
      if (hole.number > visibleMax) break;
      const row = scoreTeamHole({ format, hole, group, players, scoreMap, teamMap });
      holeRows.push(row);
      if (row.complete && row.holeScore != null) {
        total += row.holeScore;
      }
    }

    if (format.competition === 'singles') {
      for (const pid of group.playerIds) {
        const player = playerById(players, pid);
        let playerTotal = 0;
        let thru = 0;
        const playerHoles = [];
        for (const hole of holes) {
          if (hole.number > visibleMax) break;
          const result = playerHoleResult(player, hole, scoreMap.get(`${pid}:${hole.number}`), pid);
          playerHoles.push(result);
          if (result.gross == null) break;
          thru = hole.number;
          playerTotal += format.scoring === 'stroke' ? result.net : result.points;
        }
        entries.push({
          id: pid,
          name: player?.name,
          groupId: group.id,
          groupName: group.name,
          total: playerTotal,
          thru,
          locked,
          lowestWins: format.lowestWins,
          playingHandicap: player?.playingHandicap,
          playingHandicapManual: Boolean(player?.playingHandicapManual),
        });
        groupResults.push({
          groupId: `${group.id}:${pid}`,
          name: player?.name,
          holes: playerHoles,
          total: playerTotal,
          thru,
          locked,
        });
      }
      continue;
    }

    groupResults.push({
      groupId: group.id,
      name: group.name,
      holes: holeRows,
      total,
      thru: thruVisible,
      thruActual: revealed ? thruActual : thruVisible,
      locked,
      driveTracker,
      teamPlayingHandicap: group.teamPlayingHandicap ?? null,
      statusLabel: locked
        ? 'Finished · 16–18 locked'
        : `Thru ${thruVisible}`,
    });

    entries.push({
      id: group.id,
      name: group.name,
      groupId: group.id,
      total,
      thru: thruVisible,
      locked,
      lowestWins: format.lowestWins,
      driveTracker,
    });
  }

  const lowestWins = Boolean(format.lowestWins);
  entries.sort((a, b) => {
    if (a.thru === 0 && b.thru !== 0) return 1;
    if (b.thru === 0 && a.thru !== 0) return -1;
    if (a.thru !== b.thru) return b.thru - a.thru;
    if (lowestWins) {
      if (a.total !== b.total) return a.total - b.total;
    } else if (a.total !== b.total) {
      return b.total - a.total;
    }
    return 0;
  });

  entries.forEach((entry, index) => {
    entry.position = index + 1;
  });

  return {
    format,
    maxHole: visibleMax,
    blackoutActive: Boolean(!revealed && blackoutAfterHole),
    blackoutAfterHole,
    revealed,
    lowestWins,
    entries,
    groups: groupResults,
    resolvedScores,
    inFourballByGroup,
  };
}

export function attachTeamHandicaps(groups, players, format) {
  if (format.family !== 'scramble') return groups;
  return groups.map((group) => {
    const members = group.playerIds
      .map((id) => playerById(players, id))
      .filter(Boolean);
    const handicaps = members.map((p) => p.courseHandicap);
    let teamPlayingHandicap;
    if (format.scrambleUseTeamSplit === false) {
      const playing = members.map((p) => Number(p.playingHandicap) || 0);
      teamPlayingHandicap = playing.length
        ? roundHalfUp(playing.reduce((sum, value) => sum + value, 0) / playing.length)
        : 0;
    } else {
      teamPlayingHandicap = scrambleTeamHandicap(handicaps, format.scrambleAllowances);
    }
    return {
      ...group,
      teamPlayingHandicap,
    };
  });
}

export function publicLeaderboard(scored) {
  return {
    maxHole: scored.maxHole,
    blackoutActive: scored.blackoutActive,
    blackoutAfterHole: scored.blackoutAfterHole,
    revealed: scored.revealed,
    lowestWins: scored.lowestWins,
    entries: scored.entries.map((e) => ({
      id: e.id,
      name: e.name,
      groupId: e.groupId,
      groupName: e.groupName,
      total: e.total,
      thru: e.thru,
      locked: e.locked,
      position: e.position,
      playingHandicap: e.playingHandicap,
      playingHandicapManual: Boolean(e.playingHandicapManual),
      driveTracker: e.driveTracker,
      detail: e.detail,
    })),
    groups: scored.groups.map((g) => ({
      groupId: g.groupId,
      name: g.name,
      thru: g.thru,
      locked: g.locked,
      statusLabel: g.statusLabel,
      total: g.total,
      driveTracker: g.driveTracker,
      pairs: g.pairs,
      sixes: g.sixes,
      holes: scored.revealed || !scored.blackoutActive
        ? g.holes
        : (g.holes || []).filter((h) => (h.hole || h.number) <= scored.maxHole),
    })),
  };
}
