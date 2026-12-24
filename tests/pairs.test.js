import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { createApp } from '../server/app.js';
import { openDatabase } from '../server/db.js';
import { parseFormat } from '../server/scoring/parser.js';
import { scoreInFourballPairs, scoreRound } from '../server/scoring/engine.js';
import {
  matchPlayStatus,
  movePlayerToPair,
  pairsFromPair1,
} from '../server/pairs.js';

const holes = Array.from({ length: 18 }, (_, i) => ({
  number: i + 1,
  par: i === 2 || i === 7 || i === 11 || i === 15 ? 3 : 4,
  strokeIndex: i + 1,
}));

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, url: `http://127.0.0.1:${port}` });
    });
  });
}

async function withServer(fn) {
  const dbPath = path.join(os.tmpdir(), `foremat-pairs-${Date.now()}-${Math.random()}.db`);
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

function fieldPlayers() {
  return [
    { id: 'a', name: 'A', playingHandicap: 0, courseHandicap: 0 },
    { id: 'b', name: 'B', playingHandicap: 0, courseHandicap: 0 },
    { id: 'c', name: 'C', playingHandicap: 0, courseHandicap: 0 },
    { id: 'd', name: 'D', playingHandicap: 0, courseHandicap: 0 },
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

async function createFourPlayerRound(url, formatText) {
  const created = await json(`${url}/api/events`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Pairs day',
      pin: '2468',
      courseId: 'secret-valley',
      teeId: 'yellow-men',
      formatText,
      blackoutAfterHole: null,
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

async function saveHole(url, code, roundId, group, hole, grossByName, players) {
  return json(`${url}/api/events/${code}/scores`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      roundId,
      groupId: group.id,
      hole,
      scores: group.playerIds.map((playerId) => {
        const player = players.find((item) => item.id === playerId);
        return { playerId, gross: grossByName[player.name] };
      }),
    }),
  });
}

test('pair helpers pick Pair 1, move a player and report match status', () => {
  const ids = ['a', 'b', 'c', 'd'];
  assert.deepEqual(pairsFromPair1(ids, ['a', 'c']), { pair1: ['a', 'c'], pair2: ['b', 'd'] });
  assert.deepEqual(pairsFromPair1(ids, ['a', 'd']), { pair1: ['a', 'd'], pair2: ['b', 'c'] });
  assert.deepEqual(
    movePlayerToPair(ids, ['a', 'b'], ['c', 'd'], 'c', 1),
    { pair1: ['a', 'c'], pair2: ['b', 'd'] },
  );
  assert.equal(matchPlayStatus(0, 0), 'All square');
  assert.equal(matchPlayStatus(1, 0), 'Pair 1 · 1 up');
  assert.equal(matchPlayStatus(0, 2), 'Pair 2 · 2 up');
});

test('Pairs betterball and Vegas use the selected Pair 1 and Pair 2', () => {
  const players = fieldPlayers();
  const groups = [{
    id: 'g1',
    name: 'Fourball 1',
    playerIds: ['a', 'b', 'c', 'd'],
    pair1Ids: ['a', 'c'],
    pair2Ids: ['b', 'd'],
    inFourballPairs: true,
  }];
  const scores = fillScores('g1', ['a', 'b', 'c', 'd'], 1, [3, 5, 4, 6]);

  const betterball = scoreRound({
    format: parseFormat('Pairs betterball Stableford, 4BBB, 85% handicap'),
    holes,
    players,
    groups,
    scores,
    revealed: true,
  });
  const betterHole = betterball.groups[0].holes[0];
  assert.deepEqual(betterHole.pair1.playerIds, ['a', 'c']);
  assert.deepEqual(betterHole.pair2.playerIds, ['b', 'd']);
  assert.equal(betterHole.pair1.holeScore, 3);
  assert.equal(betterHole.pair2.holeScore, 1);
  assert.equal(betterball.entries.find((entry) => entry.name === 'A & C').total, 3);

  const vegas = scoreRound({
    format: parseFormat('Vegas pairs, birdie flip, lowest total wins'),
    holes,
    players,
    groups,
    scores,
    revealed: true,
  });
  assert.deepEqual(vegas.groups[0].holes[0].pair1.playerIds, ['a', 'c']);
  assert.deepEqual(vegas.groups[0].pairs[0].playerIds, ['a', 'c']);
  assert.equal(vegas.entries.some((entry) => entry.name === 'A & C'), true);
});

test('in-fourball pairs scores a side match without changing a singles leaderboard', () => {
  const players = fieldPlayers();
  const groups = [{
    id: 'g1',
    name: 'Fourball 1',
    playerIds: ['a', 'b', 'c', 'd'],
    pair1Ids: ['a', 'd'],
    pair2Ids: ['b', 'c'],
    inFourballPairs: true,
  }];
  const scores = [
    ...fillScores('g1', ['a', 'b', 'c', 'd'], 1, [3, 5, 4, 4]),
    ...fillScores('g1', ['a', 'b', 'c', 'd'], 2, [4, 4, 5, 6]),
  ];
  const scored = scoreRound({
    format: parseFormat('Singles Stableford, 95% handicap'),
    holes,
    players,
    groups,
    scores,
    revealed: true,
  });
  assert.equal(scored.entries.length, 4);
  assert.equal(scored.entries.every((entry) => ['A', 'B', 'C', 'D'].includes(entry.name)), true);
  const live = scored.inFourballByGroup.g1;
  assert.equal(live.pair1.total, 5);
  assert.equal(live.pair2.total, 4);
  assert.equal(live.matchStatus, 'Pair 1 · 5 pts · Pair 2 · 4 pts · Pair 1 by 1');
  assert.equal(live.holes[0].pair1Score, 3);
  assert.match(live.holes[1].status, /Pair 1 by 1/);

  const fourball = scoreInFourballPairs({
    group: groups[0],
    players,
    holes,
    scores,
    format: parseFormat('Fourball best 2 Stableford, 85% handicap'),
  });
  assert.equal(fourball.matchStatus, 'Pair 1 · 5 pts · Pair 2 · 4 pts · Pair 1 by 1');
});

test('players can select pairs without the Organiser PIN and scores stay on the card', async () => {
  await withServer(async ({ url }) => {
    const { created, event } = await createFourPlayerRound(
      url,
      'Pairs betterball Stableford, 4BBB, A&B vs C&D, 85% handicap',
    );
    const group = event.groups[0];
    const byName = Object.fromEntries(event.players.map((player) => [player.name, player]));
    await saveHole(url, created.code, created.roundId, group, 1, { Ann: 4, Ben: 5, Cal: 4, Dee: 6 }, event.players);

    const blocked = await json(`${url}/api/events/${created.code}/fourballs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'swap', groupId: group.id, slotA: 0, slotB: 2 }),
    });
    assert.equal(blocked.res.status, 403);

    const selected = await json(`${url}/api/events/${created.code}/pairs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roundId: created.roundId,
        groupId: group.id,
        pair1: [byName.Ann.id, byName.Cal.id],
      }),
    });
    assert.equal(selected.res.status, 200);
    const updated = selected.body.groups[0];
    assert.deepEqual(updated.pair1, [byName.Ann.id, byName.Cal.id]);
    assert.deepEqual(updated.pair2, [byName.Ben.id, byName.Dee.id]);
    assert.deepEqual(updated.playerIds.slice(0, 2), [byName.Ann.id, byName.Cal.id]);

    const after = await json(`${url}/api/events/${created.code}?groupId=${group.id}`);
    const holeScores = after.body.scores.filter((row) => row.hole === 1);
    assert.equal(holeScores.find((row) => row.playerId === byName.Ann.id).gross, 4);
    assert.equal(holeScores.find((row) => row.playerId === byName.Cal.id).gross, 4);
    const pairNames = after.body.leaderboard.entries.map((entry) => entry.name).sort();
    assert.deepEqual(pairNames, ['Ann & Cal', 'Ben & Dee']);
    assert.equal(after.body.groups[0].inFourball.matchStatus, 'Pair 1 · 1 up');

    const swapped = await json(`${url}/api/events/${created.code}/pairs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roundId: created.roundId,
        groupId: group.id,
        playerId: byName.Dee.id,
        pair: 1,
      }),
    });
    assert.deepEqual([...swapped.body.groups[0].pair1].sort(), [byName.Ann.id, byName.Dee.id].sort());
    assert.deepEqual([...swapped.body.groups[0].pair2].sort(), [byName.Cal.id, byName.Ben.id].sort());
  });
});

test('Vegas pairs follow a Pair 1 versus Pair 2 change', async () => {
  await withServer(async ({ url }) => {
    const { created, event } = await createFourPlayerRound(
      url,
      'Vegas pairs, A&B vs C&D, birdie flip, lowest total wins',
    );
    const group = event.groups[0];
    const byName = Object.fromEntries(event.players.map((player) => [player.name, player]));
    await saveHole(url, created.code, created.roundId, group, 1, { Ann: 4, Ben: 5, Cal: 4, Dee: 6 }, event.players);

    const selected = await json(`${url}/api/events/${created.code}/pairs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roundId: created.roundId,
        groupId: group.id,
        pair1: [byName.Ann.id, byName.Dee.id],
      }),
    });
    assert.deepEqual(selected.body.groups[0].pair1, [byName.Ann.id, byName.Dee.id]);
    const names = selected.body.leaderboard.entries.map((entry) => entry.name).sort();
    assert.deepEqual(names, ['Ann & Dee', 'Ben & Cal']);
    assert.ok(selected.body.groups[0].inFourball);
  });
});

test('Singles and Fourball best 2 can run in-fourball pairs without changing the main board', async () => {
  await withServer(async ({ url }) => {
    const singles = await createFourPlayerRound(url, 'Singles Stableford, 95% handicap');
    const group = singles.event.groups[0];
    const byName = Object.fromEntries(singles.event.players.map((player) => [player.name, player]));
    await saveHole(url, singles.created.code, singles.created.roundId, group, 1, { Ann: 4, Ben: 5, Cal: 4, Dee: 6 }, singles.event.players);

    const before = await json(`${url}/api/events/${singles.created.code}`);
    const beforeTotals = Object.fromEntries(before.body.leaderboard.entries.map((entry) => [entry.name, entry.total]));

    const enabled = await json(`${url}/api/events/${singles.created.code}/pairs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roundId: singles.created.roundId,
        groupId: group.id,
        pair1: [byName.Ann.id, byName.Dee.id],
        action: 'set-side-comp',
        sideCompFormat: 'pairs_betterball_stableford',
      }),
    });
    const withPairs = await json(`${url}/api/events/${singles.created.code}/pairs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roundId: singles.created.roundId,
        groupId: group.id,
        pair1: [byName.Ann.id, byName.Dee.id],
      }),
    });
    assert.equal(withPairs.body.groups[0].sideCompFormat, 'pairs_betterball_stableford');
    assert.equal(withPairs.body.groups[0].inFourball.scoring, 'pairs_betterball_stableford');
    assert.equal(withPairs.body.leaderboard.entries.length, 4);
    const afterTotals = Object.fromEntries(withPairs.body.leaderboard.entries.map((entry) => [entry.name, entry.total]));
    assert.deepEqual(afterTotals, beforeTotals);
    assert.equal(enabled.res.status, 200);

    const bestTwo = await createFourPlayerRound(url, 'Fourball best 2 Stableford, 85% handicap, best two scores count');
    const bestGroup = bestTwo.event.groups[0];
    const bestNames = Object.fromEntries(bestTwo.event.players.map((player) => [player.name, player]));
    await saveHole(url, bestTwo.created.code, bestTwo.created.roundId, bestGroup, 1, { Ann: 4, Ben: 5, Cal: 4, Dee: 6 }, bestTwo.event.players);
    const bestBefore = await json(`${url}/api/events/${bestTwo.created.code}`);
    const toggled = await json(`${url}/api/events/${bestTwo.created.code}/pairs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roundId: bestTwo.created.roundId,
        groupId: bestGroup.id,
        pair1: [bestNames.Ann.id, bestNames.Cal.id],
        sideCompFormat: 'pairs_betterball_stableford',
      }),
    });
    assert.equal(toggled.body.groups[0].sideCompFormat, 'pairs_betterball_stableford');
    assert.deepEqual(toggled.body.groups[0].pair1, [bestNames.Ann.id, bestNames.Cal.id]);
    assert.equal(toggled.body.leaderboard.entries[0].total, bestBefore.body.leaderboard.entries[0].total);
    assert.equal(toggled.body.leaderboard.entries.length, bestBefore.body.leaderboard.entries.length);
  });
});

test('opening an older database adds pair columns without wiping rounds or scores', () => {
  const dbPath = path.join(os.tmpdir(), `foremat-migrate-pairs-${Date.now()}.db`);
  const raw = new Database(dbPath);
  raw.exec(`
    CREATE TABLE events (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      kind TEXT NOT NULL,
      organiser_pin TEXT NOT NULL,
      organiser_token TEXT NOT NULL,
      blackout_after_hole INTEGER,
      revealed INTEGER NOT NULL DEFAULT 0,
      current_round_id TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE rounds (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL,
      name TEXT NOT NULL,
      round_number INTEGER NOT NULL,
      course_id TEXT,
      tee_id TEXT,
      format_json TEXT NOT NULL,
      format_text TEXT
    );
    CREATE TABLE players (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL,
      name TEXT NOT NULL,
      handicap_index REAL NOT NULL,
      is_ghost INTEGER NOT NULL DEFAULT 0,
      ghost_rule TEXT,
      ghost_source_player_id TEXT
    );
    CREATE TABLE groups (
      id TEXT PRIMARY KEY,
      round_id TEXT NOT NULL,
      name TEXT NOT NULL,
      sort_order INTEGER NOT NULL,
      player_ids_json TEXT NOT NULL
    );
    CREATE TABLE scores (
      round_id TEXT NOT NULL,
      group_id TEXT NOT NULL,
      player_id TEXT NOT NULL,
      hole INTEGER NOT NULL,
      gross INTEGER,
      drive_used INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (round_id, player_id, hole)
    );
  `);
  raw.prepare(`
    INSERT INTO events (id, code, name, kind, organiser_pin, organiser_token, revealed, current_round_id, created_at)
    VALUES ('evt1', 'PAR-111', 'Old round', 'day', '2468', 'tok', 0, 'rnd1', '2026-01-01')
  `).run();
  raw.prepare(`
    INSERT INTO rounds (id, event_id, name, round_number, format_json, format_text)
    VALUES ('rnd1', 'evt1', 'Round 1', 1, '{}', 'Singles Stableford')
  `).run();
  raw.prepare(`
    INSERT INTO groups (id, round_id, name, sort_order, player_ids_json)
    VALUES ('grp1', 'rnd1', 'Fourball 1', 1, '["p1","p2","p3","p4"]')
  `).run();
  raw.prepare(`
    INSERT INTO scores (round_id, group_id, player_id, hole, gross, drive_used, updated_at)
    VALUES ('rnd1', 'grp1', 'p1', 1, 4, 0, '2026-01-01')
  `).run();
  raw.close();

  const db = openDatabase(dbPath);
  const columns = db.prepare('PRAGMA table_info(groups)').all().map((column) => column.name);
  assert.equal(columns.includes('pair1_ids_json'), true);
  assert.equal(columns.includes('pair2_ids_json'), true);
  assert.equal(columns.includes('in_fourball_pairs'), true);
  assert.equal(columns.includes('side_comp_format'), true);
  assert.equal(db.prepare('SELECT side_comp_format FROM groups WHERE id = ?').get('grp1').side_comp_format, 'off');
  assert.equal(db.prepare('SELECT player_ids_json FROM groups WHERE id = ?').get('grp1').player_ids_json, '["p1","p2","p3","p4"]');
  assert.equal(db.prepare('SELECT gross FROM scores WHERE player_id = ?').get('p1').gross, 4);
  db.close();
  fs.rmSync(dbPath, { force: true });
  fs.rmSync(`${dbPath}-wal`, { force: true });
  fs.rmSync(`${dbPath}-shm`, { force: true });
});
