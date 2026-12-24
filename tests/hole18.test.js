import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.js';
import { openDatabase } from '../server/db.js';
import { createDemoTrip } from '../server/demo.js';
import { parseFormat } from '../server/scoring/parser.js';
import { scoreRound } from '../server/scoring/engine.js';
import {
  createSocietyRound,
  getSocietyByCode,
  listSocietyMembers,
} from '../server/societyService.js';
import { ensureWednesdayFiddle, WEDNESDAY_FIDDLE_CODE } from '../server/wednesdayFiddle.js';
import { buildSeasonLeaderboard } from '../server/societyService.js';

const FORMATS = [
  'Pairs betterball Stableford, 4BBB, A&B vs C&D, 85% handicap',
  'Fourball best 2 Stableford, 85% handicap, best two scores count',
  'Singles Stableford, 95% handicap',
  '4-ball shambles, 85% handicap, 3 drives each, best 2 stableford count',
  'Vegas pairs, A&B vs C&D, birdie flip, lowest total wins',
];

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      resolve({ server, url: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

async function withServer(fn) {
  const dbPath = path.join(os.tmpdir(), `foremat-hole18-${Date.now()}-${Math.random()}.db`);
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

async function startFourballRound(url, db, formatText) {
  const society = ensureWednesdayFiddle(db);
  const members = listSocietyMembers(db, society.id).slice(0, 4);
  const created = createSocietyRound(db, society, {
    name: 'Hole 18 card',
    courseId: 'secret-valley',
    formatText,
    memberIds: members.map((member) => member.id),
    blackoutAfterHole: 15,
  });
  const headers = organiserHeaders(created.organiserToken);
  const event = await json(`${url}/api/events/${created.code}`, { headers });
  const group = event.body.groups[0];
  await json(`${url}/api/events/${created.code}/pairs`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      roundId: event.body.round.id,
      groupId: group.id,
      pair1: group.playerIds.slice(0, 2),
      inFourballPairs: true,
    }),
  });
  await json(`${url}/api/events/${created.code}/rounds/${event.body.round.id}/players/${group.playerIds[0]}/playing-handicap`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ manualPlayingHandicap: 11, groupId: group.id }),
  });
  await json(`${url}/api/events/${created.code}/rounds/${event.body.round.id}/start`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ roundId: event.body.round.id }),
  });
  const live = await json(`${url}/api/events/${created.code}?groupId=${group.id}`);
  return { created, group: live.body.groups[0], event: live.body, headers };
}

async function saveHole(url, code, roundId, group, hole, grossByPlayer, drivePlayerId = null) {
  return json(`${url}/api/events/${code}/scores`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      roundId,
      groupId: group.id,
      hole,
      drivePlayerId,
      scores: group.playerIds.map((playerId) => ({
        playerId,
        gross: grossByPlayer[playerId] ?? null,
        driveUsed: drivePlayerId === playerId,
      })),
    }),
  });
}

test('null sibling scores never wipe a saved Hole 18 gross', async () => {
  await withServer(async ({ db, url }) => {
    const { created, group, event } = await startFourballRound(
      url,
      db,
      'Pairs betterball Stableford, 4BBB, A&B vs C&D, 85% handicap',
    );
    const [a, b, c, d] = group.playerIds;
    const first = await saveHole(url, created.code, event.round.id, group, 18, { [a]: 5 });
    assert.equal(first.res.status, 200);
    const second = await saveHole(url, created.code, event.round.id, group, 18, { [b]: 4 });
    assert.equal(second.res.status, 200);
    const third = await saveHole(url, created.code, event.round.id, group, 18, { [c]: 6 });
    const fourth = await saveHole(url, created.code, event.round.id, group, 18, { [d]: 5 });
    assert.equal(fourth.res.status, 200);
    const hole18 = fourth.body.scores.filter((row) => row.hole === 18 && row.groupId === group.id);
    assert.equal(hole18.find((row) => row.playerId === a).gross, 5);
    assert.equal(hole18.find((row) => row.playerId === b).gross, 4);
    assert.equal(hole18.find((row) => row.playerId === c).gross, 6);
    assert.equal(hole18.find((row) => row.playerId === d).gross, 5);
    assert.equal(third.res.status, 200);
  });
});

test('hole 19 is rejected and hole 18 stays editable after the fourball finishes', async () => {
  await withServer(async ({ db, url }) => {
    const { created, group, event } = await startFourballRound(
      url,
      db,
      'Singles Stableford, 95% handicap',
    );
    for (let hole = 1; hole <= 18; hole += 1) {
      const gross = Object.fromEntries(group.playerIds.map((id, index) => [id, 4 + (index % 2)]));
      const saved = await saveHole(url, created.code, event.round.id, group, hole, gross);
      assert.equal(saved.res.status, 200);
    }
    const blocked = await json(`${url}/api/events/${created.code}/scores`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roundId: event.round.id,
        groupId: group.id,
        hole: 19,
        scores: group.playerIds.map((playerId) => ({ playerId, gross: 5 })),
      }),
    });
    assert.equal(blocked.res.status, 400);

    const amended = await saveHole(url, created.code, event.round.id, group, 18, {
      [group.playerIds[0]]: 3,
      [group.playerIds[1]]: 5,
      [group.playerIds[2]]: 4,
      [group.playerIds[3]]: 6,
    });
    assert.equal(amended.res.status, 200);
    assert.equal(
      amended.body.scores.find((row) => row.playerId === group.playerIds[0] && row.hole === 18).gross,
      3,
    );
    const ownHole18 = amended.body.groups[0].holes.find((row) => row.hole === 18);
    assert.equal(Boolean(ownHole18), true);
    assert.equal(amended.body.leaderboard.maxHole, 15);
    assert.equal(amended.body.groups[0].locked, true);
  });
});

for (const formatText of FORMATS) {
  test(`full 18-hole scoring through the fourth Hole 18 entry: ${formatText}`, async () => {
    await withServer(async ({ db, url }) => {
      const { created, group, event } = await startFourballRound(url, db, formatText);
      const family = parseFormat(formatText).family;
      for (let hole = 1; hole <= 18; hole += 1) {
        for (let index = 0; index < group.playerIds.length; index += 1) {
          const playerId = group.playerIds[index];
          const drivePlayerId = family === 'shambles' ? group.playerIds[hole % group.playerIds.length] : null;
          const saved = await saveHole(
            url,
            created.code,
            event.round.id,
            group,
            hole,
            { [playerId]: 4 + ((hole + index) % 3) },
            drivePlayerId,
          );
          assert.equal(saved.res.status, 200, saved.body.error);
          const row = saved.body.scores.find((item) => item.playerId === playerId && item.hole === hole);
          assert.equal(row.gross, 4 + ((hole + index) % 3));
        }
        const afterHole = await json(`${url}/api/events/${created.code}?groupId=${group.id}`);
        assert.equal(afterHole.res.status, 200);
        for (const playerId of group.playerIds) {
          assert.equal(
            afterHole.body.scores.find((item) => item.playerId === playerId && item.hole === hole)?.gross != null,
            true,
          );
        }
      }

      const finished = await json(`${url}/api/events/${created.code}?groupId=${group.id}`);
      const hole18 = finished.body.groups[0].holes.find((row) => row.hole === 18);
      assert.equal(Boolean(hole18), true);
      if (family === 'vegas' || family === 'pairs_betterball') {
        assert.equal(Boolean(hole18.pair1), true);
        assert.equal(Boolean(hole18.pair2), true);
      }
      assert.equal(finished.body.groups[0].inFourball?.thru, 18);
      assert.match(finished.body.groups[0].inFourball?.matchStatus || '', /up|square|pts|wins|halved|by /i);

      const amend = await saveHole(url, created.code, event.round.id, group, 18, {
        [group.playerIds[3]]: 7,
      });
      assert.equal(amend.body.scores.find((row) => row.playerId === group.playerIds[3] && row.hole === 18).gross, 7);
      for (const playerId of group.playerIds.slice(0, 3)) {
        assert.equal(amend.body.scores.find((row) => row.playerId === playerId && row.hole === 18).gross != null, true);
      }

      const season = buildSeasonLeaderboard(db, getSocietyByCode(db, WEDNESDAY_FIDDLE_CODE), 2026);
      assert.equal(season.entries.length > 0, true);
    });
  });
}

test('PAR-482 demo fourball can finish and amend Hole 18', async () => {
  await withServer(async ({ db, url }) => {
    const event = createDemoTrip(db);
    const payload = await json(`${url}/api/events/${event.code}`);
    const group = payload.body.groups[2];
    const live = await json(`${url}/api/events/${event.code}?groupId=${group.id}&roundId=${payload.body.round.id}`);
    const saved = await saveHole(
      url,
      event.code,
      live.body.round.id,
      live.body.groups.find((item) => item.id === group.id),
      18,
      Object.fromEntries(group.playerIds.map((id) => [id, 5])),
      group.playerIds[0],
    );
    assert.equal(saved.res.status, 200);
    assert.equal(saved.body.scores.filter((row) => row.groupId === group.id && row.hole === 18 && row.gross === 5).length, 4);

    const amended = await saveHole(
      url,
      event.code,
      live.body.round.id,
      live.body.groups.find((item) => item.id === group.id),
      18,
      { [group.playerIds[0]]: 4 },
      group.playerIds[0],
    );
    assert.equal(amended.body.scores.find((row) => row.playerId === group.playerIds[0] && row.hole === 18).gross, 4);
    assert.equal(amended.body.scores.find((row) => row.playerId === group.playerIds[1] && row.hole === 18).gross, 5);
  });
});

test('engine scores a completed Hole 18 fourball without throwing', () => {
  const holes = Array.from({ length: 18 }, (_, i) => ({
    number: i + 1,
    par: i === 17 ? 5 : 4,
    strokeIndex: i + 1,
  }));
  const players = [
    { id: 'a', name: 'A', playingHandicap: 11, courseHandicap: 12 },
    { id: 'b', name: 'B', playingHandicap: 14, courseHandicap: 16 },
    { id: 'c', name: 'C', playingHandicap: 8, courseHandicap: 9 },
    { id: 'd', name: 'D', playingHandicap: 18, courseHandicap: 20 },
  ];
  const groups = [{
    id: 'g1',
    name: 'Fourball 1',
    playerIds: ['a', 'b', 'c', 'd'],
    pair1Ids: ['a', 'b'],
    pair2Ids: ['c', 'd'],
    inFourballPairs: true,
  }];
  const scores = [];
  for (let hole = 1; hole <= 18; hole += 1) {
    for (const player of players) {
      scores.push({
        roundId: 'r1',
        groupId: 'g1',
        playerId: player.id,
        hole,
        gross: 5,
        driveUsed: player.id === 'a',
      });
    }
  }
  for (const text of FORMATS) {
    const scored = scoreRound({
      format: parseFormat(text),
      holes,
      players,
      groups,
      scores,
      revealed: true,
    });
    const hole18 = scored.groups[0].holes.find((row) => row.hole === 18);
    if (parseFormat(text).competition === 'singles') {
      assert.equal(hole18.gross, 5);
    } else {
      assert.equal(hole18.complete, true);
    }
  }
});
