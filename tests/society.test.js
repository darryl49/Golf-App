import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.js';
import { openDatabase } from '../server/db.js';
import { createDemoSociety, DEMO_SOCIETY_CODE, DEMO_SOCIETY_PIN } from '../server/societyDemo.js';
import {
  addSocietyMember,
  buildSeasonLeaderboard,
  createSociety,
  createSocietyRound,
  listSocietyMembers,
  playerResultsForRound,
  seasonPointsForRank,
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
  const dbPath = path.join(os.tmpdir(), `foremat-society-${Date.now()}-${Math.random()}.db`);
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

function fillStableford(db, event, scoresByName) {
  const round = db.prepare('SELECT * FROM rounds WHERE event_id = ?').get(event.id);
  const players = db.prepare('SELECT * FROM players WHERE event_id = ?').all(event.id);
  const groups = db.prepare('SELECT * FROM groups WHERE round_id = ?').all(round.id);
  const now = new Date().toISOString();
  for (const group of groups) {
    const ids = JSON.parse(group.player_ids_json);
    for (const pid of ids) {
      const player = players.find((p) => p.id === pid);
      const gross = scoresByName[player.name] ?? 4;
      for (let hole = 1; hole <= 18; hole += 1) {
        db.prepare(`
          INSERT INTO scores (round_id, group_id, player_id, hole, gross, drive_used, updated_at)
          VALUES (?, ?, ?, ?, ?, 0, ?)
        `).run(round.id, group.id, pid, hole, gross, now);
      }
    }
  }
  db.prepare('UPDATE events SET revealed = 1 WHERE id = ?').run(event.id);
}

test('creating a society stores season year, join code and admin pin', async () => {
  await withServer(async ({ url }) => {
    const { res, body } = await json(`${url}/api/societies`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Thursday Society',
        seasonYear: 2026,
        pin: '4321',
        scoringRule: 'best_n',
        bestN: 6,
      }),
    });
    assert.equal(res.status, 200);
    assert.match(body.code, /^SOC-/);
    assert.equal(body.pin, '4321');
    assert.equal(body.seasonYear, 2026);

    const society = await json(`${url}/api/societies/${body.code}`);
    assert.equal(society.body.society.name, 'Thursday Society');
    assert.equal(society.body.society.scoringRule, 'best_n');
    assert.equal(society.body.society.bestN, 6);
    assert.equal(society.body.members.length, 0);
  });
});

test('admin can add persistent members, update handicaps, and members stay across rounds until removed', async () => {
  await withServer(async ({ db, url }) => {
    const created = createSociety(db, { name: 'Roster Society', pin: '2468', seasonYear: 2026 });
    const society = created.society;
    const headers = {
      'Content-Type': 'application/json',
      'x-organiser-token': created.adminToken,
    };

    const addPriya = await json(`${url}/api/societies/${society.code}/members`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Priya Shah', handicapIndex: 9.2, gender: 'Women', defaultTee: 'yellow-women' }),
    });
    assert.equal(addPriya.res.status, 200);
    const addBen = await json(`${url}/api/societies/${society.code}/members`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Ben Hargreaves', handicapIndex: 12.1 }),
    });
    assert.equal(addBen.body.members.length, 2);

    const priya = addPriya.body.members.find((m) => m.name === 'Priya Shah');
    const updated = await json(`${url}/api/societies/${society.code}/members/${priya.id}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ handicapIndex: 8.7 }),
    });
    assert.equal(updated.body.members.find((m) => m.id === priya.id).handicapIndex, 8.7);

    const round1 = await json(`${url}/api/societies/${society.code}/rounds`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'Week 1',
        courseId: 'secret-valley',
        formatText: 'Singles Stableford, 95% handicap',
        playedOn: '2026-04-12',
        memberIds: addBen.body.members.map((m) => m.id),
      }),
    });
    assert.equal(round1.res.status, 200);
    const event1 = await json(`${url}/api/events/${round1.body.round.code}`);
    assert.equal(event1.body.players.length, 2);
    assert.equal(event1.body.players.find((p) => p.name === 'Priya Shah').handicapIndex, 8.7);
    assert.equal(event1.body.event.societyCode, society.code);

    const round2 = await json(`${url}/api/societies/${society.code}/rounds`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'Week 2',
        courseId: 'minthis',
        formatText: 'Singles Stableford, 95% handicap',
        playedOn: '2026-05-10',
        memberIds: [priya.id],
      }),
    });
    const event2 = await json(`${url}/api/events/${round2.body.round.code}`);
    assert.equal(event2.body.players.length, 1);
    assert.equal(event2.body.players[0].name, 'Priya Shah');

    const roster = await json(`${url}/api/societies/${society.code}/members`);
    assert.equal(roster.body.members.length, 2);
    assert.equal(roster.body.members.some((m) => m.name === 'Ben Hargreaves'), true);

    const blocked = await json(`${url}/api/societies/${society.code}/members/${priya.id}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
    });
    assert.equal(blocked.res.status, 403);

    const removed = await json(`${url}/api/societies/${society.code}/members/${priya.id}`, {
      method: 'DELETE',
      headers,
    });
    assert.equal(removed.res.status, 200);
    assert.equal(removed.body.members.some((m) => m.id === priya.id), false);
    assert.equal(listSocietyMembers(db, society.id).length, 1);

    const past = await json(`${url}/api/events/${round1.body.round.code}`);
    assert.equal(past.body.players.some((p) => p.name === 'Priya Shah'), true);
  });
});

test('non-admins cannot add or remove society members', async () => {
  await withServer(async ({ db, url }) => {
    const created = createSociety(db, { name: 'Locked Society', pin: '1111' });
    addSocietyMember(db, created.society, { name: 'Callum Reid', handicapIndex: 16.7 });
    const member = listSocietyMembers(db, created.society.id)[0];

    const add = await json(`${url}/api/societies/${created.society.code}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Hacker', handicapIndex: 1 }),
    });
    assert.equal(add.res.status, 403);

    const remove = await json(`${url}/api/societies/${created.society.code}/members/${member.id}`, {
      method: 'DELETE',
    });
    assert.equal(remove.res.status, 403);
    assert.equal(listSocietyMembers(db, created.society.id).length, 1);
  });
});

test('season leaderboard aggregates mixed formats, filters by year, and keeps round history', async () => {
  await withServer(async ({ db, url }) => {
    const created = createSociety(db, { name: 'Season Society', pin: '2468', seasonYear: 2026, scoringRule: 'all' });
    const society = created.society;
    const priya = addSocietyMember(db, society, { name: 'Priya Shah', handicapIndex: 8 });
    const ben = addSocietyMember(db, society, { name: 'Ben Hargreaves', handicapIndex: 14 });
    const callum = addSocietyMember(db, society, { name: 'Callum Reid', handicapIndex: 18 });
    const dylan = addSocietyMember(db, society, { name: 'Dylan Moss', handicapIndex: 20 });
    const ids = [priya.id, ben.id, callum.id, dylan.id];

    const stableford = createSocietyRound(db, society, {
      name: 'Stableford day',
      courseId: 'secret-valley',
      formatText: 'Singles Stableford, 95% handicap',
      playedOn: '2026-03-01',
      memberIds: ids,
    });
    fillStableford(db, stableford.event, {
      'Priya Shah': 3,
      'Ben Hargreaves': 5,
      'Callum Reid': 6,
      'Dylan Moss': 7,
    });

    const shambles = createSocietyRound(db, society, {
      name: 'Shambles day',
      courseId: 'elea-estate',
      formatText: '4-ball shambles, 85% handicap, 3 drives each, best 2 stableford count',
      playedOn: '2026-06-01',
      memberIds: ids,
    });
    fillStableford(db, shambles.event, {
      'Priya Shah': 3,
      'Ben Hargreaves': 5,
      'Callum Reid': 6,
      'Dylan Moss': 7,
    });

    const vegas = createSocietyRound(db, society, {
      name: 'Vegas day',
      courseId: 'aphrodite-hills',
      formatText: 'Vegas pairs, A&B vs C&D, birdie flip, lowest total wins',
      playedOn: '2026-07-01',
      memberIds: ids,
    });
    fillStableford(db, vegas.event, {
      'Priya Shah': 3,
      'Ben Hargreaves': 5,
      'Callum Reid': 6,
      'Dylan Moss': 7,
    });

    const oldYear = createSocietyRound(db, society, {
      name: 'Last season',
      courseId: 'minthis',
      formatText: 'Singles Stableford, 95% handicap',
      playedOn: '2025-11-02',
      memberIds: ids,
    });
    fillStableford(db, oldYear.event, {
      'Priya Shah': 6,
      'Ben Hargreaves': 3,
      'Callum Reid': 6,
      'Dylan Moss': 7,
    });

    const season = buildSeasonLeaderboard(db, society, 2026);
    assert.equal(season.year, 2026);
    assert.equal(season.rounds.length, 3);
    assert.equal(season.entries[0].name, 'Priya Shah');
    assert.equal(season.entries[0].roundsPlayed, 3);
    assert.ok(season.entries[0].seasonPoints > season.entries[1].seasonPoints);
    assert.ok(season.entries[0].stablefordTotal > 0);
    assert.equal(season.headline, 'Priya leads the 2026 standings');
    assert.equal(season.entries[0].history.length, 3);
    assert.equal(season.entries[0].history[0].courseName.includes('Aphrodite') || season.entries[0].history.some((row) => row.formatName), true);

    const year2025 = buildSeasonLeaderboard(db, society, 2025);
    assert.equal(year2025.rounds.length, 1);
    assert.equal(year2025.entries.find((e) => e.name === 'Ben Hargreaves').roundsPlayed, 1);

    const apiSeason = await json(`${url}/api/societies/${society.code}/season?year=2026`);
    assert.equal(apiSeason.body.entries[0].name, 'Priya Shah');
    assert.equal(apiSeason.body.rounds.length, 3);
  });
});

test('best N rounds keeps only the strongest scores in the season total', async () => {
  await withServer(async ({ db }) => {
    const created = createSociety(db, {
      name: 'Best N Society',
      pin: '2468',
      seasonYear: 2026,
      scoringRule: 'best_n',
      bestN: 2,
    });
    const society = created.society;
    const priya = addSocietyMember(db, society, { name: 'Priya Shah', handicapIndex: 10 });
    const ben = addSocietyMember(db, society, { name: 'Ben Hargreaves', handicapIndex: 10 });

    const rounds = [
      { playedOn: '2026-02-01', priya: 3, ben: 5 },
      { playedOn: '2026-03-01', priya: 6, ben: 4 },
      { playedOn: '2026-04-01', priya: 3, ben: 5 },
    ];
    for (const spec of rounds) {
      const createdRound = createSocietyRound(db, society, {
        courseId: 'secret-valley',
        formatText: 'Singles Stableford, 95% handicap',
        playedOn: spec.playedOn,
        memberIds: [priya.id, ben.id],
      });
      fillStableford(db, createdRound.event, {
        'Priya Shah': spec.priya,
        'Ben Hargreaves': spec.ben,
      });
    }

    const all = buildSeasonLeaderboard(db, { ...society, scoring_rule: 'all', best_n: null }, 2026);
    const best = buildSeasonLeaderboard(db, society, 2026);
    const priyaAll = all.entries.find((e) => e.name === 'Priya Shah');
    const priyaBest = best.entries.find((e) => e.name === 'Priya Shah');
    assert.equal(priyaAll.roundsPlayed, 3);
    assert.equal(priyaBest.roundsPlayed, 3);
    assert.equal(priyaBest.countedRounds, 2);
    assert.ok(priyaBest.seasonPoints > priyaAll.seasonPoints);
    assert.equal(priyaAll.seasonPoints, 12);
    assert.equal(priyaBest.seasonPoints, 14);
    assert.match(best.scoringRuleLabel, /Best 2 to count/);
  });
});

test('updating a handicap does not rewrite past round indexes', async () => {
  await withServer(async ({ db }) => {
    const created = createSociety(db, { name: 'Handicap Society', pin: '2468' });
    const member = addSocietyMember(db, created.society, { name: 'Priya Shah', handicapIndex: 12.4 });
    const first = createSocietyRound(db, created.society, {
      courseId: 'secret-valley',
      formatText: 'Singles Stableford, 95% handicap',
      playedOn: '2026-05-03',
      memberIds: [member.id],
    });
    db.prepare(`UPDATE rounds SET status = 'live' WHERE id = ?`).run(first.roundId);
    const latest = createSocietyRound(db, created.society, {
      courseId: 'secret-valley',
      formatText: 'Singles Stableford, 95% handicap',
      playedOn: '2026-05-10',
      memberIds: [member.id],
    });
    updateSocietyMember(db, created.society, member.id, { handicapIndex: 10.1 });
    const past = db.prepare('SELECT handicap_index FROM players WHERE event_id = ?').get(first.event.id);
    const current = db.prepare('SELECT handicap_index FROM players WHERE event_id = ?').get(latest.event.id);
    assert.equal(past.handicap_index, 12.4);
    assert.equal(current.handicap_index, 10.1);
    assert.equal(listSocietyMembers(db, created.society.id)[0].handicapIndex, 10.1);
  });
});

test('demo society seeds a populated 2026 season board and stays backward compatible', async () => {
  await withServer(async ({ db, url }) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS leftover_marker (id TEXT);
    `);
    const society = createDemoSociety(db);
    assert.equal(society.code, DEMO_SOCIETY_CODE);

    const payload = await json(`${url}/api/societies/${DEMO_SOCIETY_CODE}/season?year=2026`);
    assert.equal(payload.res.status, 200);
    assert.ok(payload.body.entries.length >= 12);
    assert.ok(payload.body.rounds.length >= 8);
    assert.equal(payload.body.headline.includes('2026'), true);
    assert.ok(payload.body.entries[0].roundsPlayed >= 6);
    assert.ok(payload.body.entries[0].history.length >= 6);

    const year2025 = await json(`${url}/api/societies/${DEMO_SOCIETY_CODE}/season?year=2025`);
    assert.equal(year2025.body.rounds.length, 1);

    const join = await json(`${url}/api/join/${DEMO_SOCIETY_CODE}`);
    assert.equal(join.body.type, 'society');

    const unlock = await json(`${url}/api/societies/${DEMO_SOCIETY_CODE}/admin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: DEMO_SOCIETY_PIN }),
    });
    assert.equal(unlock.res.status, 200);

    const migrateAgain = openDatabase(path.join(os.tmpdir(), `foremat-migrate-${Date.now()}.db`));
    migrateAgain.close();
  });
});

test('season points table is +7 / +5 / +3 / +1 / -2 including ties and small fields', () => {
  assert.equal(seasonPointsForRank(1, 8, 8), 7);
  assert.equal(seasonPointsForRank(2, 8, 8), 5);
  assert.equal(seasonPointsForRank(3, 8, 8), 3);
  assert.equal(seasonPointsForRank(4, 8, 8), 1);
  assert.equal(seasonPointsForRank(7, 8, 8), 1);
  assert.equal(seasonPointsForRank(8, 8, 8), -2);

  assert.equal(seasonPointsForRank(1, 2, 2), 7);
  assert.equal(seasonPointsForRank(2, 2, 2), -2);
  assert.equal(seasonPointsForRank(1, 3, 3), 7);
  assert.equal(seasonPointsForRank(2, 3, 3), 5);
  assert.equal(seasonPointsForRank(3, 3, 3), -2);

  assert.equal(seasonPointsForRank(1, 5, 5), 7);
  assert.equal(seasonPointsForRank(1, 5, 5), 7);
  assert.equal(seasonPointsForRank(4, 5, 4), -2);
});

test('individual rounds award the exact season points table and allow negative totals', async () => {
  await withServer(async ({ db }) => {
    const created = createSociety(db, { name: 'Points Society', pin: '2468', seasonYear: 2026 });
    const names = ['Priya Shah', 'Ben Hargreaves', 'Callum Reid', 'Dylan Moss', 'Ewan Fraser'];
    const members = names.map((name, index) => addSocietyMember(db, created.society, { name, handicapIndex: 10 + index }));
    const round = createSocietyRound(db, created.society, {
      courseId: 'secret-valley',
      formatText: 'Singles Stableford, 95% handicap',
      playedOn: '2026-04-04',
      memberIds: members.map((m) => m.id),
    });
    fillStableford(db, round.event, {
      'Priya Shah': 3,
      'Ben Hargreaves': 4,
      'Callum Reid': 5,
      'Dylan Moss': 6,
      'Ewan Fraser': 7,
    });

    const results = playerResultsForRound(db, round.event, db.prepare('SELECT * FROM rounds WHERE event_id = ?').get(round.event.id));
    const byName = Object.fromEntries(results.map((row) => [row.name, row]));
    assert.equal(byName['Priya Shah'].seasonPoints, 7);
    assert.equal(byName['Ben Hargreaves'].seasonPoints, 5);
    assert.equal(byName['Callum Reid'].seasonPoints, 3);
    assert.equal(byName['Dylan Moss'].seasonPoints, 1);
    assert.equal(byName['Ewan Fraser'].seasonPoints, -2);
    assert.equal(byName['Priya Shah'].seasonPointsLabel, '+7');
    assert.equal(byName['Ewan Fraser'].placeLabel, 'Last');

    const season = buildSeasonLeaderboard(db, created.society, 2026);
    assert.equal(season.entries.find((e) => e.name === 'Ewan Fraser').seasonPoints, -2);
    assert.equal(season.pointsLegend, '1st +7 · 2nd +5 · 3rd +3 · Field +1 · Last −2');
  });
});

test('tied individual places share +7 or -2 and ghost players never appear on the season board', async () => {
  await withServer(async ({ db }) => {
    const created = createSociety(db, { name: 'Tie Society', pin: '2468', seasonYear: 2026 });
    const priya = addSocietyMember(db, created.society, { name: 'Priya Shah', handicapIndex: 10 });
    const ben = addSocietyMember(db, created.society, { name: 'Ben Hargreaves', handicapIndex: 10 });
    const callum = addSocietyMember(db, created.society, { name: 'Callum Reid', handicapIndex: 10 });
    const dylan = addSocietyMember(db, created.society, { name: 'Dylan Moss', handicapIndex: 10 });
    const round = createSocietyRound(db, created.society, {
      courseId: 'secret-valley',
      formatText: 'Singles Stableford, 95% handicap',
      playedOn: '2026-05-05',
      memberIds: [priya.id, ben.id, callum.id, dylan.id],
    });
    fillStableford(db, round.event, {
      'Priya Shah': 3,
      'Ben Hargreaves': 3,
      'Callum Reid': 6,
      'Dylan Moss': 6,
    });
    db.prepare(`
      INSERT INTO players (id, event_id, name, handicap_index, is_ghost, ghost_rule, ghost_source_player_id, society_member_id)
      VALUES ('pl_ghost', ?, 'Ghost — Net Par', 18, 1, 'net_par', NULL, NULL)
    `).run(round.event.id);

    const results = playerResultsForRound(db, round.event, db.prepare('SELECT * FROM rounds WHERE event_id = ?').get(round.event.id));
    assert.equal(results.some((row) => /ghost/i.test(row.name)), false);
    const byName = Object.fromEntries(results.map((row) => [row.name, row]));
    assert.equal(byName['Priya Shah'].seasonPoints, 7);
    assert.equal(byName['Ben Hargreaves'].seasonPoints, 7);
    assert.equal(byName['Callum Reid'].seasonPoints, -2);
    assert.equal(byName['Dylan Moss'].seasonPoints, -2);

    const season = buildSeasonLeaderboard(db, created.society, 2026);
    assert.equal(season.entries.some((e) => /ghost/i.test(e.name)), false);
    assert.equal(season.entries.length, 4);
  });
});

test('team and pairs formats give every real member the team finishing points', async () => {
  await withServer(async ({ db }) => {
    const created = createSociety(db, { name: 'Team Society', pin: '2468', seasonYear: 2026 });
    const members = [
      'Priya Shah', 'Ben Hargreaves', 'Callum Reid', 'Dylan Moss',
      'Ewan Fraser', 'Finlay Grant', 'George Patel', 'Hannah Brooks',
    ].map((name) => addSocietyMember(db, created.society, { name, handicapIndex: 12 }));
    const ids = members.map((m) => m.id);

    const shambles = createSocietyRound(db, created.society, {
      courseId: 'elea-estate',
      formatText: '4-ball shambles, 85% handicap, 3 drives each, best 2 stableford count',
      playedOn: '2026-06-06',
      memberIds: ids,
    });
    const shamblesRound = db.prepare('SELECT * FROM rounds WHERE event_id = ?').get(shambles.event.id);
    const shamblesGroups = db.prepare('SELECT * FROM groups WHERE round_id = ? ORDER BY sort_order').all(shamblesRound.id);
    const shamblesPlayers = db.prepare('SELECT * FROM players WHERE event_id = ?').all(shambles.event.id);
    const shamblesScores = {};
    JSON.parse(shamblesGroups[0].player_ids_json).forEach((pid) => {
      shamblesScores[shamblesPlayers.find((p) => p.id === pid).name] = 3;
    });
    JSON.parse(shamblesGroups[1].player_ids_json).forEach((pid) => {
      shamblesScores[shamblesPlayers.find((p) => p.id === pid).name] = 6;
    });
    fillStableford(db, shambles.event, shamblesScores);
    const shamblesResults = playerResultsForRound(db, shambles.event, shamblesRound);
    for (const pid of JSON.parse(shamblesGroups[0].player_ids_json)) {
      const name = shamblesPlayers.find((p) => p.id === pid).name;
      assert.equal(shamblesResults.find((row) => row.name === name).seasonPoints, 7);
    }
    for (const pid of JSON.parse(shamblesGroups[1].player_ids_json)) {
      const name = shamblesPlayers.find((p) => p.id === pid).name;
      assert.equal(shamblesResults.find((row) => row.name === name).seasonPoints, -2);
    }

    const vegas = createSocietyRound(db, created.society, {
      courseId: 'aphrodite-hills',
      formatText: 'Vegas pairs, A&B vs C&D, birdie flip, lowest total wins',
      playedOn: '2026-07-07',
      memberIds: ids,
    });
    const vegasRound = db.prepare('SELECT * FROM rounds WHERE event_id = ?').get(vegas.event.id);
    const vegasGroups = db.prepare('SELECT * FROM groups WHERE round_id = ? ORDER BY sort_order').all(vegasRound.id);
    const vegasPlayers = db.prepare('SELECT * FROM players WHERE event_id = ?').all(vegas.event.id);
    const vegasScores = {};
    vegasGroups.forEach((group, groupIndex) => {
      JSON.parse(group.player_ids_json).forEach((pid, playerIndex) => {
        const name = vegasPlayers.find((p) => p.id === pid).name;
        vegasScores[name] = 3 + groupIndex * 2 + (playerIndex >= 2 ? 1 : 0);
      });
    });
    fillStableford(db, vegas.event, vegasScores);
    const vegasResults = playerResultsForRound(db, vegas.event, db.prepare('SELECT * FROM rounds WHERE event_id = ?').get(vegas.event.id));
    const vegasByName = Object.fromEntries(vegasResults.map((row) => [row.name, row.seasonPoints]));
    for (const group of vegasGroups) {
      const idsForGroup = JSON.parse(group.player_ids_json);
      const pair1 = idsForGroup.slice(0, 2).map((pid) => vegasPlayers.find((p) => p.id === pid).name);
      const pair2 = idsForGroup.slice(2, 4).map((pid) => vegasPlayers.find((p) => p.id === pid).name);
      assert.equal(vegasByName[pair1[0]], vegasByName[pair1[1]]);
      assert.equal(vegasByName[pair2[0]], vegasByName[pair2[1]]);
    }
    const pairPoints = [...new Set(Object.values(vegasByName))].sort((a, b) => b - a);
    assert.deepEqual(pairPoints, [7, 5, 3, -2]);

    const scramble = createSocietyRound(db, created.society, {
      courseId: 'minthis',
      formatText: 'Texas scramble 4-ball, 25/20/15/10 team handicap, 3 drives each',
      playedOn: '2026-08-08',
      memberIds: ids,
    });
    const scrambleRound = db.prepare('SELECT * FROM rounds WHERE event_id = ?').get(scramble.event.id);
    const scrambleGroups = db.prepare('SELECT * FROM groups WHERE round_id = ? ORDER BY sort_order').all(scrambleRound.id);
    const now = new Date().toISOString();
    scrambleGroups.forEach((group, index) => {
      const playerIds = JSON.parse(group.player_ids_json);
      for (let hole = 1; hole <= 18; hole += 1) {
        const gross = index === 0 ? 3 : 6;
        db.prepare(`
          INSERT INTO team_holes (round_id, group_id, hole, gross, drive_player_id, updated_at)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(scrambleRound.id, group.id, hole, gross, playerIds[0], now);
        for (const pid of playerIds) {
          db.prepare(`
            INSERT INTO scores (round_id, group_id, player_id, hole, gross, drive_used, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
          `).run(scrambleRound.id, group.id, pid, hole, gross, pid === playerIds[0] ? 1 : 0, now);
        }
      }
    });
    db.prepare('UPDATE events SET revealed = 1 WHERE id = ?').run(scramble.event.id);
    const scrambleResults = playerResultsForRound(db, scramble.event, scrambleRound);
    const firstTeam = JSON.parse(scrambleGroups[0].player_ids_json);
    const lastTeam = JSON.parse(scrambleGroups[1].player_ids_json);
    const players = db.prepare('SELECT * FROM players WHERE event_id = ?').all(scramble.event.id);
    for (const pid of firstTeam) {
      const name = players.find((p) => p.id === pid).name;
      assert.equal(scrambleResults.find((row) => row.name === name).seasonPoints, 7);
    }
    for (const pid of lastTeam) {
      const name = players.find((p) => p.id === pid).name;
      assert.equal(scrambleResults.find((row) => row.name === name).seasonPoints, -2);
    }
  });
});

test('an incomplete Vegas fourball does not win with a zero pair total', async () => {
  await withServer(async ({ db }) => {
    const created = createSociety(db, { name: 'Vegas Society', pin: '2468', seasonYear: 2026 });
    const members = ['Priya Shah', 'Ben Hargreaves', 'Callum Reid', 'Dylan Moss', 'Ewan Fraser']
      .map((name) => addSocietyMember(db, created.society, { name, handicapIndex: 12 }));
    const round = createSocietyRound(db, created.society, {
      courseId: 'aphrodite-hills',
      formatText: 'Vegas pairs, A&B vs C&D, birdie flip, lowest total wins',
      playedOn: '2026-04-19',
      memberIds: members.map((m) => m.id),
    });
    fillStableford(db, round.event, {
      'Priya Shah': 4,
      'Ben Hargreaves': 4,
      'Callum Reid': 5,
      'Dylan Moss': 5,
      'Ewan Fraser': 3,
    });
    const results = playerResultsForRound(db, round.event, db.prepare('SELECT * FROM rounds WHERE event_id = ?').get(round.event.id));
    const priya = results.find((row) => row.name === 'Priya Shah');
    assert.equal(priya, undefined);
    assert.equal(results.every((row) => row.roundScore > 0), true);
    assert.equal(results.some((row) => row.seasonPoints === 7), true);
  });
});

test('existing trip tables survive society migration on an already-open database', async () => {
  const dbPath = path.join(os.tmpdir(), `foremat-legacy-${Date.now()}.db`);
  const db = openDatabase(dbPath);
  db.prepare(`
    INSERT INTO events (id, code, name, kind, organiser_pin, organiser_token, blackout_after_hole, revealed, current_round_id, created_at)
    VALUES ('evt_legacy', 'PAR-111', 'Legacy trip', 'trip', '2468', 'token', 15, 0, 'rnd_legacy', '2026-01-01T00:00:00.000Z')
  `).run();
  db.close();

  const reopened = openDatabase(dbPath);
  const event = reopened.prepare('SELECT * FROM events WHERE code = ?').get('PAR-111');
  assert.equal(event.name, 'Legacy trip');
  const tables = reopened.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all().map((row) => row.name);
  assert.equal(tables.includes('societies'), true);
  assert.equal(tables.includes('society_members'), true);
  const roundCols = reopened.prepare('PRAGMA table_info(rounds)').all().map((c) => c.name);
  assert.equal(roundCols.includes('played_on'), true);
  reopened.close();
  fs.rmSync(dbPath, { force: true });
});
