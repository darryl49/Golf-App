import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFormat } from '../server/scoring/parser.js';
import {
  countBestForHole,
  flipVegasNumber,
  scoreRound,
  vegasNumber,
  yellowBallPlayerId,
} from '../server/scoring/engine.js';

const holes = Array.from({ length: 18 }, (_, i) => ({
  number: i + 1,
  par: i === 2 || i === 7 || i === 11 || i === 15 ? 3 : 4,
  strokeIndex: i + 1,
}));

function players(list) {
  return list.map((p, i) => ({
    id: p.id || `p${i + 1}`,
    name: p.name || `P${i + 1}`,
    playingHandicap: p.ph ?? 0,
    courseHandicap: p.ch ?? p.ph ?? 0,
    isGhost: Boolean(p.ghost),
    ghostRule: p.ghostRule,
    ghostSourcePlayerId: p.source,
  }));
}

function fillScores(groupId, ids, hole, grosses, driveId) {
  return ids.map((id, i) => ({
    roundId: 'r1',
    groupId,
    playerId: id,
    hole,
    gross: grosses[i],
    driveUsed: id === driveId,
  }));
}

test('Vegas numbers are low-digit-first and flip reverses digits', () => {
  assert.equal(vegasNumber(4, 5), 45);
  assert.equal(vegasNumber(5, 4), 45);
  assert.equal(vegasNumber(3, 5), 35);
  assert.equal(flipVegasNumber(45), 54);
  assert.equal(flipVegasNumber(35), 53);
});

test('Vegas cumulative totals, birdie flip and lowest-wins ranking', () => {
  const format = parseFormat('Vegas pairs, birdie flip');
  const field = players([
    { id: 'a', name: 'A', ph: 0 },
    { id: 'b', name: 'B', ph: 0 },
    { id: 'c', name: 'C', ph: 0 },
    { id: 'd', name: 'D', ph: 0 },
    { id: 'e', name: 'E', ph: 0 },
    { id: 'f', name: 'F', ph: 0 },
    { id: 'g', name: 'G', ph: 0 },
    { id: 'h', name: 'H', ph: 0 },
  ]);
  const groups = [
    { id: 'g1', name: 'Fourball 1', playerIds: ['a', 'b', 'c', 'd'] },
    { id: 'g2', name: 'Fourball 2', playerIds: ['e', 'f', 'g', 'h'] },
  ];
  const scores = [
    ...fillScores('g1', ['a', 'b', 'c', 'd'], 1, [3, 5, 4, 5]),
    ...fillScores('g2', ['e', 'f', 'g', 'h'], 1, [4, 5, 4, 5]),
  ];
  const scored = scoreRound({ format, holes, players: field, groups, scores, maxHole: 18, revealed: true });
  const hole = scored.groups[0].holes[0];
  assert.equal(hole.pair1.raw, 35);
  assert.equal(hole.pair2.raw, 45);
  assert.equal(hole.pair1.birdie, true);
  assert.equal(hole.pair2.number, 54);
  assert.equal(hole.pair2.flipped, true);

  const totals = Object.fromEntries(scored.entries.map((e) => [e.name, e.total]));
  assert.equal(totals['A & B'], 35);
  assert.equal(totals['C & D'], 54);
  assert.equal(scored.lowestWins, true);
  assert.equal(scored.entries[0].total <= scored.entries[1].total, true);
  assert.equal(scored.entries[0].name, 'A & B');
});

test('Shambles tracks 3 drives each and counts best 2 Stableford', () => {
  const format = parseFormat('4-ball shambles, 3 drives each, best 2 stableford count');
  const field = players([
    { id: 'a', ph: 0 },
    { id: 'b', ph: 0 },
    { id: 'c', ph: 0 },
    { id: 'd', ph: 0 },
  ]);
  const groups = [{ id: 'g1', name: 'Fourball 1', playerIds: ['a', 'b', 'c', 'd'] }];
  const scores = [];
  // 12 holes: drives rotate so each player has 3
  for (let hole = 1; hole <= 12; hole += 1) {
    const ids = ['a', 'b', 'c', 'd'];
    const driver = ids[(hole - 1) % 4];
    scores.push(...fillScores('g1', ids, hole, [4, 5, 3, 6], driver));
  }
  const scored = scoreRound({ format, holes, players: field, groups, scores, revealed: true });
  const tracker = scored.groups[0].driveTracker;
  assert.equal(tracker.every((d) => d.used === 3 && d.met && d.label === '3/3 met'), true);

  const hole1 = scored.groups[0].holes[0];
  // gross 4,5,3,6 on par 4 → pts 2,1,3,0 → best 2 = 3+2 = 5
  assert.equal(hole1.holeScore, 5);
  assert.equal(hole1.countingPlayerIds.length, 2);
  assert.equal(hole1.countBest, 2);
});

test('Par-3 all-count overrides best 2', () => {
  const format = parseFormat('4-ball shambles, best 2 stableford count, all 4 on par 3s');
  assert.equal(countBestForHole(format, { number: 3, par: 3 }), 4);
  assert.equal(countBestForHole(format, { number: 1, par: 4 }), 2);

  const field = players([{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]);
  const groups = [{ id: 'g1', name: 'Fourball 1', playerIds: ['a', 'b', 'c', 'd'] }];
  const scores = fillScores('g1', ['a', 'b', 'c', 'd'], 3, [3, 3, 4, 2]);
  const scored = scoreRound({ format, holes, players: field, groups, scores, revealed: true });
  const hole = scored.groups[0].holes.find((h) => h.hole === 3);
  // par 3: 3,3,4,2 → pts 2,2,1,3 = 8
  assert.equal(hole.countBest, 4);
  assert.equal(hole.holeScore, 8);
});

test('Waltz 1-2-3 counts 1 then 2 then 3 scores', () => {
  const format = parseFormat('Waltz cha-cha-cha 1-2-3');
  assert.equal(countBestForHole(format, { number: 1, par: 4 }), 1);
  assert.equal(countBestForHole(format, { number: 2, par: 4 }), 2);
  assert.equal(countBestForHole(format, { number: 3, par: 3 }), 3);

  const field = players([{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]);
  const groups = [{ id: 'g1', name: 'Fourball 1', playerIds: ['a', 'b', 'c', 'd'] }];
  const scores = [
    ...fillScores('g1', ['a', 'b', 'c', 'd'], 1, [3, 4, 5, 6]),
    ...fillScores('g1', ['a', 'b', 'c', 'd'], 2, [3, 4, 5, 6]),
    ...fillScores('g1', ['a', 'b', 'c', 'd'], 3, [2, 3, 3, 4]),
  ];
  const scored = scoreRound({ format, holes, players: field, groups, scores, revealed: true });
  // hole 1 par 4: pts 3,2,1,0 → best 1 = 3
  assert.equal(scored.groups[0].holes[0].holeScore, 3);
  // hole 2: best 2 = 3+2 = 5
  assert.equal(scored.groups[0].holes[1].holeScore, 5);
  // hole 3 par 3: 2,3,3,4 → pts 3,2,2,1 → best 3 = 7
  assert.equal(scored.groups[0].holes[2].holeScore, 7);
});

test('Yellow Ball doubles the rotating player and adds best 1 other', () => {
  const format = parseFormat('Yellow ball');
  const ids = ['a', 'b', 'c', 'd'];
  assert.equal(yellowBallPlayerId(ids, 1), 'a');
  assert.equal(yellowBallPlayerId(ids, 2), 'b');

  const field = players(ids.map((id) => ({ id })));
  const groups = [{ id: 'g1', name: 'Fourball 1', playerIds: ids }];
  const scores = fillScores('g1', ids, 1, [3, 4, 5, 6]);
  const scored = scoreRound({ format, holes, players: field, groups, scores, revealed: true });
  // hole 1 yellow A: pts 3,2,1,0 → 3*2 + 2 = 8
  assert.equal(scored.groups[0].holes[0].yellowBallPlayerId, 'a');
  assert.equal(scored.groups[0].holes[0].holeScore, 8);
});

test('Multiplier multiplies the best 2 Stableford scores', () => {
  const format = parseFormat('Multiplier');
  const ids = ['a', 'b', 'c', 'd'];
  const field = players(ids.map((id) => ({ id })));
  const groups = [{ id: 'g1', name: 'Fourball 1', playerIds: ids }];
  const scores = fillScores('g1', ids, 1, [3, 4, 5, 6]);
  const scored = scoreRound({ format, holes, players: field, groups, scores, revealed: true });
  // pts 3 and 2 → 6
  assert.equal(scored.groups[0].holes[0].holeScore, 6);
});

test('Ghost Net Par, Blind Draw and Field Average fill missing cards', () => {
  const format = parseFormat('Fourball betterball Stableford, best 1 counts');
  const field = players([
    { id: 'a', ph: 0 },
    { id: 'b', ph: 0 },
    { id: 'c', ph: 0 },
    { id: 'ghost', name: 'Ghost', ph: 0, ghost: true, ghostRule: 'net_par' },
  ]);
  const groups = [{ id: 'g1', name: 'Fourball 1', playerIds: ['a', 'b', 'c', 'ghost'] }];
  const scores = fillScores('g1', ['a', 'b', 'c'], 1, [5, 5, 5]);
  const scored = scoreRound({ format, holes, players: field, groups, scores, revealed: true });
  const ghost = scored.resolvedScores.find((s) => s.playerId === 'ghost' && s.hole === 1);
  assert.equal(ghost.gross, 4);
  assert.equal(scored.groups[0].holes[0].holeScore, 2);

  const blindField = players([
    { id: 'a', ph: 0 },
    { id: 'ghost', ghost: true, ghostRule: 'blind_draw', source: 'a' },
  ]);
  const blind = scoreRound({
    format: parseFormat('Singles Stableford'),
    holes,
    players: blindField,
    groups: [{ id: 'g1', name: 'G', playerIds: ['a', 'ghost'] }],
    scores: [{ roundId: 'r1', groupId: 'g1', playerId: 'a', hole: 1, gross: 6, driveUsed: false }],
    revealed: true,
  });
  assert.equal(blind.resolvedScores.find((s) => s.playerId === 'ghost' && s.hole === 1).gross, 6);

  const avgField = players([
    { id: 'a', ph: 0 },
    { id: 'b', ph: 0 },
    { id: 'ghost', ghost: true, ghostRule: 'field_average' },
  ]);
  const avg = scoreRound({
    format: parseFormat('Singles Stableford'),
    holes,
    players: avgField,
    groups: [{ id: 'g1', name: 'G', playerIds: ['a', 'b', 'ghost'] }],
    scores: [
      { roundId: 'r1', groupId: 'g1', playerId: 'a', hole: 1, gross: 4, driveUsed: false },
      { roundId: 'r1', groupId: 'g1', playerId: 'b', hole: 1, gross: 6, driveUsed: false },
    ],
    revealed: true,
  });
  assert.equal(avg.resolvedScores.find((s) => s.playerId === 'ghost' && s.hole === 1).gross, 5);
});

test('blackout hides holes after the cut-off from leaderboard totals', () => {
  const format = parseFormat('Singles Stableford');
  const field = players([{ id: 'a', name: 'A', ph: 0 }]);
  const groups = [{ id: 'g1', name: 'Fourball 1', playerIds: ['a'] }];
  const scores = [];
  for (let hole = 1; hole <= 18; hole += 1) {
    scores.push({ roundId: 'r1', groupId: 'g1', playerId: 'a', hole, gross: 4, driveUsed: false });
  }
  const hidden = scoreRound({
    format,
    holes,
    players: field,
    groups,
    scores,
    blackoutAfterHole: 15,
    revealed: false,
  });
  assert.equal(hidden.maxHole, 15);
  assert.equal(hidden.entries[0].thru, 15);
  // Gross 4: par-4 holes score 2, par-3 holes (3, 8, 12) score 1. Thru 15 = 27.
  assert.equal(hidden.entries[0].total, 27);
  assert.equal(hidden.blackoutActive, true);

  const open = scoreRound({
    format,
    holes,
    players: field,
    groups,
    scores,
    blackoutAfterHole: 15,
    revealed: true,
  });
  assert.equal(open.entries[0].thru, 18);
  // Hole 16 is a par 3 (1 pt) plus holes 17–18 (2+2) = 32.
  assert.equal(open.entries[0].total, 32);
});

test('Pairs betterball Stableford counts the better A&B and C&D score', () => {
  const format = parseFormat('Pairs betterball Stableford, 4BBB, A&B vs C&D, 85% handicap');
  const field = players([
    { id: 'a', name: 'A', ph: 0 },
    { id: 'b', name: 'B', ph: 0 },
    { id: 'c', name: 'C', ph: 0 },
    { id: 'd', name: 'D', ph: 0 },
    { id: 'e', name: 'E', ph: 0 },
    { id: 'f', name: 'F', ph: 0 },
    { id: 'g', name: 'G', ph: 0 },
    { id: 'h', name: 'H', ph: 0 },
  ]);
  const groups = [
    { id: 'g1', name: 'Fourball 1', playerIds: ['a', 'b', 'c', 'd'] },
    { id: 'g2', name: 'Fourball 2', playerIds: ['e', 'f', 'g', 'h'] },
  ];
  const scores = [
    ...fillScores('g1', ['a', 'b', 'c', 'd'], 1, [3, 5, 4, 4]),
    ...fillScores('g2', ['e', 'f', 'g', 'h'], 1, [4, 6, 5, 5]),
  ];
  const scored = scoreRound({ format, holes, players: field, groups, scores, revealed: true });
  const hole = scored.groups[0].holes[0];
  // Hole 1 par 4: A 3pts, B 1pt → pair 3; C 2pts, D 2pts → pair 2 tied
  assert.equal(hole.pair1.holeScore, 3);
  assert.deepEqual(hole.pair1.countingPlayerIds, ['a']);
  assert.equal(hole.pair2.holeScore, 2);
  assert.equal(hole.pair2.tied, true);
  assert.deepEqual(hole.pair2.countingPlayerIds.sort(), ['c', 'd']);

  const totals = Object.fromEntries(scored.entries.map((e) => [e.name, e.total]));
  assert.equal(totals['A & B'], 3);
  assert.equal(totals['C & D'], 2);
  assert.equal(totals['E & F'], 2);
  assert.equal(totals['G & H'], 1);
  assert.equal(scored.lowestWins, false);
  assert.equal(scored.entries[0].name, 'A & B');
  assert.equal(scored.entries[0].total, 3);
});

test('Pairs betterball Stableford uses custom handicaps, standalone pairs and blackout', () => {
  const format = parseFormat('pairs betterball stableford, 75% handicap');
  assert.equal(format.allowancePercent, 75);

  const field = players([
    { id: 'a', name: 'A', ph: 18 },
    { id: 'b', name: 'B', ph: 0 },
  ]);
  const groups = [{ id: 'g1', name: 'Pair 1', playerIds: ['a', 'b'] }];
  const scores = [];
  for (let hole = 1; hole <= 18; hole += 1) {
    scores.push(...fillScores('g1', ['a', 'b'], hole, [5, 5]));
  }
  const open = scoreRound({ format, holes, players: field, groups, scores, revealed: true });
  // Hole 1 SI 1: A gets a shot, net 4 = 2 pts; B gross 5 = 1 pt. Better is 2.
  assert.equal(open.groups[0].holes[0].pair1.holeScore, 2);
  assert.deepEqual(open.groups[0].holes[0].pair1.countingPlayerIds, ['a']);
  assert.equal(open.entries.length, 1);
  assert.equal(open.entries[0].name, 'A & B');
  assert.equal(open.entries[0].thru, 18);

  const hidden = scoreRound({
    format,
    holes,
    players: field,
    groups,
    scores,
    blackoutAfterHole: 15,
    revealed: false,
  });
  assert.equal(hidden.maxHole, 15);
  assert.equal(hidden.entries[0].thru, 15);
  assert.equal(hidden.blackoutActive, true);
  assert.equal(hidden.entries[0].locked, true);
  assert.ok(hidden.entries[0].total < open.entries[0].total);
  assert.equal(hidden.groups[0].holes.every((hole) => hole.hole <= 15), true);
});

test('Fourball best 2 Stableford sums the top two scores with Ghost and no drives', () => {
  const format = parseFormat('Fourball best 2 Stableford, 85% handicap, best two scores count');
  assert.equal(format.requiresDrive, false);
  assert.equal(format.minDrives, 0);

  const field = players([
    { id: 'a', name: 'A', ph: 0 },
    { id: 'b', name: 'B', ph: 0 },
    { id: 'c', name: 'C', ph: 0 },
    { id: 'd', name: 'D', ph: 0 },
    { id: 'e', name: 'E', ph: 0 },
    { id: 'f', name: 'F', ph: 0 },
    { id: 'g', name: 'G', ph: 0 },
    { id: 'ghost', name: 'Ghost', ph: 0, ghost: true, ghostRule: 'net_par' },
  ]);
  const groups = [
    { id: 'g1', name: 'Fourball 1', playerIds: ['a', 'b', 'c', 'd'] },
    { id: 'g2', name: 'Fourball 2', playerIds: ['e', 'f', 'g', 'ghost'] },
  ];
  const scores = [];
  for (let hole = 1; hole <= 18; hole += 1) {
    scores.push(...fillScores('g1', ['a', 'b', 'c', 'd'], hole, [3, 4, 5, 6]));
    scores.push(...fillScores('g2', ['e', 'f', 'g'], hole, [5, 5, 5]));
  }
  const scored = scoreRound({ format, holes, players: field, groups, scores, revealed: true });
  const hole1 = scored.groups[0].holes[0];
  // pts 3,2,1,0 → best 2 = 5
  assert.equal(hole1.holeScore, 5);
  assert.deepEqual(hole1.countingPlayerIds, ['a', 'b']);
  assert.equal(hole1.countBest, 2);

  const ghostHole = scored.groups[1].holes[0];
  const ghost = scored.resolvedScores.find((row) => row.playerId === 'ghost' && row.hole === 1);
  assert.equal(ghost.gross, 4);
  // Ghost net par = 2 pts, others 1 pt → best 2 = 3
  assert.equal(ghostHole.holeScore, 3);
  assert.equal(ghostHole.countingPlayerIds.includes('ghost'), true);

  const totals = Object.fromEntries(scored.entries.map((entry) => [entry.name, entry.total]));
  assert.equal(totals['Fourball 1'] > totals['Fourball 2'], true);
  assert.equal(scored.entries[0].name, 'Fourball 1');
  assert.equal(scored.entries[0].thru, 18);
  assert.equal(scored.groups[0].driveTracker.every((row) => row.required === 0), true);

  const partialGhost = scoreRound({
    format,
    holes,
    players: field,
    groups: [{ id: 'g2', name: 'Fourball 2', playerIds: ['e', 'f', 'g', 'ghost'] }],
    scores: fillScores('g2', ['e', 'f', 'g'], 1, [5, 5, 5]),
    revealed: true,
  });
  assert.equal(partialGhost.entries[0].thru, 1);
  assert.equal(partialGhost.entries[0].total, 3);
});

test('Fourball best 2 Stableford respects custom handicap, par-3 all-count and blackout', () => {
  const format = parseFormat('fourball best two stableford, 90% handicap, all 4 on par 3s');
  assert.equal(format.allowancePercent, 90);
  assert.equal(format.par3AllCount, true);
  assert.equal(countBestForHole(format, { number: 3, par: 3 }), 4);
  assert.equal(countBestForHole(format, { number: 1, par: 4 }), 2);

  const field = players([
    { id: 'a', ph: 18 },
    { id: 'b', ph: 0 },
    { id: 'c', ph: 0 },
    { id: 'd', ph: 0 },
  ]);
  const groups = [{ id: 'g1', name: 'Fourball 1', playerIds: ['a', 'b', 'c', 'd'] }];
  const scores = [];
  for (let hole = 1; hole <= 18; hole += 1) {
    scores.push(...fillScores('g1', ['a', 'b', 'c', 'd'], hole, [5, 4, 4, 4]));
  }
  const open = scoreRound({ format, holes, players: field, groups, scores, revealed: true });
  // Hole 1 SI 1: A net 4 = 2 pts, others 2 pts → best 2 = 4
  assert.equal(open.groups[0].holes[0].holeScore, 4);
  // Hole 3 par 3 all count: A gross 5 with SI 3 shot → net 4 = 1; others gross 4 = 1; total 4
  const par3 = open.groups[0].holes.find((hole) => hole.hole === 3);
  assert.equal(par3.countBest, 4);
  assert.equal(par3.holeScore, 4);

  const hidden = scoreRound({
    format,
    holes,
    players: field,
    groups,
    scores,
    blackoutAfterHole: 15,
    revealed: false,
  });
  assert.equal(hidden.maxHole, 15);
  assert.equal(hidden.entries[0].thru, 15);
  assert.equal(hidden.blackoutActive, true);
  assert.ok(hidden.entries[0].total < open.entries[0].total);
  assert.equal(scoredLeaderboardHoles(hidden), true);
});

function scoredLeaderboardHoles(scored) {
  return scored.groups.every((group) => (group.holes || []).every((hole) => hole.hole <= scored.maxHole));
}
