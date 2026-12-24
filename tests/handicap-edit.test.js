import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { createApp } from '../server/app.js';
import { openDatabase } from '../server/db.js';
import { parseHandicapIndex, parseManualPlayingHandicap } from '../server/handicapService.js';
import { courseHandicap, playingHandicap, shotsOnHole, stablefordPoints } from '../server/scoring/handicap.js';
import {
  addSocietyMember,
  createSociety,
  createSocietyRound,
  listSocietyMembers,
  updateSocietyMember,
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
  const dbPath = path.join(os.tmpdir(), `foremat-hcp-edit-${Date.now()}-${Math.random()}.db`);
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

async function startSinglesRound(url, db) {
  const society = createSociety(db, { name: 'Handicap Edit Society', pin: '1357' }).society;
  const members = [
    addSocietyMember(db, society, { name: 'Alistair Crowe', handicapIndex: 18 }),
    addSocietyMember(db, society, { name: 'Ben Hargreaves', handicapIndex: 12.4 }),
    addSocietyMember(db, society, { name: 'Callum Reid', handicapIndex: 16.7 }),
    addSocietyMember(db, society, { name: 'Dylan Moss', handicapIndex: 21.3 }),
  ];
  const created = createSocietyRound(db, society, {
    name: 'Wednesday Stableford',
    courseId: 'secret-valley',
    teeId: 'yellow-men',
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

test('plus handicaps and playing overrides parse cleanly', () => {
  assert.equal(parseHandicapIndex('14.2'), 14.2);
  assert.equal(parseHandicapIndex('-1.2'), -1.2);
  assert.equal(parseHandicapIndex('+1.2'), -1.2);
  assert.equal(parseManualPlayingHandicap(12), 12);
  assert.equal(parseManualPlayingHandicap('0'), 0);
  assert.throws(() => parseHandicapIndex('abc'), /Handicap Index/);
  assert.throws(() => parseManualPlayingHandicap(12.5), /whole number/);
});

test('amending Handicap Index recalculates handicaps and Stableford while keeping hole scores', async () => {
  await withServer(async ({ db, url }) => {
    const { created, event } = await startSinglesRound(url, db);
    const player = event.players.find((item) => item.name === 'Alistair Crowe');
    const group = event.groups.find((item) => item.playerIds.includes(player.id));
    const hole = event.tee.holes.find((item) => item.strokeIndex === 11);

    await scoreThroughHole(url, created.code, created.roundId, group.id, player.id, hole.number);
    const before = await json(`${url}/api/events/${created.code}?groupId=${group.id}`);
    const beforePoints = before.body.leaderboard.groups
      .find((item) => item.name === player.name)
      ?.holes.find((item) => item.hole === hole.number)?.points;
    assert.equal(before.body.scores.find((row) => row.playerId === player.id && row.hole === hole.number).gross, 5);

    const updated = await json(`${url}/api/events/${created.code}/players/${player.id}/handicap`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ handicapIndex: 10, roundId: created.roundId }),
    });
    assert.equal(updated.res.status, 200);
    const next = updated.body.players.find((item) => item.id === player.id);
    const expectedCourse = courseHandicap(10, updated.body.tee.slopeRating, updated.body.tee.courseRating, updated.body.tee.par);
    const expectedPlaying = playingHandicap(expectedCourse, 95);
    assert.equal(next.handicapIndex, 10);
    assert.equal(next.courseHandicap, expectedCourse);
    assert.equal(next.playingHandicap, expectedPlaying);
    assert.equal(updated.body.scores.find((row) => row.playerId === player.id && row.hole === hole.number).gross, 5);

    const shots = shotsOnHole(expectedPlaying, hole.strokeIndex);
    const expectedPoints = stablefordPoints(5 - shots, hole.par);
    const afterHole = updated.body.leaderboard.groups
      .find((item) => item.name === player.name)
      ?.holes.find((item) => item.hole === hole.number);
    assert.equal(afterHole.gross, 5);
    assert.equal(afterHole.shots, shots);
    assert.equal(afterHole.points, expectedPoints);
    if (beforePoints != null) assert.notEqual(afterHole.points, beforePoints);

    const member = listSocietyMembers(db, created.event.society_id).find((item) => item.name === 'Alistair Crowe');
    assert.equal(member.handicapIndex, 10);
  });
});

test('manual Playing Handicap override updates shots, Stableford and leaderboard, then resets', async () => {
  await withServer(async ({ db, url }) => {
    const { created, event } = await startSinglesRound(url, db);
    const player = event.players.find((item) => item.name === 'Alistair Crowe');
    const group = event.groups.find((item) => item.playerIds.includes(player.id));
    const hole = event.tee.holes.find((item) => item.strokeIndex === 11);
    const calculated = player.playingHandicap;

    await scoreThroughHole(url, created.code, created.roundId, group.id, player.id, hole.number);
    const beforeBoard = await json(`${url}/api/events/${created.code}?groupId=${group.id}`);
    const beforeTotal = beforeBoard.body.leaderboard.entries.find((item) => item.id === player.id).total;

    const overridden = await json(`${url}/api/events/${created.code}/rounds/${created.roundId}/players/${player.id}/playing-handicap`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ manualPlayingHandicap: 8 }),
    });
    assert.equal(overridden.res.status, 200);
    const next = overridden.body.players.find((item) => item.id === player.id);
    assert.equal(next.playingHandicap, 8);
    assert.equal(next.playingHandicapManual, true);
    assert.equal(next.calculatedPlayingHandicap, calculated);
    assert.equal(next.shots.find((item) => item.hole === hole.number).shots, shotsOnHole(8, hole.strokeIndex));
    assert.equal(overridden.body.scores.find((row) => row.playerId === player.id && row.hole === hole.number).gross, 5);

    const holeResult = overridden.body.leaderboard.groups
      .find((item) => item.name === player.name)
      ?.holes.find((item) => item.hole === hole.number);
    assert.equal(holeResult.shots, shotsOnHole(8, hole.strokeIndex));
    assert.equal(holeResult.points, stablefordPoints(5 - holeResult.shots, hole.par));
    const board = overridden.body.leaderboard.entries.find((item) => item.id === player.id);
    assert.equal(board.playingHandicap, 8);
    assert.equal(board.playingHandicapManual, true);
    assert.equal(typeof board.total, 'number');
    assert.notEqual(board.total, beforeTotal);

    const reset = await json(`${url}/api/events/${created.code}/rounds/${created.roundId}/players/${player.id}/playing-handicap`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ useCalculated: true }),
    });
    const restored = reset.body.players.find((item) => item.id === player.id);
    assert.equal(restored.playingHandicap, calculated);
    assert.equal(restored.playingHandicapManual, false);
    assert.equal(reset.body.scores.find((row) => row.playerId === player.id && row.hole === hole.number).gross, 5);
    const restoredHole = reset.body.leaderboard.groups
      .find((item) => item.name === player.name)
      ?.holes.find((item) => item.hole === hole.number);
    assert.equal(restoredHole.shots, shotsOnHole(calculated, hole.strokeIndex));
    assert.equal(reset.body.leaderboard.entries.find((item) => item.id === player.id).total, beforeTotal);
  });
});

test('society member Handicap Index editing updates the latest round and leaves earlier rounds alone', async () => {
  await withServer(async ({ db, url }) => {
    const createdSociety = createSociety(db, { name: 'Roster Handicap Society', pin: '2468' });
    const member = addSocietyMember(db, createdSociety.society, { name: 'Priya Shah', handicapIndex: 18 });
    const first = createSocietyRound(db, createdSociety.society, {
      courseId: 'secret-valley',
      formatText: 'Singles Stableford, 95% handicap',
      playedOn: '2026-12-16',
      memberIds: [member.id],
    });
    db.prepare(`UPDATE rounds SET status = 'live' WHERE id = ?`).run(first.roundId);
    const latest = createSocietyRound(db, createdSociety.society, {
      courseId: 'secret-valley',
      formatText: 'Singles Stableford, 95% handicap',
      playedOn: '2026-12-23',
      memberIds: [member.id],
    });

    const unlock = await json(`${url}/api/societies/${createdSociety.society.code}/admin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '2468' }),
    });
    const updated = await json(`${url}/api/societies/${createdSociety.society.code}/members/${member.id}`, {
      method: 'PUT',
      headers: organiserHeaders(unlock.body.organiserToken),
      body: JSON.stringify({ handicapIndex: '+1.2' }),
    });
    assert.equal(updated.res.status, 200);
    assert.equal(updated.body.members.find((item) => item.id === member.id).handicapIndex, -1.2);

    const past = db.prepare('SELECT handicap_index FROM players WHERE event_id = ?').get(first.event.id);
    const current = db.prepare('SELECT handicap_index FROM players WHERE event_id = ?').get(latest.event.id);
    assert.equal(past.handicap_index, 18);
    assert.equal(current.handicap_index, -1.2);

    updateSocietyMember(db, createdSociety.society, member.id, { handicapIndex: 9.4 });
    assert.equal(listSocietyMembers(db, createdSociety.society.id)[0].handicapIndex, 9.4);
    assert.equal(db.prepare('SELECT handicap_index FROM players WHERE event_id = ?').get(latest.event.id).handicap_index, 9.4);
  });
});

test('opening an older database adds playing handicap overrides without wiping scores', () => {
  const dbPath = path.join(os.tmpdir(), `foremat-migrate-hcp-${Date.now()}.db`);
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
  assert.equal(tables.includes('round_handicap_overrides'), true);
  assert.equal(db.prepare('SELECT gross FROM scores WHERE player_id = ?').get('p1').gross, 4);
  assert.equal(db.prepare('SELECT handicap_index FROM players WHERE id = ?').get('p1').handicap_index, 18);
  db.close();
  fs.rmSync(dbPath, { force: true });
  fs.rmSync(`${dbPath}-wal`, { force: true });
  fs.rmSync(`${dbPath}-shm`, { force: true });
});
