import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.js';
import { openDatabase } from '../server/db.js';
import { parseFormat } from '../server/scoring/parser.js';
import { scoreRound, scoreSideCompetition } from '../server/scoring/engine.js';
import {
  holeMatchPlayResult,
  matchPlayMatchStatus,
  pairBestNet,
  pairCombinedStableford,
  scoreSideCompetition as scoreSideHoles,
} from '../server/sideComp.js';

const holes = Array.from({ length: 18 }, (_, i) => ({
  number: i + 1,
  par: 4,
  strokeIndex: i + 1,
}));

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      resolve({ server, url: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

async function withServer(fn) {
  const dbPath = path.join(os.tmpdir(), `foremat-side-${Date.now()}-${Math.random()}.db`);
  const db = openDatabase(dbPath);
  const app = createApp(db);
  const { server, url } = await listen(app);
  try {
    await fn({ db, url });
  } finally {
    server.close();
    db.close();
    fs.rmSync(dbPath, { force: true });
    fs.rmSync(`${dbPath}-wal`, { force: true });
    fs.rmSync(`${dbPath}-shm`, { force: true });
  }
}

async function json(url, options) {
  const res = await fetch(url, options);
  const body = await res.json().catch(() => ({}));
  return { res, body };
}

function organiserHeaders(token) {
  return {
    'Content-Type': 'application/json',
    'x-organiser-token': token,
  };
}

function fieldPlayers(overrides = {}) {
  return [
    { id: 'a', name: 'A', playingHandicap: 0, courseHandicap: 0, ...overrides.a },
    { id: 'b', name: 'B', playingHandicap: 0, courseHandicap: 0, ...overrides.b },
    { id: 'c', name: 'C', playingHandicap: 0, courseHandicap: 0, ...overrides.c },
    { id: 'd', name: 'D', playingHandicap: 0, courseHandicap: 0, ...overrides.d },
  ];
}

function fillScores(groupId, ids, hole, grosses) {
  return ids.map((id, i) => ({
    roundId: 'r1',
    groupId,
    playerId: id,
    hole,
    gross: grosses[i],
    driveUsed: false,
  }));
}

function group(sideCompFormat) {
  return {
    id: 'g1',
    name: 'Fourball 1',
    playerIds: ['a', 'b', 'c', 'd'],
    pair1Ids: ['a', 'b'],
    pair2Ids: ['c', 'd'],
    sideCompFormat,
    inFourballPairs: sideCompFormat !== 'off',
  };
}

async function createFourPlayerRound(url, formatText) {
  const created = await json(`${url}/api/events`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Side comp day',
      pin: '2468',
      courseId: 'secret-valley',
      teeId: 'yellow-men',
      formatText,
      blackoutAfterHole: 15,
    }),
  });
  const headers = organiserHeaders(created.body.organiserToken);
  for (const [name, handicapIndex] of [['Ann', 8], ['Ben', 12], ['Cal', 16], ['Dee', 20]]) {
    await json(`${url}/api/events/${created.body.code}/players`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name, handicapIndex }),
    });
  }
  await json(`${url}/api/events/${created.body.code}/groups/auto`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ roundId: created.body.roundId }),
  });
  await json(`${url}/api/events/${created.body.code}/rounds/${created.body.roundId}/start`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ roundId: created.body.roundId }),
  });
  const event = await json(`${url}/api/events/${created.body.code}`, { headers });
  return { created: created.body, headers, event: event.body };
}

async function saveHole(url, code, roundId, groupRow, hole, grossByName, players) {
  return json(`${url}/api/events/${code}/scores`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      roundId,
      groupId: groupRow.id,
      hole,
      scores: groupRow.playerIds.map((playerId) => {
        const player = players.find((item) => item.id === playerId);
        return { playerId, gross: grossByName[player.name] };
      }),
    }),
  });
}

test('match play status covers square, dormie, early clinch and 18-hole results', () => {
  assert.equal(matchPlayMatchStatus({ pair1Wins: 0, pair2Wins: 0, holesPlayed: 4 }), 'All square');
  assert.equal(matchPlayMatchStatus({ pair1Wins: 2, pair2Wins: 0, holesPlayed: 16 }), 'Pair 1 · 2 up (dormie)');
  assert.equal(matchPlayMatchStatus({ pair1Wins: 3, pair2Wins: 0, holesPlayed: 16 }), 'Pair 1 wins 3&2');
  assert.equal(matchPlayMatchStatus({ pair1Wins: 2, pair2Wins: 0, holesPlayed: 17 }), 'Pair 1 wins 2&1');
  assert.equal(matchPlayMatchStatus({ pair1Wins: 1, pair2Wins: 0, holesPlayed: 18 }), 'Pair 1 wins 1 up');
  assert.equal(matchPlayMatchStatus({ pair1Wins: 2, pair2Wins: 0, holesPlayed: 18 }), 'Pair 1 wins 2 up');
  assert.equal(matchPlayMatchStatus({ pair1Wins: 9, pair2Wins: 9, holesPlayed: 18 }), 'Match halved');
  assert.equal(holeMatchPlayResult(7, 3, 4), 'Hole 7: Pair 1 won (net 3 vs net 4)');
  assert.equal(holeMatchPlayResult(7, 4, 4), 'Hole 7: Halved (net 4 each)');
});

test('pairs match play uses best net including a manual playing handicap', () => {
  const players = fieldPlayers({ a: { playingHandicap: 18 } });
  const scores = [
    ...fillScores('g1', ['a', 'b', 'c', 'd'], 1, [5, 6, 4, 5]),
  ];
  const live = scoreSideCompetition({
    group: group('pairs_match_play'),
    players,
    holes,
    scores,
    format: parseFormat('Fourball best 2 Stableford, 85% handicap'),
  });
  assert.equal(live.holes[0].pair1Score, 4);
  assert.equal(live.holes[0].pair2Score, 4);
  assert.equal(live.holes[0].holeResult, 'Hole 1: Halved (net 4 each)');
  assert.equal(live.matchStatus, 'All square');
});

test('pairs match play records hole wins, dormie and a 3&2 clinch', () => {
  const players = fieldPlayers();
  const scores = [];
  for (let hole = 1; hole <= 16; hole += 1) {
    const pair1Gross = hole <= 3 ? 3 : 4;
    scores.push(...fillScores('g1', ['a', 'b', 'c', 'd'], hole, [pair1Gross, 5, 4, 5]));
  }
  const live = scoreSideCompetition({
    group: group('pairs_match_play'),
    players,
    holes,
    scores,
    format: parseFormat('Fourball best 2 Stableford, 85% handicap'),
  });
  assert.equal(live.pair1Wins, 3);
  assert.equal(live.pair2Wins, 0);
  assert.equal(live.holesPlayed, 16);
  assert.equal(live.clinched, true);
  assert.equal(live.matchStatus, 'Pair 1 wins 3&2');
  assert.equal(live.holes[0].holeResult, 'Hole 1: Pair 1 won (net 3 vs net 4)');
});

test('pairs match play can finish 2&1, 1 up, 2 up or halved', () => {
  const players = fieldPlayers();
  const play = (winningHoles, holesToPlay) => {
    const scores = [];
    for (let hole = 1; hole <= holesToPlay; hole += 1) {
      const g = winningHoles.includes(hole) ? [3, 5, 4, 5] : [4, 5, 4, 5];
      scores.push(...fillScores('g1', ['a', 'b', 'c', 'd'], hole, g));
    }
    return scoreSideCompetition({
      group: group('pairs_match_play'),
      players,
      holes,
      scores,
      format: parseFormat('Singles Stableford, 95% handicap'),
    });
  };
  assert.equal(play([1, 2], 17).matchStatus, 'Pair 1 wins 2&1');
  assert.equal(play([1], 18).matchStatus, 'Pair 1 wins 1 up');
  assert.equal(play([1, 18], 18).matchStatus, 'Pair 1 wins 2 up');
  assert.equal(play([], 18).matchStatus, 'Match halved');
});

test('pairs betterball and combined Stableford score alongside fourball best 2', () => {
  const players = fieldPlayers();
  const scores = [
    ...fillScores('g1', ['a', 'b', 'c', 'd'], 1, [3, 5, 4, 6]),
    ...fillScores('g1', ['a', 'b', 'c', 'd'], 2, [4, 4, 5, 5]),
  ];
  const format = parseFormat('Fourball best 2 Stableford, 85% handicap, best two scores count');
  const main = scoreRound({
    format,
    holes,
    players,
    groups: [group('off')],
    scores,
    revealed: true,
  });
  const betterball = scoreSideCompetition({
    group: group('pairs_betterball_stableford'),
    players,
    holes,
    scores,
    format,
  });
  const combined = scoreSideCompetition({
    group: group('pairs_combined_stableford'),
    players,
    holes,
    scores,
    format,
  });
  assert.equal(main.entries.length, 1);
  assert.equal(betterball.pair1.total, 5);
  assert.equal(betterball.pair2.total, 3);
  assert.equal(betterball.matchStatus, 'Pair 1 · 5 pts · Pair 2 · 3 pts · Pair 1 by 2');
  assert.equal(combined.holes[0].pair1Score, 4);
  assert.equal(combined.holes[0].pair2Score, 2);
  assert.equal(combined.pair1.total, 8);
  assert.equal(combined.pair2.total, 4);
});

test('players can set, change and turn off a side competition without a PIN or losing scores', async () => {
  await withServer(async ({ db, url }) => {
    const { created, event } = await createFourPlayerRound(
      url,
      'Fourball best 2 Stableford, 85% handicap, best two scores count',
    );
    const groupRow = event.groups[0];
    const byName = Object.fromEntries(event.players.map((player) => [player.name, player]));
    await saveHole(url, created.code, created.roundId, groupRow, 1, { Ann: 4, Ben: 5, Cal: 4, Dee: 6 }, event.players);
    const before = await json(`${url}/api/events/${created.code}`);
    const beforeTotals = before.body.leaderboard.entries.map((entry) => entry.total);

    const enabled = await json(`${url}/api/events/${created.code}/pairs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roundId: created.roundId,
        groupId: groupRow.id,
        action: 'set-side-comp',
        sideCompFormat: 'pairs_match_play',
      }),
    });
    assert.equal(enabled.res.status, 200);
    assert.equal(enabled.body.groups[0].sideCompFormat, 'pairs_match_play');
    assert.equal(enabled.body.groups[0].sideComp.scoring, 'pairs_match_play');
    assert.equal(
      db.prepare('SELECT side_comp_format FROM groups WHERE id = ?').get(groupRow.id).side_comp_format,
      'pairs_match_play',
    );
    assert.deepEqual(enabled.body.leaderboard.entries.map((entry) => entry.total), beforeTotals);

    const switched = await json(`${url}/api/events/${created.code}/pairs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roundId: created.roundId,
        groupId: groupRow.id,
        action: 'set-side-comp',
        sideCompFormat: 'pairs_combined_stableford',
      }),
    });
    assert.equal(switched.body.groups[0].sideCompFormat, 'pairs_combined_stableford');
    const holeScores = switched.body.scores.filter((row) => row.hole === 1);
    assert.equal(holeScores.find((row) => row.playerId === byName.Ann.id).gross, 4);

    const repaired = await json(`${url}/api/events/${created.code}/pairs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roundId: created.roundId,
        groupId: groupRow.id,
        pair1: [byName.Ann.id, byName.Cal.id],
      }),
    });
    assert.deepEqual(repaired.body.groups[0].pair1, [byName.Ann.id, byName.Cal.id]);
    assert.equal(repaired.body.groups[0].sideCompFormat, 'pairs_combined_stableford');
    assert.equal(repaired.body.scores.find((row) => row.playerId === byName.Ann.id && row.hole === 1).gross, 4);
    assert.deepEqual(repaired.body.leaderboard.entries.map((entry) => entry.total), beforeTotals);

    const off = await json(`${url}/api/events/${created.code}/pairs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roundId: created.roundId,
        groupId: groupRow.id,
        action: 'set-side-comp',
        sideCompFormat: 'off',
      }),
    });
    assert.equal(off.body.groups[0].sideCompFormat, 'off');
    assert.equal(off.body.groups[0].sideComp, null);
    assert.equal(off.body.scores.find((row) => row.playerId === byName.Dee.id && row.hole === 1).gross, 6);
  });
});

test('own-card holes 16-18 keep side competition status while the board is locked', async () => {
  await withServer(async ({ url }) => {
    const { created, event } = await createFourPlayerRound(
      url,
      'Fourball best 2 Stableford, 85% handicap, best two scores count',
    );
    const groupRow = event.groups[0];
    await json(`${url}/api/events/${created.code}/pairs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roundId: created.roundId,
        groupId: groupRow.id,
        action: 'set-side-comp',
        sideCompFormat: 'pairs_match_play',
      }),
    });
    for (let hole = 1; hole <= 16; hole += 1) {
      await saveHole(url, created.code, created.roundId, groupRow, hole, { Ann: 4, Ben: 5, Cal: 4, Dee: 5 }, event.players);
    }
    const own = await json(`${url}/api/events/${created.code}?groupId=${groupRow.id}`);
    assert.equal(own.body.groups[0].sideComp.holesPlayed, 16);
    assert.equal(own.body.leaderboard.maxHole, 15);
    const other = await json(`${url}/api/events/${created.code}`);
    assert.equal(other.body.groups[0].sideComp.holesPlayed, 15);
  });
});

test('pair helpers still expose best net and combined points', () => {
  const results = [
    { playerId: 'a', gross: 5, net: 4, points: 2 },
    { playerId: 'b', gross: 6, net: 6, points: 0 },
    { playerId: 'c', gross: 4, net: 4, points: 2 },
    { playerId: 'd', gross: 5, net: 5, points: 1 },
  ];
  assert.equal(pairBestNet(results, ['a', 'b']), 4);
  assert.equal(pairCombinedStableford(results, ['c', 'd']), 3);
  assert.equal(typeof scoreSideHoles, 'function');
});
