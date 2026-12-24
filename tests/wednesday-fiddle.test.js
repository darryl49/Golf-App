import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.js';
import { openDatabase } from '../server/db.js';
import {
  addSocietyMember,
  buildSeasonLeaderboard,
  createSocietyRound,
  getSocietyByCode,
  listSocietyMembers,
  removeSocietyMember,
  updateSocietyMember,
} from '../server/societyService.js';
import {
  ensureWednesdayFiddle,
  WEDNESDAY_FIDDLE_BEST_N,
  WEDNESDAY_FIDDLE_CODE,
  WEDNESDAY_FIDDLE_MEMBERS,
  WEDNESDAY_FIDDLE_NAME,
  WEDNESDAY_FIDDLE_PIN,
} from '../server/wednesdayFiddle.js';

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, url: `http://127.0.0.1:${port}` });
    });
  });
}

async function withServer(fn) {
  const dbPath = path.join(os.tmpdir(), `foremat-twf-${Date.now()}-${Math.random()}.db`);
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

test('Wednesday Fiddle sheet lists all 46 Order of Merit members', () => {
  assert.equal(WEDNESDAY_FIDDLE_MEMBERS.length, 46);
  assert.equal(WEDNESDAY_FIDDLE_MEMBERS[0].name, 'John Collinson');
  assert.equal(WEDNESDAY_FIDDLE_MEMBERS[0].total, 104);
  assert.equal(WEDNESDAY_FIDDLE_MEMBERS[1].name, 'Andy Baillie');
  assert.equal(WEDNESDAY_FIDDLE_MEMBERS[2].name, 'Rob Humphreys');
  assert.equal(WEDNESDAY_FIDDLE_MEMBERS[3].name, 'Sandy McNicol');
  assert.equal(WEDNESDAY_FIDDLE_MEMBERS[36].name, 'Darryll');
  assert.equal(WEDNESDAY_FIDDLE_MEMBERS[44].name, 'Matt Storey');
  assert.equal(WEDNESDAY_FIDDLE_MEMBERS[45].name, 'Alfie');
  assert.equal(WEDNESDAY_FIDDLE_MEMBERS[45].total, -2);
  for (const row of WEDNESDAY_FIDDLE_MEMBERS) {
    assert.equal(row.gross + row.penalties, row.total);
  }
});

test('startup upsert seeds The Wednesday Fiddle with 46 members and Best 15 to count', async () => {
  await withServer(async ({ db, url }) => {
    const society = ensureWednesdayFiddle(db);
    assert.equal(society.code, WEDNESDAY_FIDDLE_CODE);
    assert.equal(society.name, WEDNESDAY_FIDDLE_NAME);
    assert.equal(society.admin_pin, WEDNESDAY_FIDDLE_PIN);
    assert.equal(society.season_year, 2026);
    assert.equal(society.scoring_rule, 'best_n');
    assert.equal(society.best_n, WEDNESDAY_FIDDLE_BEST_N);

    const members = listSocietyMembers(db, society.id);
    assert.equal(members.length, 46);
    assert.equal(members.every((member) => member.handicapIndex === 18), true);
    for (const row of WEDNESDAY_FIDDLE_MEMBERS) {
      assert.equal(members.some((member) => member.name === row.name), true);
    }

    const opened = await json(`${url}/api/wednesday-fiddle`);
    assert.equal(opened.res.status, 200);
    assert.equal(opened.body.code, WEDNESDAY_FIDDLE_CODE);
    assert.equal(opened.body.pin, WEDNESDAY_FIDDLE_PIN);

    const join = await json(`${url}/api/join/${WEDNESDAY_FIDDLE_CODE}`);
    assert.equal(join.body.type, 'society');
    assert.equal(join.body.name, WEDNESDAY_FIDDLE_NAME);

    const unlock = await json(`${url}/api/societies/${WEDNESDAY_FIDDLE_CODE}/admin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: WEDNESDAY_FIDDLE_PIN }),
    });
    assert.equal(unlock.res.status, 200);
  });
});

test('Wednesday Fiddle upsert is idempotent and never overwrites admin edits or removals', async () => {
  await withServer(async ({ db, url }) => {
    const first = ensureWednesdayFiddle(db);
    const john = listSocietyMembers(db, first.id).find((member) => member.name === 'John Collinson');
    const alfie = listSocietyMembers(db, first.id).find((member) => member.name === 'Alfie');
    updateSocietyMember(db, first, john.id, { handicapIndex: 12.4 });
    removeSocietyMember(db, first, alfie.id);
    addSocietyMember(db, first, { name: 'Guest Player', handicapIndex: 9.1 });

    const second = ensureWednesdayFiddle(db);
    const third = ensureWednesdayFiddle(db);
    assert.equal(second.id, first.id);
    assert.equal(third.id, first.id);

    const members = listSocietyMembers(db, first.id);
    assert.equal(members.length, 46);
    assert.equal(members.find((member) => member.name === 'John Collinson').handicapIndex, 12.4);
    assert.equal(members.some((member) => member.name === 'Alfie'), false);
    assert.equal(members.some((member) => member.name === 'Guest Player'), true);

    const again = await json(`${url}/api/wednesday-fiddle`);
    assert.equal(again.body.code, WEDNESDAY_FIDDLE_CODE);
    const roster = await json(`${url}/api/societies/${WEDNESDAY_FIDDLE_CODE}/members`);
    assert.equal(roster.body.members.length, 46);
    assert.equal(roster.body.members.find((member) => member.name === 'John Collinson').handicapIndex, 12.4);
    assert.equal(roster.body.members.some((member) => member.name === 'Alfie'), false);

    const baselines = db.prepare('SELECT COUNT(*) AS n FROM society_season_baselines WHERE society_id = ?').get(first.id);
    assert.equal(baselines.n, 46);
    const societies = db.prepare('SELECT COUNT(*) AS n FROM societies WHERE code = ?').get(WEDNESDAY_FIDDLE_CODE);
    assert.equal(societies.n, 1);
  });
});

test('2026 Order of Merit matches the Wednesday Fiddle sheet and 2027 starts fresh', async () => {
  await withServer(async ({ db, url }) => {
    const society = ensureWednesdayFiddle(db);
    const season = buildSeasonLeaderboard(db, society, 2026);
    assert.equal(season.year, 2026);
    assert.equal(season.bestN, 15);
    assert.match(season.scoringRuleLabel, /Best 15 to count/);
    assert.equal(season.orderOfMeritTitle, '2026 Order of Merit');
    assert.equal(season.asOf, '2026-12-19');
    assert.equal(season.entries.length, 46);
    assert.equal(season.entries[0].name, 'John Collinson');
    assert.equal(season.entries[0].seasonPoints, 104);
    assert.equal(season.entries[0].grossPoints, 106);
    assert.equal(season.entries[0].penalties, -2);
    assert.equal(season.entries[0].qualifiersLabel, '16 (15)');
    assert.equal(season.entries[0].position, 1);

    const tiedSecond = season.entries.filter((entry) => entry.seasonPoints === 103);
    assert.deepEqual(tiedSecond.map((entry) => entry.name), ['Andy Baillie', 'Rob Humphreys', 'Sandy McNicol']);
    assert.equal(tiedSecond.every((entry) => entry.position === 2), true);
    assert.equal(season.entries[4].name, 'Freddy H');
    assert.equal(season.entries[4].position, 5);

    for (const row of WEDNESDAY_FIDDLE_MEMBERS) {
      const entry = season.entries.find((item) => item.name === row.name);
      assert.equal(entry.seasonPoints, row.total);
      assert.equal(entry.grossPoints, row.gross);
      assert.equal(entry.penalties, row.penalties);
      assert.equal(entry.roundsPlayed, row.qualifiers);
      assert.equal(entry.countedRounds, row.counted);
    }

    const storey = season.entries.find((entry) => entry.name === 'Matt Storey');
    const alfie = season.entries.find((entry) => entry.name === 'Alfie');
    assert.equal(storey.seasonPoints, -2);
    assert.equal(alfie.seasonPoints, -2);
    assert.equal(storey.position, 45);
    assert.equal(alfie.position, 45);

    const apiSeason = await json(`${url}/api/societies/${WEDNESDAY_FIDDLE_CODE}/season?year=2026`);
    assert.equal(apiSeason.body.entries[0].name, 'John Collinson');
    assert.equal(apiSeason.body.entries[0].seasonPoints, 104);
    assert.equal(apiSeason.body.scoringRuleLabel, 'Best 15 to count');

    const year2027 = buildSeasonLeaderboard(db, society, 2027);
    assert.equal(year2027.entries.length, 46);
    assert.equal(year2027.entries.every((entry) => entry.seasonPoints === 0 && entry.roundsPlayed === 0), true);
    assert.equal(year2027.orderOfMerit, false);
  });
});

test('a new 2026 Wednesday Fiddle round adds +7 / +5 / +3 / +1 / -2 onto the Order of Merit', async () => {
  await withServer(async ({ db }) => {
    const society = ensureWednesdayFiddle(db);
    const members = listSocietyMembers(db, society.id);
    const playingNames = ['John Collinson', 'Andy Baillie', 'Jim Hinder', 'Darryll', 'Alfie'];
    const playing = playingNames.map((name) => members.find((member) => member.name === name));

    const round = createSocietyRound(db, society, {
      name: 'Late December Stableford',
      courseId: 'secret-valley',
      formatText: 'Singles Stableford, 95% handicap',
      playedOn: '2026-12-23',
      memberIds: playing.map((member) => member.id),
    });
    fillStableford(db, round.event, {
      'John Collinson': 3,
      'Andy Baillie': 4,
      'Jim Hinder': 5,
      Darryll: 6,
      Alfie: 7,
    });

    const season = buildSeasonLeaderboard(db, getSocietyByCode(db, WEDNESDAY_FIDDLE_CODE), 2026);
    const byName = Object.fromEntries(season.entries.map((entry) => [entry.name, entry]));
    assert.equal(byName['John Collinson'].seasonPoints, 111);
    assert.equal(byName['John Collinson'].grossPoints, 113);
    assert.equal(byName['John Collinson'].roundsPlayed, 17);
    assert.equal(byName['Andy Baillie'].seasonPoints, 108);
    assert.equal(byName['Jim Hinder'].seasonPoints, 88);
    assert.equal(byName.Darryll.seasonPoints, 8);
    assert.equal(byName.Alfie.seasonPoints, -4);
    assert.equal(byName.Alfie.penalties, -4);
    assert.equal(byName['Rob Humphreys'].seasonPoints, 103);
    assert.equal(season.rounds.length, 1);

    const nextYear = createSocietyRound(db, society, {
      name: 'January 2027 Stableford',
      courseId: 'secret-valley',
      formatText: 'Singles Stableford, 95% handicap',
      playedOn: '2027-01-07',
      memberIds: playing.map((member) => member.id),
    });
    fillStableford(db, nextYear.event, {
      'John Collinson': 3,
      'Andy Baillie': 4,
      'Jim Hinder': 5,
      Darryll: 6,
      Alfie: 7,
    });

    const season2026 = buildSeasonLeaderboard(db, society, 2026);
    assert.equal(season2026.entries.find((entry) => entry.name === 'John Collinson').seasonPoints, 111);

    const season2027 = buildSeasonLeaderboard(db, society, 2027);
    const y2027 = Object.fromEntries(season2027.entries.map((entry) => [entry.name, entry]));
    assert.equal(y2027['John Collinson'].seasonPoints, 7);
    assert.equal(y2027['Andy Baillie'].seasonPoints, 5);
    assert.equal(y2027['Jim Hinder'].seasonPoints, 3);
    assert.equal(y2027.Darryll.seasonPoints, 1);
    assert.equal(y2027.Alfie.seasonPoints, -2);
    assert.equal(y2027['Rob Humphreys'].seasonPoints, 0);
    assert.equal(season2027.orderOfMerit, false);
  });
});
