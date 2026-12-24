import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { createApp } from '../server/app.js';
import { openDatabase } from '../server/db.js';
import { createDemoTrip } from '../server/demo.js';
import { shouldSkipEventRefresh, sessionForRoute } from '../client/src/eventRefresh.js';
import {
  clampHole,
  displayedGross,
  nextGrossValue,
  resolveScorecardGroup,
  resolveTeeHole,
  scorecardLoadState,
} from '../client/src/scorecardState.js';

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      resolve({ server, url: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

async function withServer(dbPath, setup, fn) {
  const db = openDatabase(dbPath);
  await setup?.(db);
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

test('event refresh never skips the first Scorecard load while a field is focused', () => {
  assert.equal(shouldSkipEventRefresh({ typing: true, hasData: false }), false);
  assert.equal(shouldSkipEventRefresh({ typing: true, hasData: true }), true);
  assert.equal(shouldSkipEventRefresh({ typing: false, hasData: false }), false);
});

test('opening a different event clears leftover fourball and round ids', () => {
  const next = sessionForRoute({
    code: 'PAR-482',
    groupId: 'grp_old',
    playerId: 'pl_old',
    roundId: 'rnd_old',
    organiserToken: 'tok',
  }, 'PAR-916');
  assert.equal(next.code, 'PAR-916');
  assert.equal(next.groupId, null);
  assert.equal(next.playerId, null);
  assert.equal(next.roundId, null);
  assert.equal(next.organiserToken, 'tok');
});

test('Scorecard load state never treats a finished payload as perpetual loading', () => {
  const session = { code: 'PAR-111', groupId: 'grp1' };
  assert.equal(scorecardLoadState({ data: null, session }), 'loading');
  assert.equal(scorecardLoadState({
    data: { groups: [], tee: { holes: [{ number: 1, par: 4 }] }, round: { format: { family: 'stableford' } } },
    session,
  }), 'no-groups');
  assert.equal(scorecardLoadState({
    data: { groups: [{ id: 'grp1', playerIds: [] }], tee: null, round: { format: { family: 'stableford' } } },
    session,
    group: { id: 'grp1', playerIds: [] },
  }), 'no-tee');
  assert.equal(scorecardLoadState({
    data: {
      groups: [{ id: 'grp1', playerIds: ['p1'] }],
      tee: { holes: [{ number: 1, par: 4 }] },
      round: { format: { family: 'stableford' } },
    },
    session: { groupId: 'stale' },
    group: null,
  }), 'join');

  const data = {
    groups: [{ id: 'grp1', playerIds: ['p1'] }],
    tee: { holes: [{ number: '1', par: 4 }] },
    round: { format: { family: 'stableford' } },
  };
  const group = resolveScorecardGroup(data, session);
  const teeHole = resolveTeeHole(data, 1);
  assert.equal(group.id, 'grp1');
  assert.equal(teeHole.par, 4);
  assert.equal(scorecardLoadState({ data, session, group, teeHole }), 'ready');
  assert.equal(clampHole(19), 18);
  assert.equal(clampHole(0), 1);
  assert.equal(nextGrossValue(null, 1, 5), 5);
  assert.equal(nextGrossValue(5, 1, 5), 6);
  assert.equal(displayedGross('p1', { draft: { p1: 6 }, serverScore: { gross: 4 } }), 6);

  const switched = resolveScorecardGroup(
    { groups: [{ id: 'grp-round-2', playerIds: ['p1'] }] },
    { groupId: 'grp-round-1', playerId: 'p1' },
  );
  assert.equal(switched.id, 'grp-round-2');
});

test('event payload still loads when a fourball references a missing player', async () => {
  const dbPath = path.join(os.tmpdir(), `foremat-scorecard-dangle-${Date.now()}.db`);
  await withServer(dbPath, (db) => {
    createDemoTrip(db);
    const group = db.prepare('SELECT * FROM groups LIMIT 1').get();
    const ids = JSON.parse(group.player_ids_json);
    ids[0] = 'pl_missing';
    db.prepare('UPDATE groups SET player_ids_json = ? WHERE id = ?').run(JSON.stringify(ids), group.id);
  }, async ({ url }) => {
    const res = await fetch(`${url}/api/events/PAR-482`);
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.groups.length > 0, true);
    assert.equal(Array.isArray(body.tee?.holes), true);
  });
});

test('event payload still loads for an empty fourball and a missing course card', async () => {
  const dbPath = path.join(os.tmpdir(), `foremat-scorecard-empty-${Date.now()}.db`);
  await withServer(dbPath, (db) => {
    createDemoTrip(db);
    const event = db.prepare('SELECT * FROM events WHERE code = ?').get('PAR-482');
    db.prepare('INSERT INTO groups (id, round_id, name, sort_order, player_ids_json) VALUES (?, ?, ?, ?, ?)')
      .run('grp_empty', event.current_round_id, 'Fourball empty', 99, '[]');
  }, async ({ url, db }) => {
    const empty = await fetch(`${url}/api/events/PAR-482`);
    const emptyBody = await empty.json();
    assert.equal(empty.status, 200);
    assert.equal(emptyBody.groups.some((group) => group.id === 'grp_empty'), true);

    db.prepare('UPDATE rounds SET course_id = ? WHERE event_id = (SELECT id FROM events WHERE code = ?)')
      .run('missing-course', 'PAR-482');
    const missing = await fetch(`${url}/api/events/PAR-482`);
    const missingBody = await missing.json();
    assert.equal(missing.status, 200);
    assert.equal(missingBody.tee, null);
  });
});

test('opening a pre-pair database still returns a Scorecard payload', async () => {
  const dbPath = path.join(os.tmpdir(), `foremat-scorecard-legacy-${Date.now()}.db`);
  const raw = new Database(dbPath);
  raw.exec(`
    CREATE TABLE events (
      id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, kind TEXT NOT NULL,
      organiser_pin TEXT NOT NULL, organiser_token TEXT NOT NULL, blackout_after_hole INTEGER,
      revealed INTEGER NOT NULL DEFAULT 0, current_round_id TEXT, created_at TEXT NOT NULL
    );
    CREATE TABLE rounds (
      id TEXT PRIMARY KEY, event_id TEXT NOT NULL, name TEXT NOT NULL, round_number INTEGER NOT NULL,
      course_id TEXT, tee_id TEXT, format_json TEXT NOT NULL, format_text TEXT
    );
    CREATE TABLE players (
      id TEXT PRIMARY KEY, event_id TEXT NOT NULL, name TEXT NOT NULL, handicap_index REAL NOT NULL,
      is_ghost INTEGER NOT NULL DEFAULT 0, ghost_rule TEXT, ghost_source_player_id TEXT
    );
    CREATE TABLE groups (
      id TEXT PRIMARY KEY, round_id TEXT NOT NULL, name TEXT NOT NULL, sort_order INTEGER NOT NULL, player_ids_json TEXT NOT NULL
    );
    CREATE TABLE scores (
      round_id TEXT NOT NULL, group_id TEXT NOT NULL, player_id TEXT NOT NULL, hole INTEGER NOT NULL,
      gross INTEGER, drive_used INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL,
      PRIMARY KEY (round_id, player_id, hole)
    );
    CREATE TABLE team_holes (
      round_id TEXT NOT NULL, group_id TEXT NOT NULL, hole INTEGER NOT NULL, gross INTEGER,
      drive_player_id TEXT, updated_at TEXT NOT NULL, PRIMARY KEY (round_id, group_id, hole)
    );
    CREATE TABLE presets (
      id TEXT PRIMARY KEY, event_id TEXT, name TEXT NOT NULL, format_text TEXT, format_json TEXT NOT NULL
    );
    CREATE TABLE courses (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, location TEXT, custom INTEGER NOT NULL DEFAULT 0, tees_json TEXT NOT NULL
    );
  `);
  raw.prepare(`
    INSERT INTO events (id, code, name, kind, organiser_pin, organiser_token, blackout_after_hole, revealed, current_round_id, created_at)
    VALUES ('evt1', 'PAR-111', 'Old trip', 'day', '2468', 'tok', 15, 0, 'rnd1', '2026-01-01')
  `).run();
  raw.prepare(`
    INSERT INTO rounds (id, event_id, name, round_number, course_id, tee_id, format_json, format_text)
    VALUES ('rnd1', 'evt1', 'Round 1', 1, 'secret-valley', 'yellow-men', ?, 'Singles Stableford, 95% handicap')
  `).run(JSON.stringify({ family: 'stableford', name: 'Stableford', competition: 'singles', allowancePercent: 95, scoring: 'stableford' }));
  raw.prepare(`INSERT INTO players (id, event_id, name, handicap_index, is_ghost) VALUES ('p1', 'evt1', 'Ann', 10, 0)`).run();
  raw.prepare(`INSERT INTO players (id, event_id, name, handicap_index, is_ghost) VALUES ('p2', 'evt1', 'Bea', 12, 0)`).run();
  raw.prepare(`INSERT INTO players (id, event_id, name, handicap_index, is_ghost) VALUES ('p3', 'evt1', 'Cara', 14, 0)`).run();
  raw.prepare(`INSERT INTO players (id, event_id, name, handicap_index, is_ghost) VALUES ('p4', 'evt1', 'Dee', 16, 0)`).run();
  raw.prepare(`INSERT INTO groups (id, round_id, name, sort_order, player_ids_json) VALUES ('grp1', 'rnd1', 'Fourball 1', 1, '["p1","p2","p3","p4"]')`).run();
  raw.prepare(`INSERT INTO scores (round_id, group_id, player_id, hole, gross, drive_used, updated_at) VALUES ('rnd1', 'grp1', 'p1', 1, 4, 0, '2026-01-01')`).run();
  raw.close();

  await withServer(dbPath, null, async ({ url, db }) => {
    const tables = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all().map((row) => row.name);
    assert.equal(tables.includes('round_handicap_overrides'), true);
    const res = await fetch(`${url}/api/events/PAR-111`);
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.tee.holes.length, 18);
    assert.equal(body.groups[0].playerIds.length, 4);
    assert.equal(body.players[0].playingHandicap != null, true);
    assert.equal(body.scores[0].gross, 4);
  });
});
