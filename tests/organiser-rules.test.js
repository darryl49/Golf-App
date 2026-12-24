import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.js';
import { openDatabase } from '../server/db.js';
import { hydrateRound, resolveRoundFormat } from '../server/eventService.js';
import { attachTeamHandicaps, scoreRound } from '../server/scoring/engine.js';
import {
  computePlayerHandicaps,
  playingHandicap,
  shotsOnHole,
} from '../server/scoring/handicap.js';
import { applyFormatOverrides, parseFormat } from '../server/scoring/parser.js';

const holes = Array.from({ length: 18 }, (_, i) => ({
  number: i + 1,
  par: 4,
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
  const dbPath = path.join(os.tmpdir(), `foremat-rules-${Date.now()}-${Math.random()}.db`);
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

function playerHandicaps(handicapIndex, allowancePercent) {
  return computePlayerHandicaps({
    handicapIndex,
    slopeRating: 113,
    courseRating: 72,
    par: 72,
    allowancePercent,
  });
}

test('plain-English feeder updates handicap allowance and drives', () => {
  const stableford = parseFormat('Singles Stableford, 80% handicap');
  assert.equal(stableford.allowancePercent, 80);
  assert.equal(stableford.handicapAllowance, 80);

  const shambles = parseFormat('4-ball shambles, 75% handicap, 4 drives each, best 2 stableford count');
  assert.equal(shambles.family, 'shambles');
  assert.equal(shambles.allowancePercent, 75);
  assert.equal(shambles.minDrives, 4);
  assert.equal(shambles.minDrivesPerPlayer, 4);
  assert.match(shambles.summary, /Minimum 4 drives/);

  const vegas = parseFormat('Vegas pairs, 90% handicap, lowest total wins');
  assert.equal(vegas.family, 'vegas');
  assert.equal(vegas.allowancePercent, 90);

  const scrambleDefault = parseFormat('Texas scramble 4-ball, 25/20/15/10 team handicap, 3 drives each');
  assert.equal(scrambleDefault.scrambleUseTeamSplit, true);
  assert.equal(scrambleDefault.minDrives, 3);

  const scrambleFlat = parseFormat('Texas scramble 4-ball, 80% handicap, 5 drives each');
  assert.equal(scrambleFlat.scrambleUseTeamSplit, false);
  assert.equal(scrambleFlat.allowancePercent, 80);
  assert.equal(scrambleFlat.minDrives, 5);
  assert.match(scrambleFlat.summary, /average Playing Handicap/);
});

test('custom handicap overrides recalculate Playing Handicap and shots', () => {
  const courseHandicap = 20;
  const cases = [
    { text: 'Singles Stableford, 95% handicap', allowance: 80, playing: 16 },
    { text: '4-ball shambles, 85% handicap, 3 drives each', allowance: 75, playing: 15 },
    { text: 'Vegas pairs, A&B vs C&D', allowance: 90, playing: 18 },
    { text: 'Pairs betterball Stableford, 4BBB, A&B vs C&D, 85% handicap', allowance: 75, playing: 15 },
    { text: 'Fourball best 2 Stableford, 85% handicap, best two scores count', allowance: 80, playing: 16 },
    { text: 'Texas scramble 4-ball, 25/20/15/10 team handicap, 3 drives each', allowance: 80, playing: 16 },
  ];

  for (const sample of cases) {
    const format = applyFormatOverrides(parseFormat(sample.text), {
      handicapAllowance: sample.allowance,
      scrambleUseTeamSplit: sample.text.includes('scramble') ? false : undefined,
    });
    assert.equal(format.allowancePercent, sample.allowance);
    assert.equal(playingHandicap(courseHandicap, format.allowancePercent), sample.playing);
    const shots = shotsOnHole(sample.playing, 16);
    assert.equal(shots, sample.playing >= 16 ? 1 : 0);
    assert.match(format.summary, new RegExp(`${sample.allowance}%`));
  }

  const scrambleDefault = parseFormat('Texas scramble 4-ball, 25/20/15/10 team handicap, 3 drives each');
  const groups = attachTeamHandicaps(
    [{ id: 'g1', playerIds: ['a', 'b', 'c', 'd'] }],
    [
      { id: 'a', courseHandicap: 8, playingHandicap: 8 },
      { id: 'b', courseHandicap: 12, playingHandicap: 12 },
      { id: 'c', courseHandicap: 16, playingHandicap: 16 },
      { id: 'd', courseHandicap: 20, playingHandicap: 20 },
    ],
    scrambleDefault,
  );
  assert.equal(groups[0].teamPlayingHandicap, 9);

  const scrambleFlat = applyFormatOverrides(scrambleDefault, { handicapAllowance: 80, scrambleUseTeamSplit: false });
  const flatPlayers = [8, 12, 16, 20].map((ch, i) => ({
    id: ['a', 'b', 'c', 'd'][i],
    courseHandicap: ch,
    playingHandicap: playingHandicap(ch, 80),
  }));
  const flatGroups = attachTeamHandicaps([{ id: 'g1', playerIds: ['a', 'b', 'c', 'd'] }], flatPlayers, scrambleFlat);
  const averagePlaying = Math.round(flatPlayers.reduce((sum, p) => sum + p.playingHandicap, 0) / 4);
  assert.equal(flatGroups[0].teamPlayingHandicap, averagePlaying);
  assert.notEqual(flatGroups[0].teamPlayingHandicap, 9);
  assert.equal(shotsOnHole(flatGroups[0].teamPlayingHandicap, 1) >= 0, true);
});

test('custom minDrivesPerPlayer updates preview and drive quota completion', () => {
  for (const familyText of [
    '4-ball shambles, 85% handicap, best 2 stableford count',
    'Texas scramble 4-ball, 25/20/15/10 team handicap',
  ]) {
    for (const minDrives of [0, 2, 4, 5]) {
      const format = applyFormatOverrides(parseFormat(familyText), { minDrivesPerPlayer: minDrives });
      assert.equal(format.minDrives, minDrives);
      assert.equal(format.minDrivesPerPlayer, minDrives);
      if (minDrives) assert.match(format.summary, new RegExp(`${minDrives} drives`));
      else assert.match(format.summary, /No minimum drives/);

      const players = ['a', 'b', 'c', 'd'].map((id) => ({
        id,
        name: id.toUpperCase(),
        playingHandicap: 0,
        courseHandicap: 0,
      }));
      const groups = [{ id: 'g1', name: 'Fourball 1', playerIds: ['a', 'b', 'c', 'd'] }];
      const scores = [];
      const holesToPlay = minDrives === 4 ? 16 : minDrives ? Math.min(18, minDrives * 4) : 4;
      for (let hole = 1; hole <= holesToPlay; hole += 1) {
        const driver = ['a', 'b', 'c', 'd'][(hole - 1) % 4];
        for (const id of ['a', 'b', 'c', 'd']) {
          scores.push({
            roundId: 'r1',
            groupId: 'g1',
            playerId: id,
            hole,
            gross: 4,
            driveUsed: id === driver,
          });
        }
      }
      const scored = scoreRound({ format, holes, players, groups, scores, revealed: true });
      const tracker = scored.groups[0].driveTracker;
      if (minDrives === 0) {
        assert.equal(tracker.every((row) => row.required === 0 && row.met && row.label === '1'), true);
      } else if (minDrives === 4) {
        assert.equal(tracker.every((row) => row.used === 4 && row.met && row.label === '4/4 met'), true);
      } else if (minDrives === 5) {
        assert.equal(tracker.every((row) => row.required === 5 && row.label.includes('/5')), true);
      } else {
        assert.equal(tracker.every((row) => row.required === minDrives), true);
        assert.equal(tracker.every((row) => row.used === minDrives && row.met), true);
      }
    }
  }
});

test('organiser allowance and drives persist on the round and recalculate handicaps', async () => {
  await withServer(async ({ db, url }) => {
    const created = await fetch(`${url}/api/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Allowance test',
        pin: '2468',
        courseId: 'belfry-brabazon',
        teeId: 'yellow',
        formatText: 'Singles Stableford, 95% handicap',
      }),
    }).then((r) => r.json());

    await fetch(`${url}/api/events/${created.code}/players`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-organiser-token': created.organiserToken,
      },
      body: JSON.stringify({ name: 'Test Player', handicapIndex: 18 }),
    });

    const applied = await fetch(`${url}/api/events/${created.code}/format`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'x-organiser-token': created.organiserToken,
      },
      body: JSON.stringify({
        text: 'Singles Stableford, 95% handicap',
        roundId: created.roundId,
        handicapAllowance: 80,
      }),
    }).then((r) => r.json());

    assert.equal(applied.round.format.allowancePercent, 80);
    assert.equal(applied.round.handicapAllowance, 80);
    const stored = db.prepare('SELECT handicap_allowance, min_drives_per_player, format_json FROM rounds WHERE id = ?').get(created.roundId);
    assert.equal(stored.handicap_allowance, 80);

    const handicaps = await fetch(`${url}/api/events/${created.code}/handicaps`).then((r) => r.json());
    const player = handicaps.players[0];
    assert.equal(player.allowancePercent, 80);
    assert.equal(player.playingHandicap, playingHandicap(player.courseHandicap, 80));
    assert.equal(player.shots.length, 18);

    const shambles = await fetch(`${url}/api/events/${created.code}/format`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'x-organiser-token': created.organiserToken,
      },
      body: JSON.stringify({
        text: '4-ball shambles, 85% handicap, 3 drives each, best 2 stableford count',
        roundId: created.roundId,
        handicapAllowance: 75,
        minDrivesPerPlayer: 4,
      }),
    }).then((r) => r.json());
    assert.equal(shambles.round.format.allowancePercent, 75);
    assert.equal(shambles.round.format.minDrives, 4);
    assert.equal(shambles.round.minDrivesPerPlayer, 4);
    assert.match(shambles.round.format.summary, /Minimum 4 drives/);

    const scramble = await fetch(`${url}/api/events/${created.code}/format`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'x-organiser-token': created.organiserToken,
      },
      body: JSON.stringify({
        text: 'Texas scramble 4-ball, 25/20/15/10 team handicap, 3 drives each',
        roundId: created.roundId,
        handicapAllowance: 80,
        scrambleUseTeamSplit: false,
        minDrivesPerPlayer: 0,
      }),
    }).then((r) => r.json());
    assert.equal(scramble.round.format.scrambleUseTeamSplit, false);
    assert.equal(scramble.round.format.allowancePercent, 80);
    assert.equal(scramble.round.format.minDrives, 0);
    assert.equal(scramble.round.minDrivesPerPlayer, 0);
  });
});

test('legacy rounds without organiser columns still hydrate from format JSON', async () => {
  await withServer(async ({ db, url }) => {
    const created = await fetch(`${url}/api/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Legacy round',
        pin: '2468',
        formatText: '4-ball shambles, 85% handicap, 3 drives each, best 2 stableford count',
      }),
    }).then((r) => r.json());

    db.prepare('UPDATE rounds SET handicap_allowance = NULL, min_drives_per_player = NULL WHERE id = ?').run(created.roundId);
    const round = db.prepare('SELECT * FROM rounds WHERE id = ?').get(created.roundId);
    const format = resolveRoundFormat(round);
    assert.equal(format.allowancePercent, 85);
    assert.equal(format.minDrives, 3);

    const event = db.prepare('SELECT * FROM events WHERE code = ?').get(created.code);
    const hydrated = hydrateRound(db, event, round);
    assert.equal(hydrated.allowance, 85);
    assert.equal(hydrated.format.minDrives, 3);

    const payload = await fetch(`${url}/api/events/${created.code}`).then((r) => r.json());
    assert.equal(payload.round.format.allowancePercent, 85);
    assert.equal(payload.round.format.minDrives, 3);
  });
});

test('player handicaps helper still uses the supplied allowance', () => {
  const hcps = playerHandicaps(18, 80);
  assert.equal(hcps.playingHandicap, playingHandicap(hcps.courseHandicap, 80));
});
