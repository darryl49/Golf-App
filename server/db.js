import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { COURSES } from './data/courses.js';

export function resolveDatabasePath() {
  if (process.env.DATABASE_PATH) return process.env.DATABASE_PATH;
  return path.resolve(process.cwd(), 'data', 'foremat.db');
}

export function openDatabase(databasePath = resolveDatabasePath()) {
  const dir = path.dirname(databasePath);
  fs.mkdirSync(dir, { recursive: true });
  const db = new Database(databasePath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  migrate(db);
  seedCourses(db);
  return db;
}

function columnNames(db, table) {
  return db.prepare(`PRAGMA table_info(${table})`).all().map((column) => column.name);
}

function ensureCourseColumns(db) {
  const columns = columnNames(db, 'courses');
  if (!columns.includes('aliases_json')) {
    db.exec(`ALTER TABLE courses ADD COLUMN aliases_json TEXT NOT NULL DEFAULT '[]'`);
  }
  if (!columns.includes('par')) {
    db.exec('ALTER TABLE courses ADD COLUMN par INTEGER');
  }
  if (!columns.includes('distance_unit')) {
    db.exec('ALTER TABLE courses ADD COLUMN distance_unit TEXT');
  }
}

function ensureRoundColumns(db) {
  const columns = columnNames(db, 'rounds');
  if (!columns.includes('handicap_allowance')) {
    db.exec('ALTER TABLE rounds ADD COLUMN handicap_allowance REAL');
  }
  if (!columns.includes('min_drives_per_player')) {
    db.exec('ALTER TABLE rounds ADD COLUMN min_drives_per_player INTEGER');
  }
  if (!columns.includes('played_on')) {
    db.exec('ALTER TABLE rounds ADD COLUMN played_on TEXT');
  }
  if (!columns.includes('status')) {
    db.exec(`ALTER TABLE rounds ADD COLUMN status TEXT NOT NULL DEFAULT 'live'`);
  }
}

function ensureEventColumns(db) {
  const columns = columnNames(db, 'events');
  if (!columns.includes('society_id')) {
    db.exec('ALTER TABLE events ADD COLUMN society_id TEXT');
  }
}

function ensurePlayerColumns(db) {
  const columns = columnNames(db, 'players');
  if (!columns.includes('society_member_id')) {
    db.exec('ALTER TABLE players ADD COLUMN society_member_id TEXT');
  }
}

function ensureGroupColumns(db) {
  const columns = columnNames(db, 'groups');
  if (!columns.includes('pair1_ids_json')) {
    db.exec('ALTER TABLE groups ADD COLUMN pair1_ids_json TEXT');
  }
  if (!columns.includes('pair2_ids_json')) {
    db.exec('ALTER TABLE groups ADD COLUMN pair2_ids_json TEXT');
  }
  if (!columns.includes('in_fourball_pairs')) {
    db.exec('ALTER TABLE groups ADD COLUMN in_fourball_pairs INTEGER NOT NULL DEFAULT 0');
  }
  if (!columns.includes('side_comp_format')) {
    db.exec(`ALTER TABLE groups ADD COLUMN side_comp_format TEXT NOT NULL DEFAULT 'off'`);
    const rows = db.prepare(`
      SELECT g.id AS id, g.in_fourball_pairs AS inFourballPairs, r.format_json AS formatJson
      FROM groups g
      JOIN rounds r ON r.id = g.round_id
    `).all();
    const update = db.prepare('UPDATE groups SET side_comp_format = ? WHERE id = ?');
    for (const row of rows) {
      if (!row.inFourballPairs) continue;
      const format = parseJson(row.formatJson, {});
      const pairFormat = format.competition === 'pairs'
        || format.family === 'vegas'
        || format.family === 'sixes'
        || format.family === 'pairs_betterball';
      if (!pairFormat) update.run('pairs_betterball_stableford', row.id);
    }
  }
}

function ensureRoundHandicapOverrides(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS round_handicap_overrides (
      round_id TEXT NOT NULL,
      player_id TEXT NOT NULL,
      manual_playing_handicap INTEGER NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (round_id, player_id)
    );
  `);
}

function ensureRoundPlayerTees(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS round_player_tees (
      round_id TEXT NOT NULL,
      player_id TEXT NOT NULL,
      tee_id TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (round_id, player_id)
    );
  `);
}

function ensureSocietyTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS societies (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      season_year INTEGER NOT NULL,
      admin_pin TEXT NOT NULL,
      admin_token TEXT NOT NULL,
      scoring_rule TEXT NOT NULL DEFAULT 'all',
      best_n INTEGER,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS society_members (
      id TEXT PRIMARY KEY,
      society_id TEXT NOT NULL,
      name TEXT NOT NULL,
      handicap_index REAL NOT NULL,
      gender TEXT,
      default_tee TEXT,
      removed_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (society_id) REFERENCES societies(id)
    );

    CREATE TABLE IF NOT EXISTS society_season_baselines (
      society_id TEXT NOT NULL,
      member_id TEXT NOT NULL,
      year INTEGER NOT NULL,
      qualifiers_played INTEGER NOT NULL,
      counted_rounds INTEGER NOT NULL,
      gross_points INTEGER NOT NULL,
      penalties INTEGER NOT NULL,
      total_points INTEGER NOT NULL,
      as_of TEXT,
      sort_order INTEGER,
      PRIMARY KEY (society_id, member_id, year),
      FOREIGN KEY (society_id) REFERENCES societies(id),
      FOREIGN KEY (member_id) REFERENCES society_members(id)
    );
  `);
}

function migrate(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS courses (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      location TEXT,
      custom INTEGER NOT NULL DEFAULT 0,
      tees_json TEXT NOT NULL,
      aliases_json TEXT NOT NULL DEFAULT '[]',
      par INTEGER,
      distance_unit TEXT
    );

    CREATE TABLE IF NOT EXISTS events (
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

    CREATE TABLE IF NOT EXISTS rounds (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL,
      name TEXT NOT NULL,
      round_number INTEGER NOT NULL,
      course_id TEXT,
      tee_id TEXT,
      format_json TEXT NOT NULL,
      format_text TEXT,
      handicap_allowance REAL,
      min_drives_per_player INTEGER,
      FOREIGN KEY (event_id) REFERENCES events(id)
    );

    CREATE TABLE IF NOT EXISTS players (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL,
      name TEXT NOT NULL,
      handicap_index REAL NOT NULL,
      is_ghost INTEGER NOT NULL DEFAULT 0,
      ghost_rule TEXT,
      ghost_source_player_id TEXT,
      FOREIGN KEY (event_id) REFERENCES events(id)
    );

    CREATE TABLE IF NOT EXISTS groups (
      id TEXT PRIMARY KEY,
      round_id TEXT NOT NULL,
      name TEXT NOT NULL,
      sort_order INTEGER NOT NULL,
      player_ids_json TEXT NOT NULL,
      FOREIGN KEY (round_id) REFERENCES rounds(id)
    );

    CREATE TABLE IF NOT EXISTS scores (
      round_id TEXT NOT NULL,
      group_id TEXT NOT NULL,
      player_id TEXT NOT NULL,
      hole INTEGER NOT NULL,
      gross INTEGER,
      drive_used INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (round_id, player_id, hole)
    );

    CREATE TABLE IF NOT EXISTS team_holes (
      round_id TEXT NOT NULL,
      group_id TEXT NOT NULL,
      hole INTEGER NOT NULL,
      gross INTEGER,
      drive_player_id TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (round_id, group_id, hole)
    );

    CREATE TABLE IF NOT EXISTS presets (
      id TEXT PRIMARY KEY,
      event_id TEXT,
      name TEXT NOT NULL,
      format_text TEXT,
      format_json TEXT NOT NULL
    );
  `);
  ensureCourseColumns(db);
  ensureRoundColumns(db);
  ensureEventColumns(db);
  ensurePlayerColumns(db);
  ensureGroupColumns(db);
  ensureSocietyTables(db);
  ensureRoundHandicapOverrides(db);
  ensureRoundPlayerTees(db);
}

function seedCourses(db) {
  const upsert = db.prepare(`
    INSERT INTO courses (id, name, location, custom, tees_json, aliases_json, par, distance_unit)
    VALUES (@id, @name, @location, 0, @tees_json, @aliases_json, @par, @distance_unit)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      location = excluded.location,
      tees_json = excluded.tees_json,
      aliases_json = excluded.aliases_json,
      par = excluded.par,
      distance_unit = excluded.distance_unit
    WHERE courses.custom = 0
  `);
  const tx = db.transaction(() => {
    for (const course of COURSES) {
      upsert.run({
        id: course.id,
        name: course.name,
        location: course.location,
        tees_json: JSON.stringify(course.tees),
        aliases_json: JSON.stringify(course.aliases || []),
        par: course.par ?? course.tees[0]?.par ?? null,
        distance_unit: course.distanceUnit || course.tees[0]?.unit || 'yards',
      });
    }
  });
  tx();
}

export function parseJson(value, fallback) {
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}
