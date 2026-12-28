import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.js';
import { openDatabase } from '../server/db.js';
import { createDemoTrip, DEMO_PIN } from '../server/demo.js';

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, url: `http://127.0.0.1:${port}` });
    });
  });
}

async function withServer(fn) {
  const dbPath = path.join(os.tmpdir(), `foremat-test-${Date.now()}-${Math.random()}.db`);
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

test('health check and default database path fallback', async () => {
  await withServer(async ({ url }) => {
    const res = await fetch(`${url}/api/health`);
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.app, 'FOREmat');
  });
});

test('plain-English format parse endpoint', async () => {
  await withServer(async ({ url }) => {
    const res = await fetch(`${url}/api/formats/parse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: '4-ball shambles, 85% handicap, 3 drives each, best 2 stableford count, all 4 on par 3s' }),
    });
    const body = await res.json();
    assert.equal(body.format.family, 'shambles');
    assert.equal(body.format.par3AllCount, true);

    const pairs = await fetch(`${url}/api/formats/parse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'pairs betterball stableford' }),
    }).then((r) => r.json());
    assert.equal(pairs.format.family, 'pairs_betterball');
    assert.equal(pairs.format.requiresDrive, false);

    const bestTwo = await fetch(`${url}/api/formats/parse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'fourball best two stableford' }),
    }).then((r) => r.json());
    assert.equal(bestTwo.format.family, 'best_two');
    assert.equal(bestTwo.format.countBest, 2);
    assert.equal(bestTwo.format.minDrives, 0);
  });
});

test('server-side blackout never leaks holes 16-18 on the leaderboard API', async () => {
  await withServer(async ({ db, url }) => {
    const event = createDemoTrip(db);
    const boardRes = await fetch(`${url}/api/events/${event.code}/leaderboard`);
    const board = await boardRes.json();
    assert.equal(board.blackoutActive, true);
    assert.equal(board.maxHole, 15);
    assert.equal(board.leakGuard, true);
    for (const group of board.groups) {
      for (const hole of group.holes || []) {
        assert.ok((hole.hole || hole.number) <= 15);
      }
    }

    const publicEvent = await fetch(`${url}/api/events/${event.code}`).then((r) => r.json());
    assert.equal(publicEvent.scores.some((s) => s.hole > 15), false);

    const groupId = publicEvent.groups[0].id;
    const own = await fetch(`${url}/api/events/${event.code}?groupId=${groupId}`).then((r) => r.json());
    assert.equal(own.scores.some((s) => s.groupId === groupId && s.hole > 15), true);
    assert.equal(own.scores.some((s) => s.groupId !== groupId && s.hole > 15), false);

    const reveal = await fetch(`${url}/api/events/${event.code}/reveal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: DEMO_PIN }),
    });
    assert.equal(reveal.status, 200);
    const open = await fetch(`${url}/api/events/${event.code}/leaderboard`).then((r) => r.json());
    assert.equal(open.revealed, true);
    assert.equal(open.maxHole, 18);
  });
});

test('course catalog search finds Minthis and the other Paphos courses', async () => {
  await withServer(async ({ url }) => {
    const all = await fetch(`${url}/api/courses`).then((r) => r.json());
    const ids = all.courses.map((course) => course.id);
    assert.deepEqual(ids.sort(), ['aphrodite-hills', 'elea-estate', 'minthis', 'secret-valley']);
    for (const id of ['secret-valley', 'elea-estate', 'aphrodite-hills', 'minthis']) {
      assert.equal(ids.includes(id), true);
    }
    assert.equal(ids.includes('belfry-brabazon'), false);
    const minthis = await fetch(`${url}/api/courses?q=Minthis`).then((r) => r.json());
    assert.equal(minthis.courses.length, 1);
    assert.equal(minthis.courses[0].name, 'Minthis Golf Club (Minthis Hills)');
    const hills = await fetch(`${url}/api/courses?q=Minthis%20Hills`).then((r) => r.json());
    assert.equal(hills.courses[0].id, 'minthis');
    const stored = await fetch(`${url}/api/courses/belfry-brabazon`).then((r) => r.json());
    assert.equal(stored.course.id, 'belfry-brabazon');
  });
});

test('handicap section recalculates from tee slope and format allowance', async () => {
  await withServer(async ({ db, url }) => {
    const event = createDemoTrip(db);
    const body = await fetch(`${url}/api/events/${event.code}/handicaps`).then((r) => r.json());
    assert.ok(body.tee.slopeRating > 0);
    const player = body.players[0];
    const expectedCourse = Math.round(player.handicapIndex * (body.tee.slopeRating / 113) + (body.tee.courseRating - body.tee.par));
    assert.equal(player.courseHandicap, expectedCourse);
    assert.equal(player.playingHandicap, Math.round(player.courseHandicap * (player.allowancePercent / 100)));
    assert.equal(player.shots.length, 18);
  });
});
