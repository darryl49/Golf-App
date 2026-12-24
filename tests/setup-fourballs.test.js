import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { createApp } from '../server/app.js';
import { openDatabase } from '../server/db.js';
import {
  addSocietyMember,
  createSociety,
  createSocietyRound,
  listSocietyMembers,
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
  const dbPath = path.join(os.tmpdir(), `foremat-setup-${Date.now()}-${Math.random()}.db`);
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

async function createSetupEvent(url, extras = {}) {
  const created = await json(`${url}/api/events`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Thursday setup',
      pin: '2468',
      courseId: 'secret-valley',
      teeId: 'yellow-men',
      formatText: 'Vegas pairs, A&B vs C&D, birdie flip, lowest total wins',
      handicapAllowance: 90,
      blackoutAfterHole: 15,
      ...extras,
    }),
  });
  return created.body;
}

test('new rounds start in setup and keep format, course, allowance and blackout editable', async () => {
  await withServer(async ({ url }) => {
    const created = await createSetupEvent(url);
    const event = await json(`${url}/api/events/${created.code}`, {
      headers: organiserHeaders(created.organiserToken),
    });
    assert.equal(event.body.round.status, 'setup');
    assert.equal(event.body.round.format.family, 'vegas');
    assert.equal(event.body.round.pairFormat, true);
    assert.equal(event.body.course.id, 'secret-valley');
    assert.equal(event.body.event.blackoutAfterHole, 15);

    const formatted = await json(`${url}/api/events/${created.code}/format`, {
      method: 'PUT',
      headers: organiserHeaders(created.organiserToken),
      body: JSON.stringify({
        text: 'Pairs betterball Stableford, 4BBB, A&B vs C&D, 85% handicap',
        roundId: created.roundId,
        handicapAllowance: 80,
      }),
    });
    assert.equal(formatted.body.round.format.family, 'pairs_betterball');
    assert.equal(formatted.body.round.handicapAllowance, 80);
    assert.equal(formatted.body.round.status, 'setup');

    const setup = await json(`${url}/api/events/${created.code}/setup`, {
      method: 'PUT',
      headers: organiserHeaders(created.organiserToken),
      body: JSON.stringify({
        roundId: created.roundId,
        courseId: 'minthis',
        teeId: 'yellow-men',
        blackoutAfterHole: 16,
      }),
    });
    assert.equal(setup.body.course.id, 'minthis');
    assert.equal(setup.body.event.blackoutAfterHole, 16);

    const blocked = await json(`${url}/api/events/${created.code}/scores`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roundId: created.roundId, groupId: 'none', hole: 1, scores: [] }),
    });
    assert.equal(blocked.res.status, 409);

    const started = await json(`${url}/api/events/${created.code}/rounds/${created.roundId}/start`, {
      method: 'POST',
      headers: organiserHeaders(created.organiserToken),
      body: JSON.stringify({}),
    });
    assert.equal(started.body.round.status, 'live');
  });
});

test('organiser can allocate roster, trip and guest players into pair slots with handicaps', async () => {
  await withServer(async ({ db, url }) => {
    const society = createSociety(db, { name: 'Alloc Society', pin: '1357' }).society;
    const members = [
      addSocietyMember(db, society, { name: 'Alistair Crowe', handicapIndex: 8.4 }),
      addSocietyMember(db, society, { name: 'Ben Hargreaves', handicapIndex: 12.1 }),
      addSocietyMember(db, society, { name: 'Callum Reid', handicapIndex: 16.7 }),
      addSocietyMember(db, society, { name: 'Dylan Moss', handicapIndex: 21.3 }),
    ];
    const created = createSocietyRound(db, society, {
      name: 'Vegas setup',
      courseId: 'secret-valley',
      teeId: 'yellow-men',
      formatText: 'Vegas pairs, A&B vs C&D, 90% handicap, lowest total wins',
      memberIds: members.map((member) => member.id),
    });

    const before = await json(`${url}/api/events/${created.code}`, {
      headers: organiserHeaders(created.organiserToken),
    });
    assert.equal(before.body.round.status, 'setup');
    const group = before.body.groups[0];
    assert.equal(group.slots[0].label, 'A');
    assert.equal(group.slots[2].pair, 2);
    const first = before.body.players[0];
    assert.ok(first.courseHandicap !== undefined);
    assert.ok(first.playingHandicap !== undefined);

    const extra = await json(`${url}/api/events/${created.code}/fourballs`, {
      method: 'POST',
      headers: organiserHeaders(created.organiserToken),
      body: JSON.stringify({ action: 'add-group', roundId: created.roundId }),
    });
    assert.equal(extra.body.groups.length, 2);

    const swapped = await json(`${url}/api/events/${created.code}/fourballs`, {
      method: 'POST',
      headers: organiserHeaders(created.organiserToken),
      body: JSON.stringify({
        action: 'swap',
        roundId: created.roundId,
        groupId: group.id,
        slotA: 0,
        slotB: 2,
      }),
    });
    assert.equal(swapped.body.groups[0].playerIds[0], group.playerIds[2]);
    assert.equal(swapped.body.groups[0].pair1[0], group.playerIds[2]);

    const guestGroup = swapped.body.groups[1];
    const guest = await json(`${url}/api/events/${created.code}/fourballs`, {
      method: 'POST',
      headers: organiserHeaders(created.organiserToken),
      body: JSON.stringify({
        action: 'assign',
        roundId: created.roundId,
        groupId: guestGroup.id,
        name: 'Guest Player',
        handicapIndex: 14,
      }),
    });
    const guestPlayer = guest.body.players.find((player) => player.name === 'Guest Player');
    assert.ok(guestPlayer);
    assert.equal(guestPlayer.societyMemberId, null);
    assert.ok(guest.body.groups[1].playerIds.includes(guestPlayer.id));
    assert.equal(guestPlayer.playingHandicap, Math.round(guestPlayer.courseHandicap * 0.9));
  });
});

test('drop, substitute, move and Ghost fill keep the society roster intact', async () => {
  await withServer(async ({ db, url }) => {
    const society = createSociety(db, { name: 'Amend Society', pin: '1357' }).society;
    const members = [
      addSocietyMember(db, society, { name: 'Ewan Fraser', handicapIndex: 6.2 }),
      addSocietyMember(db, society, { name: 'Finlay Grant', handicapIndex: 11.8 }),
      addSocietyMember(db, society, { name: 'George Patel', handicapIndex: 14.5 }),
      addSocietyMember(db, society, { name: 'Hamish Boyd', handicapIndex: 18.9 }),
      addSocietyMember(db, society, { name: 'Iain McLeod', handicapIndex: 9.6 }),
      addSocietyMember(db, society, { name: 'James Whitaker', handicapIndex: 13.2 }),
      addSocietyMember(db, society, { name: 'Kieran Walsh', handicapIndex: 17.4 }),
    ];
    const created = createSocietyRound(db, society, {
      name: 'Amend day',
      formatText: 'Fourball best 2 Stableford, 85% handicap, best two scores count',
      memberIds: members.map((member) => member.id),
    });
    const event = await json(`${url}/api/events/${created.code}`, {
      headers: organiserHeaders(created.organiserToken),
    });
    const group1 = event.body.groups[0];
    const group2 = event.body.groups[1];
    const dropped = event.body.players.find((player) => player.id === group1.playerIds[0]);
    const mover = event.body.players.find((player) => player.id === group1.playerIds[1]);
    const lateMember = addSocietyMember(db, society, { name: 'Liam O\'Connor', handicapIndex: 22 });

    const droppedRes = await json(`${url}/api/events/${created.code}/fourballs`, {
      method: 'POST',
      headers: organiserHeaders(created.organiserToken),
      body: JSON.stringify({
        action: 'drop',
        roundId: created.roundId,
        groupId: group1.id,
        playerId: dropped.id,
        fillGhost: true,
      }),
    });
    assert.equal(droppedRes.body.groups[0].playerIds.includes(dropped.id), false);
    assert.equal(droppedRes.body.players.some((player) => player.isGhost && droppedRes.body.groups[0].playerIds.includes(player.id)), true);
    assert.equal(listSocietyMembers(db, society.id).some((member) => member.id === dropped.societyMemberId), true);
    assert.equal(droppedRes.body.players.some((player) => player.id === dropped.id), true);

    const ghost = droppedRes.body.players.find((player) => player.isGhost && droppedRes.body.groups[0].playerIds.includes(player.id));
    const replaced = await json(`${url}/api/events/${created.code}/fourballs`, {
      method: 'POST',
      headers: organiserHeaders(created.organiserToken),
      body: JSON.stringify({
        action: 'replace-ghost',
        roundId: created.roundId,
        groupId: group1.id,
        ghostPlayerId: ghost.id,
        replacementName: 'Late Arrival',
        replacementHandicapIndex: 15,
      }),
    });
    assert.equal(replaced.body.groups[0].playerIds.includes(ghost.id), false);
    assert.equal(replaced.body.players.some((player) => player.name === 'Late Arrival'), true);

    const moved = await json(`${url}/api/events/${created.code}/fourballs`, {
      method: 'POST',
      headers: organiserHeaders(created.organiserToken),
      body: JSON.stringify({
        action: 'move',
        roundId: created.roundId,
        playerId: mover.id,
        fromGroupId: group1.id,
        toGroupId: group2.id,
      }),
    });
    assert.equal(moved.body.groups.find((group) => group.id === group1.id).playerIds.includes(mover.id), false);
    assert.equal(moved.body.groups.find((group) => group.id === group2.id).playerIds.includes(mover.id), true);

    const currentGroup1 = moved.body.groups.find((group) => group.id === group1.id);
    const outgoing = currentGroup1.playerIds[0];
    const sub = await json(`${url}/api/events/${created.code}/fourballs`, {
      method: 'POST',
      headers: organiserHeaders(created.organiserToken),
      body: JSON.stringify({
        action: 'substitute',
        roundId: created.roundId,
        groupId: group1.id,
        playerId: outgoing,
        replacementPlayerId: dropped.id,
      }),
    });
    assert.equal(sub.body.groups.find((group) => group.id === group1.id).playerIds.includes(dropped.id), true);
    const withLate = await json(`${url}/api/events/${created.code}`, {
      headers: organiserHeaders(created.organiserToken),
    });
    assert.equal(withLate.body.unassignedMembers.some((member) => member.memberId === lateMember.id), true);
    const placed = await json(`${url}/api/events/${created.code}/fourballs`, {
      method: 'POST',
      headers: organiserHeaders(created.organiserToken),
      body: JSON.stringify({
        action: 'assign',
        roundId: created.roundId,
        groupId: group1.id,
        memberId: lateMember.id,
      }),
    });
    assert.equal(placed.body.players.some((player) => player.societyMemberId === lateMember.id), true);
    assert.equal(listSocietyMembers(db, society.id).length, 8);
  });
});

test('score-safe amendments preserve other players and require confirmation', async () => {
  await withServer(async ({ url }) => {
    const created = await createSetupEvent(url, {
      formatText: 'Fourball Shambles, 85% handicap, 3 drives each, best 2 stableford count',
    });
    const headers = organiserHeaders(created.organiserToken);
    const names = ['A Player', 'B Player', 'C Player', 'D Player'];
    let payload;
    for (const name of names) {
      payload = (await json(`${url}/api/events/${created.code}/players`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ name, handicapIndex: 12 }),
      })).body;
    }
    payload = (await json(`${url}/api/events/${created.code}/groups/auto`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ roundId: created.roundId }),
    })).body;
    await json(`${url}/api/events/${created.code}/rounds/${created.roundId}/start`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });

    const group = payload.groups[0];
    const keep = payload.players.find((player) => player.name === 'A Player');
    const drop = payload.players.find((player) => player.name === 'B Player');
    await json(`${url}/api/events/${created.code}/scores`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roundId: created.roundId,
        groupId: group.id,
        hole: 1,
        scores: payload.players.map((player) => ({ playerId: player.id, gross: player.id === keep.id ? 4 : 5 })),
      }),
    });

    const blocked = await json(`${url}/api/events/${created.code}/fourballs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'drop',
        roundId: created.roundId,
        groupId: group.id,
        playerId: drop.id,
      }),
    });
    assert.equal(blocked.res.status, 409);
    assert.equal(blocked.body.needsConfirm, true);

    const confirmed = await json(`${url}/api/events/${created.code}/fourballs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'drop',
        roundId: created.roundId,
        groupId: group.id,
        playerId: drop.id,
        confirm: true,
        fillGhost: true,
      }),
    });
    assert.equal(confirmed.res.status, 200);
    const keptScore = confirmed.body.scores.find((score) => score.playerId === keep.id && score.hole === 1);
    assert.equal(keptScore.gross, 4);
    assert.equal(confirmed.body.groups[0].playerIds.includes(drop.id), false);
    assert.equal(confirmed.body.players.some((player) => player.id === drop.id), true);
    assert.ok(confirmed.body.leaderboard.entries.length >= 1);
  });
});

test('legacy databases gain round status without losing existing scores', async () => {
  const dbPath = path.join(os.tmpdir(), `foremat-legacy-status-${Date.now()}.db`);
  const legacy = new Database(dbPath);
  legacy.exec(`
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
  legacy.prepare(`
    INSERT INTO events (id, code, name, kind, organiser_pin, organiser_token, blackout_after_hole, revealed, current_round_id, created_at)
    VALUES ('evt_legacy', 'PAR-111', 'Legacy day', 'day', '2468', 'tok', 15, 0, 'rnd_legacy', '2026-01-01T00:00:00.000Z')
  `).run();
  legacy.prepare(`
    INSERT INTO rounds (id, event_id, name, round_number, course_id, tee_id, format_json, format_text)
    VALUES ('rnd_legacy', 'evt_legacy', 'Society Round', 1, 'secret-valley', 'yellow-men', '{"family":"stableford","allowancePercent":95}', 'Singles Stableford')
  `).run();
  legacy.prepare(`
    INSERT INTO players (id, event_id, name, handicap_index, is_ghost)
    VALUES ('pl_legacy', 'evt_legacy', 'Legacy Player', 12, 0)
  `).run();
  legacy.prepare(`
    INSERT INTO scores (round_id, group_id, player_id, hole, gross, drive_used, updated_at)
    VALUES ('rnd_legacy', 'grp_legacy', 'pl_legacy', 1, 4, 0, '2026-01-01T00:00:00.000Z')
  `).run();
  legacy.close();

  const reopened = openDatabase(dbPath);
  const columns = reopened.prepare('PRAGMA table_info(rounds)').all().map((column) => column.name);
  assert.equal(columns.includes('status'), true);
  const round = reopened.prepare('SELECT status FROM rounds WHERE id = ?').get('rnd_legacy');
  assert.equal(round.status, 'live');
  const score = reopened.prepare('SELECT gross FROM scores WHERE player_id = ?').get('pl_legacy');
  assert.equal(score.gross, 4);
  reopened.close();
  fs.rmSync(dbPath, { force: true });
  fs.rmSync(`${dbPath}-wal`, { force: true });
  fs.rmSync(`${dbPath}-shm`, { force: true });
});
