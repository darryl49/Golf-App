import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { createApp } from '../server/app.js';
import { openDatabase } from '../server/db.js';
import { findCourse, findTee } from '../server/data/courses.js';
import { courseHandicap, playingHandicap, shotsOnHole, stablefordPoints } from '../server/scoring/handicap.js';
import {
  addSocietyMember,
  createSociety,
  createSocietyRound,
} from '../server/societyService.js';

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, url: `http://127.0.0.1:${port}` });
    });
  });
}

async function withServer(fn) {
  const dbPath = path.join(os.tmpdir(), `foremat-tee-${Date.now()}-${Math.random()}.db`);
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

async function scoreThroughHole(url, code, roundId, groupId, playerId, lastHole, gross = 5) {
  for (let hole = 1; hole <= lastHole; hole += 1) {
    const saved = await json(`${url}/api/events/${code}/scores`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roundId,
        groupId,
        hole,
        scores: [{ playerId, gross }],
      }),
    });
    assert.equal(saved.res.status, 200);
  }
}

async function startSecretValleyRound(url, db, teeId = 'white-men') {
  const society = createSociety(db, { name: 'Tee Society', pin: '1357' }).society;
  const members = [
    addSocietyMember(db, society, { name: 'Alistair Crowe', handicapIndex: 18 }),
    addSocietyMember(db, society, { name: 'Ben Hargreaves', handicapIndex: 12.4 }),
    addSocietyMember(db, society, { name: 'Callum Reid', handicapIndex: 16.7 }),
    addSocietyMember(db, society, { name: 'Dylan Moss', handicapIndex: 21.3 }),
  ];
  const created = createSocietyRound(db, society, {
    name: 'Wednesday Stableford',
    courseId: 'secret-valley',
    teeId,
    formatText: 'Singles Stableford, 95% handicap',
    playedOn: '2026-12-23',
    memberIds: members.map((member) => member.id),
  });
  const started = await json(`${url}/api/events/${created.code}/rounds/${created.roundId}/start`, {
    method: 'POST',
    headers: organiserHeaders(created.organiserToken),
    body: JSON.stringify({}),
  });
  assert.equal(started.res.status, 200);
  return { society, members, created, event: started.body };
}

function expectedHandicaps(handicapIndex, tee, allowance = 95) {
  const course = courseHandicap(handicapIndex, tee.slopeRating, tee.courseRating, tee.par);
  return {
    courseHandicap: course,
    playingHandicap: playingHandicap(course, allowance),
  };
}

test('switching the round tee recalculates handicaps from that tee and keeps hole scores', async () => {
  await withServer(async ({ db, url }) => {
    const { created, event } = await startSecretValleyRound(url, db, 'white-men');
    const player = event.players.find((item) => item.name === 'Alistair Crowe');
    const group = event.groups.find((item) => item.playerIds.includes(player.id));
    const white = findTee(findCourse('secret-valley'), 'white-men');
    const yellow = findTee(findCourse('secret-valley'), 'yellow-men');
    const red = findTee(findCourse('secret-valley'), 'red-women');

    await scoreThroughHole(url, created.code, created.roundId, group.id, player.id, 3);
    const beforeScores = (await json(`${url}/api/events/${created.code}`)).body.scores
      .filter((row) => row.playerId === player.id)
      .map((row) => ({ hole: row.hole, gross: row.gross }));

    const whiteExpected = expectedHandicaps(18, white);
    assert.equal(player.courseHandicap, whiteExpected.courseHandicap);
    assert.equal(player.playingHandicap, whiteExpected.playingHandicap);

    for (const tee of [yellow, red, white]) {
      const switched = await json(`${url}/api/events/${created.code}/rounds/${created.roundId}/tee`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ teeId: tee.id }),
      });
      assert.equal(switched.res.status, 200);
      assert.equal(switched.body.tee.id, tee.id);
      assert.equal(switched.body.tee.slopeRating, tee.slopeRating);
      assert.equal(switched.body.tee.courseRating, tee.courseRating);
      const next = switched.body.players.find((item) => item.id === player.id);
      const expected = expectedHandicaps(18, tee);
      assert.equal(next.courseHandicap, expected.courseHandicap);
      assert.equal(next.playingHandicap, expected.playingHandicap);
      assert.equal(next.teeId, tee.id);
      const afterScores = switched.body.scores
        .filter((row) => row.playerId === player.id)
        .map((row) => ({ hole: row.hole, gross: row.gross }));
      assert.deepEqual(afterScores, beforeScores);
      const hole = tee.holes[0];
      const shots = shotsOnHole(expected.playingHandicap, hole.strokeIndex);
      const scoredHole = switched.body.leaderboard.groups
        .find((item) => item.name === player.name)
        ?.holes.find((item) => item.hole === 1);
      assert.equal(scoredHole.gross, 5);
      assert.equal(scoredHole.shots, shots);
      assert.equal(scoredHole.points, stablefordPoints(5 - shots, hole.par));
    }
  });
});

test('Organiser setup can change tee during live play', async () => {
  await withServer(async ({ db, url }) => {
    const { created } = await startSecretValleyRound(url, db, 'yellow-men');
    const switched = await json(`${url}/api/events/${created.code}/setup`, {
      method: 'PUT',
      headers: organiserHeaders(created.organiserToken),
      body: JSON.stringify({ teeId: 'white-men', roundId: created.roundId }),
    });
    assert.equal(switched.res.status, 200);
    assert.equal(switched.body.round.teeId, 'white-men');
    const tee = findTee(findCourse('secret-valley'), 'white-men');
    const player = switched.body.players.find((item) => item.name === 'Alistair Crowe');
    assert.equal(player.courseHandicap, expectedHandicaps(18, tee).courseHandicap);
  });
});

test('per-player tee override uses that tee while others stay on the round tee', async () => {
  await withServer(async ({ db, url }) => {
    const { created, event } = await startSecretValleyRound(url, db, 'yellow-men');
    const player = event.players.find((item) => item.name === 'Alistair Crowe');
    const other = event.players.find((item) => item.name === 'Ben Hargreaves');
    const group = event.groups.find((item) => item.playerIds.includes(player.id));
    const yellow = findTee(findCourse('secret-valley'), 'yellow-men');
    const red = findTee(findCourse('secret-valley'), 'red-women');

    await scoreThroughHole(url, created.code, created.roundId, group.id, player.id, 2);

    const overridden = await json(`${url}/api/events/${created.code}/rounds/${created.roundId}/players/${player.id}/tee`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ teeId: 'red-women' }),
    });
    assert.equal(overridden.res.status, 200);
    const next = overridden.body.players.find((item) => item.id === player.id);
    const otherNext = overridden.body.players.find((item) => item.id === other.id);
    assert.equal(next.teeOverride, true);
    assert.equal(next.teeId, 'red-women');
    assert.equal(next.courseHandicap, expectedHandicaps(18, red).courseHandicap);
    assert.equal(next.playingHandicap, expectedHandicaps(18, red).playingHandicap);
    assert.equal(otherNext.teeOverride, false);
    assert.equal(otherNext.teeId, 'yellow-men');
    assert.equal(otherNext.courseHandicap, expectedHandicaps(12.4, yellow).courseHandicap);
    assert.equal(overridden.body.scores.find((row) => row.playerId === player.id && row.hole === 1).gross, 5);

    const redHole = red.holes.find((hole) => hole.number === 1);
    const shots = shotsOnHole(next.playingHandicap, redHole.strokeIndex);
    const scoredHole = overridden.body.leaderboard.groups
      .find((item) => item.name === player.name)
      ?.holes.find((item) => item.hole === 1);
    assert.equal(scoredHole.strokeIndex, redHole.strokeIndex);
    assert.equal(scoredHole.par, redHole.par);
    assert.equal(scoredHole.shots, shots);
    assert.equal(scoredHole.points, stablefordPoints(5 - shots, redHole.par));

    const reset = await json(`${url}/api/events/${created.code}/rounds/${created.roundId}/players/${player.id}/tee`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ useRoundTee: true }),
    });
    const restored = reset.body.players.find((item) => item.id === player.id);
    assert.equal(restored.teeOverride, false);
    assert.equal(restored.teeId, 'yellow-men');
    assert.equal(restored.courseHandicap, expectedHandicaps(18, yellow).courseHandicap);
  });
});

test('manual Playing Handicap override still wins after a tee change until reset', async () => {
  await withServer(async ({ db, url }) => {
    const { created, event } = await startSecretValleyRound(url, db, 'yellow-men');
    const player = event.players.find((item) => item.name === 'Alistair Crowe');
    const yellow = findTee(findCourse('secret-valley'), 'yellow-men');
    const white = findTee(findCourse('secret-valley'), 'white-men');

    const overridden = await json(`${url}/api/events/${created.code}/rounds/${created.roundId}/players/${player.id}/playing-handicap`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ manualPlayingHandicap: 8 }),
    });
    assert.equal(overridden.body.players.find((item) => item.id === player.id).playingHandicap, 8);

    const switched = await json(`${url}/api/events/${created.code}/rounds/${created.roundId}/tee`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ teeId: 'white-men' }),
    });
    const next = switched.body.players.find((item) => item.id === player.id);
    assert.equal(next.playingHandicap, 8);
    assert.equal(next.playingHandicapManual, true);
    assert.equal(next.courseHandicap, expectedHandicaps(18, white).courseHandicap);
    assert.equal(next.calculatedPlayingHandicap, expectedHandicaps(18, white).playingHandicap);

    const reset = await json(`${url}/api/events/${created.code}/rounds/${created.roundId}/players/${player.id}/playing-handicap`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ useCalculated: true }),
    });
    const restored = reset.body.players.find((item) => item.id === player.id);
    assert.equal(restored.playingHandicapManual, false);
    assert.equal(restored.playingHandicap, expectedHandicaps(18, white).playingHandicap);
    assert.notEqual(expectedHandicaps(18, white).playingHandicap, expectedHandicaps(18, yellow).playingHandicap);
  });
});

test('opening an older database adds per-player tees without wiping scores', () => {
  const dbPath = path.join(os.tmpdir(), `foremat-migrate-tee-${Date.now()}.db`);
  const raw = new Database(dbPath);
  raw.exec(`
    CREATE TABLE events (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      kind TEXT NOT NULL,
      organiser_pin TEXT NOT NULL,
      organiser_token TEXT NOT NULL,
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
    INSERT INTO players (id, event_id, name, handicap_index, is_ghost)
    VALUES ('p1', 'evt1', 'Alistair Crowe', 18, 0)
  `).run();
  raw.prepare(`
    INSERT INTO scores (round_id, group_id, player_id, hole, gross, drive_used, updated_at)
    VALUES ('rnd1', 'grp1', 'p1', 1, 4, 0, '2026-01-01')
  `).run();
  raw.close();

  const db = openDatabase(dbPath);
  const tables = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all().map((row) => row.name);
  assert.equal(tables.includes('round_player_tees'), true);
  assert.equal(db.prepare('SELECT gross FROM scores WHERE player_id = ?').get('p1').gross, 4);
  db.close();
  fs.rmSync(dbPath, { force: true });
  fs.rmSync(`${dbPath}-wal`, { force: true });
  fs.rmSync(`${dbPath}-shm`, { force: true });
});
