import { parseFormat } from './scoring/parser.js';
import { id, token } from './ids.js';

const DEMO_CODE = 'PAR-482';
const DEMO_PIN = '2468';

const PLAYERS = [
  { name: 'Alistair Crowe', hi: 8.4 },
  { name: 'Ben Hargreaves', hi: 12.1 },
  { name: 'Callum Reid', hi: 16.7 },
  { name: 'Dylan Moss', hi: 21.3 },
  { name: 'Ewan Fraser', hi: 6.2 },
  { name: 'Finlay Grant', hi: 11.8 },
  { name: 'George Patel', hi: 14.5 },
  { name: 'Hamish Boyd', hi: 18.9 },
  { name: 'Iain McLeod', hi: 9.6 },
  { name: 'James Whitaker', hi: 13.2 },
  { name: 'Kieran Walsh', hi: 17.4 },
  { name: 'Liam O\'Connor', hi: 22.0 },
  { name: 'Morgan Ellis', hi: 7.8 },
  { name: 'Niall Byrne', hi: 10.4 },
  { name: 'Owen Pritchard', hi: 15.6 },
  { name: 'Ghost — Net Par', hi: 18.0, ghost: true, ghostRule: 'net_par' },
  { name: 'Rory Campbell', hi: 5.1 },
  { name: 'Stuart Lang', hi: 12.8 },
  { name: 'Tom Ellison', hi: 19.2 },
  { name: 'Will Hart', hi: 24.1 },
];

function mulberry32(seed) {
  let t = seed;
  return () => {
    t += 0x6D2B79F5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function plausibleGross(par, hi, rand) {
  const noise = rand();
  let gross = par + Math.round((hi - 10) / 8);
  if (noise < 0.12) gross -= 1;
  else if (noise > 0.82) gross += 1;
  if (noise > 0.95) gross += 1;
  return Math.max(2, Math.min(9, gross));
}

export function ensureDemoTrip(db) {
  const existing = db.prepare('SELECT * FROM events WHERE code = ?').get(DEMO_CODE);
  if (existing) return existing;
  return createDemoTrip(db);
}

export function createDemoTrip(db) {
  const existing = db.prepare('SELECT id FROM events WHERE code = ?').get(DEMO_CODE);
  if (existing) {
    db.prepare('DELETE FROM scores WHERE round_id IN (SELECT id FROM rounds WHERE event_id = ?)').run(existing.id);
    db.prepare('DELETE FROM team_holes WHERE round_id IN (SELECT id FROM rounds WHERE event_id = ?)').run(existing.id);
    db.prepare('DELETE FROM round_handicap_overrides WHERE round_id IN (SELECT id FROM rounds WHERE event_id = ?)').run(existing.id);
    db.prepare('DELETE FROM groups WHERE round_id IN (SELECT id FROM rounds WHERE event_id = ?)').run(existing.id);
    db.prepare('DELETE FROM rounds WHERE event_id = ?').run(existing.id);
    db.prepare('DELETE FROM players WHERE event_id = ?').run(existing.id);
    db.prepare('DELETE FROM presets WHERE event_id = ?').run(existing.id);
    db.prepare('DELETE FROM events WHERE id = ?').run(existing.id);
  }

  const eventId = id('evt_');
  const round1Id = id('rnd_');
  const round2Id = id('rnd_');
  const organiserToken = token();
  const shambles = parseFormat('4-ball shambles, 85% handicap, 3 drives each, best 2 stableford count, all 4 on par 3s');
  const vegas = parseFormat('Vegas pairs, A&B vs C&D, birdie flip, gross scores, lowest total wins');

  const insertEvent = db.prepare(`
    INSERT INTO events (id, code, name, kind, organiser_pin, organiser_token, blackout_after_hole, revealed, current_round_id, created_at)
    VALUES (?, ?, ?, 'trip', ?, ?, 15, 0, ?, ?)
  `);
  const insertRound = db.prepare(`
    INSERT INTO rounds (id, event_id, name, round_number, course_id, tee_id, format_json, format_text, handicap_allowance, min_drives_per_player)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertPlayer = db.prepare(`
    INSERT INTO players (id, event_id, name, handicap_index, is_ghost, ghost_rule, ghost_source_player_id)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const insertGroup = db.prepare(`
    INSERT INTO groups (id, round_id, name, sort_order, player_ids_json)
    VALUES (?, ?, ?, ?, ?)
  `);
  const insertScore = db.prepare(`
    INSERT INTO scores (round_id, group_id, player_id, hole, gross, drive_used, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const playerIds = [];
  const now = new Date().toISOString();

  const tx = db.transaction(() => {
    insertEvent.run(eventId, DEMO_CODE, 'FOREmat Demo Trip — Shambles + Vegas', DEMO_PIN, organiserToken, round1Id, now);
    insertRound.run(round1Id, eventId, 'Round 1 — Shambles', 1, 'belfry-brabazon', 'yellow', JSON.stringify(shambles), shambles.sourceText, shambles.allowancePercent, shambles.minDrives);
    insertRound.run(round2Id, eventId, 'Round 2 — Vegas Pairs', 2, 'woodhall-spa', 'yellow', JSON.stringify(vegas), vegas.sourceText, vegas.allowancePercent, vegas.minDrives);

    PLAYERS.forEach((p) => {
      const pid = id('pl_');
      playerIds.push(pid);
      insertPlayer.run(pid, eventId, p.name, p.hi, p.ghost ? 1 : 0, p.ghostRule || null, null);
    });

    const groups = [
      playerIds.slice(0, 4),
      playerIds.slice(4, 8),
      playerIds.slice(8, 12),
      playerIds.slice(12, 16),
      playerIds.slice(16, 20),
    ];

    const rand = mulberry32(48215);
    const courseHolesRound1 = 18;
    const groupProgressR1 = [18, 18, 17, 16, 15];
    const groupProgressR2 = [17, 16, 15, 14, 12];

    groups.forEach((idsForGroup, gi) => {
      const g1 = id('grp_');
      const g2 = id('grp_');
      insertGroup.run(g1, round1Id, `Fourball ${gi + 1}`, gi + 1, JSON.stringify(idsForGroup));
      insertGroup.run(g2, round2Id, `Fourball ${gi + 1}`, gi + 1, JSON.stringify(idsForGroup));

      const driveTally = Object.fromEntries(idsForGroup.map((pid) => [pid, 0]));

      for (let hole = 1; hole <= groupProgressR1[gi]; hole += 1) {
        const driverIndex = hole <= 12 ? (hole - 1) % 4 : idsForGroup.findIndex((pid) => driveTally[pid] < 3);
        const driver = idsForGroup[driverIndex === -1 ? (hole - 1) % 4 : driverIndex];
        idsForGroup.forEach((pid, pi) => {
          const player = PLAYERS[gi * 4 + pi];
          if (player.ghost) return;
          const gross = plausibleGross(hole % 3 === 0 ? 3 : 4, player.hi, rand);
          const driveUsed = pid === driver ? 1 : 0;
          if (driveUsed) driveTally[pid] += 1;
          insertScore.run(round1Id, g1, pid, hole, gross, driveUsed, now);
        });
      }

      for (let hole = 1; hole <= groupProgressR2[gi]; hole += 1) {
        idsForGroup.forEach((pid, pi) => {
          const player = PLAYERS[gi * 4 + pi];
          if (player.ghost) return;
          let gross = plausibleGross(4, player.hi, rand);
          if (gi === 0 && hole === 4 && pi === 0) gross = 3;
          if (gi === 0 && hole === 4 && pi === 1) gross = 5;
          if (gi === 0 && hole === 4 && pi === 2) gross = 4;
          if (gi === 0 && hole === 4 && pi === 3) gross = 5;
          insertScore.run(round2Id, g2, pid, hole, gross, 0, now);
        });
      }
    });
  });

  tx();
  return db.prepare('SELECT * FROM events WHERE id = ?').get(eventId);
}

export { DEMO_CODE, DEMO_PIN };
