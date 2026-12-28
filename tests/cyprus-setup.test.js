import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.js';
import { openDatabase } from '../server/db.js';
import { createDemoTrip, DEMO_CODE } from '../server/demo.js';
import { getCourse, listCourses, listSelectableCourses } from '../server/eventService.js';
import {
  createSocietyRound,
  listSocietyMembers,
} from '../server/societyService.js';
import {
  ensureWednesdayFiddle,
  WEDNESDAY_FIDDLE_CODE,
  WEDNESDAY_FIDDLE_PIN,
} from '../server/wednesdayFiddle.js';

const CYPRUS_IDS = ['secret-valley', 'elea-estate', 'aphrodite-hills', 'minthis'];

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, url: `http://127.0.0.1:${port}` });
    });
  });
}

async function withServer(fn) {
  const dbPath = path.join(os.tmpdir(), `foremat-cyprus-${Date.now()}-${Math.random()}.db`);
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

test('selectable course list is the four Cyprus courses and stored UK courses still load', async () => {
  await withServer(async ({ db, url }) => {
    const selectable = await json(`${url}/api/courses`);
    assert.equal(selectable.res.status, 200);
    assert.deepEqual(selectable.body.courses.map((course) => course.id).sort(), [...CYPRUS_IDS].sort());
    assert.equal(selectable.body.courses.every((course) => String(course.location).includes('Cyprus')), true);

    const all = listCourses(db);
    assert.equal(all.some((course) => course.id === 'belfry-brabazon'), true);
    assert.deepEqual(listSelectableCourses(db).map((course) => course.id).sort(), [...CYPRUS_IDS].sort());
    assert.equal(getCourse(db, 'belfry-brabazon').name, 'The Belfry (Brabazon)');

    const belfry = await json(`${url}/api/courses/belfry-brabazon`);
    assert.equal(belfry.res.status, 200);
    assert.equal(belfry.body.course.id, 'belfry-brabazon');
    assert.equal(belfry.body.course.tees.length > 0, true);
  });
});

test('PAR-482 demo trip still loads and scores on its stored non-Cyprus course', async () => {
  await withServer(async ({ db, url }) => {
    const event = createDemoTrip(db);
    assert.equal(event.code, DEMO_CODE);
    const payload = await json(`${url}/api/events/${DEMO_CODE}`);
    assert.equal(payload.res.status, 200);
    assert.equal(payload.body.course.id, 'belfry-brabazon');
    assert.equal(payload.body.round.courseId, 'belfry-brabazon');
    assert.equal(payload.body.tee.holes.length, 18);
    assert.equal(payload.body.players.length > 0, true);

    const board = await json(`${url}/api/events/${DEMO_CODE}/leaderboard`);
    assert.equal(board.res.status, 200);
    assert.equal(Array.isArray(board.body.entries), true);

    const group = payload.body.groups[0];
    const scored = await json(`${url}/api/events/${DEMO_CODE}/scores`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roundId: payload.body.round.id,
        groupId: group.id,
        hole: 1,
        drivePlayerId: group.playerIds[0],
        scores: group.playerIds.map((playerId) => ({
          playerId,
          gross: 5,
          driveUsed: playerId === group.playerIds[0],
        })),
      }),
    });
    assert.equal(scored.res.status, 200, scored.body.error);
    assert.equal(scored.body.course.id, 'belfry-brabazon');
  });
});

test('Wednesday Fiddle society round persists course, tee, format, allowance, drives and blackout in one create', async () => {
  await withServer(async ({ db, url }) => {
    const society = ensureWednesdayFiddle(db);
    const members = listSocietyMembers(db, society.id).slice(0, 4);
    const unlock = await json(`${url}/api/societies/${WEDNESDAY_FIDDLE_CODE}/admin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: WEDNESDAY_FIDDLE_PIN }),
    });
    assert.equal(unlock.res.status, 200);

    const created = await json(`${url}/api/societies/${WEDNESDAY_FIDDLE_CODE}/rounds`, {
      method: 'POST',
      headers: organiserHeaders(unlock.body.organiserToken),
      body: JSON.stringify({
        name: 'Wednesday Cyprus setup',
        courseId: 'elea-estate',
        teeId: 'white-men',
        formatText: '4-ball shambles, 80% handicap, 4 drives each, best 2 stableford count',
        handicapAllowance: 80,
        minDrivesPerPlayer: 4,
        blackoutAfterHole: 14,
        memberIds: members.map((member) => member.id),
      }),
    });
    assert.equal(created.res.status, 200, created.body.error);

    const event = await json(`${url}/api/events/${created.body.round.code}`, {
      headers: organiserHeaders(created.body.round.organiserToken),
    });
    assert.equal(event.body.round.status, 'setup');
    assert.equal(event.body.course.id, 'elea-estate');
    assert.equal(event.body.round.teeId, 'white-men');
    assert.equal(event.body.round.format.family, 'shambles');
    assert.equal(event.body.round.format.allowancePercent, 80);
    assert.equal(event.body.round.format.minDrives, 4);
    assert.equal(event.body.event.blackoutAfterHole, 14);
    assert.equal(event.body.groups.length, 1);
  });
});

test('Start the round saves pending Organiser settings in the same request', async () => {
  await withServer(async ({ db, url }) => {
    const society = ensureWednesdayFiddle(db);
    const members = listSocietyMembers(db, society.id).slice(0, 4);
    const created = createSocietyRound(db, society, {
      name: 'Pending start save',
      courseId: 'secret-valley',
      teeId: 'yellow-men',
      formatText: 'Singles Stableford, 95% handicap',
      handicapAllowance: 95,
      memberIds: members.map((member) => member.id),
      blackoutAfterHole: 15,
    });

    const started = await json(`${url}/api/events/${created.code}/rounds/${created.roundId}/start`, {
      method: 'POST',
      headers: organiserHeaders(created.organiserToken),
      body: JSON.stringify({
        roundId: created.roundId,
        courseId: 'minthis',
        teeId: 'yellow-men',
        formatText: 'Singles Stableford, 90% handicap',
        handicapAllowance: 90,
        blackoutAfterHole: 16,
      }),
    });
    assert.equal(started.res.status, 200, started.body.error);
    assert.equal(started.body.round.status, 'live');
    assert.equal(started.body.course.id, 'minthis');
    assert.equal(started.body.round.format.allowancePercent, 90);
    assert.equal(started.body.event.blackoutAfterHole, 16);
  });
});

test('new Home rounds default to a Cyprus course', async () => {
  await withServer(async ({ url }) => {
    const created = await json(`${url}/api/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Cyprus default',
        pin: '2468',
        formatText: 'Singles Stableford, 95% handicap',
      }),
    });
    assert.equal(created.res.status, 200);
    const event = await json(`${url}/api/events/${created.body.code}`, {
      headers: organiserHeaders(created.body.organiserToken),
    });
    assert.equal(event.body.course.id, 'secret-valley');
    assert.equal(CYPRUS_IDS.includes(event.body.course.id), true);
  });
});
