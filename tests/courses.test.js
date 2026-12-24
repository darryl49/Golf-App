import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { COURSES, courseMatchesQuery, findCourse, findTee } from '../server/data/courses.js';
import { openDatabase } from '../server/db.js';
import { getCourse, listCourses } from '../server/eventService.js';
import { computePlayerHandicaps, courseHandicap, playingHandicap, shotMap, stablefordPoints } from '../server/scoring/handicap.js';

const PAPHOS_IDS = ['secret-valley', 'elea-estate', 'aphrodite-hills', 'minthis'];

function isPermutationOf1to18(values) {
  if (!Array.isArray(values) || values.length !== 18) return false;
  const seen = new Set(values);
  if (seen.size !== 18) return false;
  for (let n = 1; n <= 18; n += 1) {
    if (!seen.has(n)) return false;
  }
  return true;
}

function sum(values) {
  return values.reduce((total, value) => total + value, 0);
}

test('every built-in course has labelled tees with Slope, Course Rating, Par and 18 holes', () => {
  assert.equal(COURSES.length >= 23, true);
  assert.equal(COURSES.some((course) => course.id === 'belfry-brabazon'), true);
  for (const id of PAPHOS_IDS) {
    assert.equal(COURSES.some((course) => course.id === id), true, `${id} should be seeded`);
  }

  for (const course of COURSES) {
    assert.equal(course.tees.length > 0, true, `${course.name} needs tees`);
    const colours = new Set(course.tees.map((tee) => tee.colour));
    assert.equal(colours.has('yellow') || colours.has('white') || colours.has('red'), true, `${course.name} needs a named tee colour`);
    for (const tee of course.tees) {
      assert.ok(tee.name, `${course.name} tee needs a name`);
      assert.equal(tee.slopeRating > 0, true, `${course.name} ${tee.name} needs Slope Rating`);
      assert.equal(tee.courseRating > 0, true, `${course.name} ${tee.name} needs Course Rating`);
      assert.equal(tee.par > 0, true, `${course.name} ${tee.name} needs Par`);
      assert.equal(tee.holes.length, 18, `${course.name} ${tee.name} needs 18 holes`);
      assert.equal(tee.holes.reduce((total, hole) => total + hole.par, 0), tee.par);
      assert.equal(isPermutationOf1to18(tee.holes.map((hole) => hole.strokeIndex)), true, `${course.name} ${tee.name} stroke indexes`);
    }
  }
});

test('Paphos catalog includes the four verified Cyprus courses', () => {
  const names = {
    'secret-valley': 'Secret Valley Golf Club',
    'elea-estate': 'Elea Estate Golf Club',
    'aphrodite-hills': 'Aphrodite Hills Golf',
    minthis: 'Minthis Golf Club (Minthis Hills)',
  };
  for (const id of PAPHOS_IDS) {
    const course = findCourse(id);
    assert.ok(course, `${id} should be in the catalog`);
    assert.equal(course.name, names[id]);
    assert.equal(course.holesCount, 18);
    assert.equal(course.tees.every((tee) => tee.holes.length === 18), true);
  }
  assert.equal(findCourse('minthis').location, 'Tsada, Paphos, Cyprus');
  assert.equal(courseMatchesQuery(findCourse('minthis'), 'Minthis'), true);
  assert.equal(courseMatchesQuery(findCourse('minthis'), 'Minthis Hills'), true);
});

test('each Paphos tee parByHole sums to that tee par', () => {
  for (const id of PAPHOS_IDS) {
    const course = findCourse(id);
    for (const tee of course.tees) {
      assert.equal(tee.parByHole.length, 18, `${course.name} ${tee.name} needs 18 pars`);
      assert.equal(sum(tee.parByHole), tee.par, `${course.name} ${tee.name} parByHole must sum to ${tee.par}`);
      assert.equal(sum(tee.holes.map((hole) => hole.par)), tee.par);
      assert.equal(sum(tee.holeLengths), tee.length, `${course.name} ${tee.name} hole lengths must match tee length`);
    }
  }
});

test('Paphos men and ladies stroke indexes are permutations of 1 to 18', () => {
  for (const id of PAPHOS_IDS) {
    const course = findCourse(id);
    assert.equal(isPermutationOf1to18(course.mensStrokeIndex), true, `${course.name} men SI`);
    assert.equal(isPermutationOf1to18(course.ladiesStrokeIndex), true, `${course.name} ladies SI`);
    for (const tee of course.tees) {
      const expected = tee.gender === 'Women' ? course.ladiesStrokeIndex : course.mensStrokeIndex;
      assert.deepEqual(tee.strokeIndexByHole, expected);
      assert.equal(isPermutationOf1to18(tee.holes.map((hole) => hole.strokeIndex)), true);
    }
  }
});

test('Minthis and Elea use tee-specific pars and ladies stroke indexes', () => {
  const minthis = findCourse('minthis');
  assert.equal(findTee(minthis, 'white-men').par, 72);
  assert.equal(findTee(minthis, 'yellow-men').par, 71);
  assert.equal(findTee(minthis, 'blue-women').par, 74);
  assert.equal(findTee(minthis, 'red-women').par, 73);
  assert.equal(findTee(minthis, 'white-men').holes[9].par, 5);
  assert.equal(findTee(minthis, 'yellow-men').holes[9].par, 4);
  assert.equal(findTee(minthis, 'blue-women').holes[5].par, 5);
  assert.equal(findTee(minthis, 'white-men').holes[11].strokeIndex, 1);
  assert.equal(findTee(minthis, 'blue-women').holes[9].strokeIndex, 1);

  const elea = findCourse('elea-estate');
  assert.equal(findTee(elea, 'yellow-men').par, 71);
  assert.equal(findTee(elea, 'yellow-women').par, 74);
  assert.equal(findTee(elea, 'red-women').par, 72);
  assert.deepEqual(findTee(elea, 'yellow-women').parByHole, [4, 5, 3, 4, 5, 4, 3, 4, 5, 4, 3, 5, 4, 3, 4, 4, 5, 5]);
  assert.deepEqual(findTee(elea, 'red-women').parByHole, [4, 5, 3, 4, 4, 4, 3, 4, 5, 4, 3, 5, 4, 3, 4, 4, 5, 4]);
  assert.equal(findTee(elea, 'yellow-men').holes[0].strokeIndex, 12);
  assert.equal(findTee(elea, 'yellow-women').holes[0].strokeIndex, 14);
});

test('WHS Course and Playing Handicap use each Paphos tee CR, slope and par', () => {
  const samples = [
    { courseId: 'secret-valley', teeId: 'black-men', hi: 12.4, course: 15, playing95: 14 },
    { courseId: 'elea-estate', teeId: 'yellow-women', hi: 18, course: 21, playing95: 20 },
    { courseId: 'aphrodite-hills', teeId: 'white-men', hi: 10, course: 12, playing95: 11 },
    { courseId: 'minthis', teeId: 'yellow-men', hi: 18, course: 20, playing95: 19 },
    { courseId: 'minthis', teeId: 'blue-women', hi: 18, course: 23, playing95: 22 },
  ];

  for (const sample of samples) {
    const tee = findTee(findCourse(sample.courseId), sample.teeId);
    const expectedCourse = Math.round(sample.hi * (tee.slopeRating / 113) + (tee.courseRating - tee.par));
    assert.equal(courseHandicap(sample.hi, tee.slopeRating, tee.courseRating, tee.par), expectedCourse);
    assert.equal(expectedCourse, sample.course);
    const handicaps = computePlayerHandicaps({
      handicapIndex: sample.hi,
      slopeRating: tee.slopeRating,
      courseRating: tee.courseRating,
      par: tee.par,
      allowancePercent: 95,
    });
    assert.equal(handicaps.courseHandicap, sample.course);
    assert.equal(handicaps.playingHandicap, playingHandicap(sample.course, 95));
    assert.equal(handicaps.playingHandicap, sample.playing95);
  }

  for (const id of PAPHOS_IDS) {
    for (const tee of findCourse(id).tees) {
      const course = courseHandicap(8.4, tee.slopeRating, tee.courseRating, tee.par);
      const playing = playingHandicap(course, 95);
      assert.equal(Number.isInteger(course), true);
      assert.equal(Number.isInteger(playing), true);
    }
  }
});

test('shot allocation and Stableford use the selected tee stroke index and par', () => {
  const minthis = findCourse('minthis');
  const white = findTee(minthis, 'white-men');
  const yellow = findTee(minthis, 'yellow-men');
  const blue = findTee(minthis, 'blue-women');

  const whiteShots = shotMap(1, white.holes);
  const blueShots = shotMap(1, blue.holes);
  assert.equal(whiteShots.find((row) => row.hole === 12).shots, 1);
  assert.equal(whiteShots.find((row) => row.hole === 10).shots, 0);
  assert.equal(blueShots.find((row) => row.hole === 10).shots, 1);
  assert.equal(blueShots.find((row) => row.hole === 12).shots, 0);

  assert.equal(stablefordPoints(4, yellow.holes[9].par), 2);
  assert.equal(stablefordPoints(4, white.holes[9].par), 3);
});

test('legacy yellow tee id still resolves on Paphos courses', () => {
  assert.equal(findTee(findCourse('secret-valley'), 'yellow').id, 'yellow-men');
  assert.equal(findTee(findCourse('minthis'), 'yellow').id, 'yellow-men');
  assert.equal(findTee(findCourse('belfry-brabazon'), 'yellow').id, 'yellow');
});

test('startup sync upserts built-in Paphos courses into an existing database', () => {
  const dbPath = path.join(os.tmpdir(), `foremat-sync-${Date.now()}-${Math.random()}.db`);
  const legacy = new Database(dbPath);
  legacy.exec(`
    CREATE TABLE courses (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      location TEXT,
      custom INTEGER NOT NULL DEFAULT 0,
      tees_json TEXT NOT NULL
    );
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
  `);
  const belfry = COURSES.find((course) => course.id === 'belfry-brabazon');
  legacy.prepare('INSERT INTO courses (id, name, location, custom, tees_json) VALUES (?, ?, ?, 0, ?)').run(
    belfry.id,
    belfry.name,
    belfry.location,
    JSON.stringify(belfry.tees),
  );
  legacy.prepare(`
    INSERT INTO events (id, code, name, kind, organiser_pin, organiser_token, blackout_after_hole, revealed, current_round_id, created_at)
    VALUES ('evt_keep', 'PAR-111', 'Keep this trip', 'trip', '1234', 'token', 15, 0, 'rnd_keep', '2026-01-01T00:00:00.000Z')
  `).run();
  legacy.close();

  const db = openDatabase(dbPath);
  try {
    const courses = listCourses(db);
    for (const id of PAPHOS_IDS) {
      const course = getCourse(db, id);
      assert.ok(course, `${id} should sync on startup`);
      assert.equal(course.tees.length > 0, true);
      assert.equal(course.tees[0].holes.length, 18);
    }
    const minthis = listCourses(db, 'Minthis Hills');
    assert.equal(minthis.length, 1);
    assert.equal(minthis[0].id, 'minthis');
    const kept = db.prepare('SELECT name FROM events WHERE code = ?').get('PAR-111');
    assert.equal(kept.name, 'Keep this trip');
    assert.ok(courses.some((course) => course.id === 'belfry-brabazon'));
  } finally {
    db.close();
    fs.rmSync(dbPath, { force: true });
    fs.rmSync(`${dbPath}-wal`, { force: true });
    fs.rmSync(`${dbPath}-shm`, { force: true });
  }
});
