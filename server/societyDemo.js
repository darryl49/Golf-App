import { parseFormat } from './scoring/parser.js';
import { id, token } from './ids.js';
import { addSocietyMember, createSociety, createSocietyRound } from './societyService.js';

export const DEMO_SOCIETY_CODE = 'SOC-2026';
export const DEMO_SOCIETY_PIN = '1357';

const MEMBERS = [
  { name: 'Priya Shah', hi: 9.2, gender: 'Women', defaultTee: 'yellow-women' },
  { name: 'Alistair Crowe', hi: 8.4, gender: 'Men', defaultTee: 'yellow-men' },
  { name: 'Ben Hargreaves', hi: 12.1, gender: 'Men', defaultTee: 'yellow-men' },
  { name: 'Callum Reid', hi: 16.7, gender: 'Men', defaultTee: 'yellow-men' },
  { name: 'Dylan Moss', hi: 21.3, gender: 'Men', defaultTee: 'yellow-men' },
  { name: 'Ewan Fraser', hi: 6.2, gender: 'Men', defaultTee: 'yellow-men' },
  { name: 'Finlay Grant', hi: 11.8, gender: 'Men', defaultTee: 'yellow-men' },
  { name: 'George Patel', hi: 14.5, gender: 'Men', defaultTee: 'yellow-men' },
  { name: 'Hannah Brooks', hi: 18.2, gender: 'Women', defaultTee: 'yellow-women' },
  { name: 'Iain McLeod', hi: 9.6, gender: 'Men', defaultTee: 'yellow-men' },
  { name: 'James Whitaker', hi: 13.2, gender: 'Men', defaultTee: 'yellow-men' },
  { name: 'Kieran Walsh', hi: 17.4, gender: 'Men', defaultTee: 'yellow-men' },
  { name: 'Liam O\'Connor', hi: 22.0, gender: 'Men', defaultTee: 'yellow-men' },
  { name: 'Morgan Ellis', hi: 7.8, gender: 'Men', defaultTee: 'yellow-men' },
  { name: 'Niall Byrne', hi: 10.4, gender: 'Men', defaultTee: 'yellow-men' },
  { name: 'Owen Pritchard', hi: 15.6, gender: 'Men', defaultTee: 'yellow-men' },
];

const ROUNDS_2026 = [
  { playedOn: '2026-01-18', name: 'January medal', courseId: 'secret-valley', teeId: 'yellow-men', formatText: 'Singles Stableford, 95% handicap', sitOut: ['Liam O\'Connor'] },
  { playedOn: '2026-03-08', name: 'March shambles', courseId: 'elea-estate', teeId: 'yellow-men', formatText: '4-ball shambles, 85% handicap, 3 drives each, best 2 stableford count', sitOut: ['Dylan Moss', 'Liam O\'Connor', 'Owen Pritchard', 'Hannah Brooks'] },
  { playedOn: '2026-04-19', name: 'April Vegas', courseId: 'aphrodite-hills', teeId: 'yellow-men', formatText: 'Vegas pairs, A&B vs C&D, birdie flip, lowest total wins', sitOut: ['Owen Pritchard', 'Callum Reid', 'George Patel', 'Kieran Walsh'] },
  { playedOn: '2026-05-17', name: 'May scramble', courseId: 'minthis', teeId: 'yellow-men', formatText: 'Texas scramble 4-ball, 25/20/15/10 team handicap, 3 drives each', sitOut: ['Callum Reid', 'Dylan Moss', 'Liam O\'Connor', 'Hannah Brooks'] },
  { playedOn: '2026-06-21', name: 'June Stableford', courseId: 'secret-valley', teeId: 'yellow-men', formatText: 'Singles Stableford, 95% handicap', sitOut: ['Hannah Brooks'] },
  { playedOn: '2026-08-09', name: 'August shambles', courseId: 'elea-estate', teeId: 'yellow-men', formatText: '4-ball shambles, 85% handicap, 3 drives each, best 2 stableford count, all 4 on par 3s', sitOut: ['George Patel', 'Ben Hargreaves', 'Finlay Grant', 'Niall Byrne'] },
  { playedOn: '2026-09-13', name: 'September waltz', courseId: 'aphrodite-hills', teeId: 'yellow-men', formatText: 'Waltz cha-cha-cha 1-2-3, 4-ball Stableford, 85% handicap', sitOut: ['Kieran Walsh', 'James Whitaker', 'Iain McLeod', 'Morgan Ellis'] },
  { playedOn: '2026-10-18', name: 'October Stableford', courseId: 'minthis', teeId: 'yellow-men', formatText: 'Singles Stableford, 95% handicap', sitOut: ['Ben Hargreaves'] },
];

const ROUND_2025 = {
  playedOn: '2025-11-16',
  name: 'November Stableford',
  courseId: 'secret-valley',
  teeId: 'yellow-men',
  formatText: 'Singles Stableford, 95% handicap',
  sitOut: [],
};

function mulberry32(seed) {
  let t = seed;
  return () => {
    t += 0x6D2B79F5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function plausibleGross(par, hi, rand, bias = 0) {
  const noise = rand();
  let gross = par + Math.round((hi - 10) / 8) + bias;
  if (noise < 0.12) gross -= 1;
  else if (noise > 0.82) gross += 1;
  if (noise > 0.95) gross += 1;
  return Math.max(2, Math.min(9, gross));
}

function wipeSociety(db, societyId) {
  const events = db.prepare('SELECT id FROM events WHERE society_id = ?').all(societyId);
  for (const event of events) {
    db.prepare('DELETE FROM scores WHERE round_id IN (SELECT id FROM rounds WHERE event_id = ?)').run(event.id);
    db.prepare('DELETE FROM team_holes WHERE round_id IN (SELECT id FROM rounds WHERE event_id = ?)').run(event.id);
    db.prepare('DELETE FROM round_handicap_overrides WHERE round_id IN (SELECT id FROM rounds WHERE event_id = ?)').run(event.id);
    db.prepare('DELETE FROM groups WHERE round_id IN (SELECT id FROM rounds WHERE event_id = ?)').run(event.id);
    db.prepare('DELETE FROM rounds WHERE event_id = ?').run(event.id);
    db.prepare('DELETE FROM players WHERE event_id = ?').run(event.id);
    db.prepare('DELETE FROM presets WHERE event_id = ?').run(event.id);
    db.prepare('DELETE FROM events WHERE id = ?').run(event.id);
  }
  db.prepare('DELETE FROM society_members WHERE society_id = ?').run(societyId);
  db.prepare('DELETE FROM societies WHERE id = ?').run(societyId);
}

function fillRoundScores(db, event, { seed, priyaBoost = false }) {
  const round = db.prepare('SELECT * FROM rounds WHERE event_id = ?').get(event.id);
  const format = JSON.parse(round.format_json);
  const players = db.prepare('SELECT * FROM players WHERE event_id = ?').all(event.id);
  const groups = db.prepare('SELECT * FROM groups WHERE round_id = ? ORDER BY sort_order').all(round.id);
  const course = db.prepare('SELECT * FROM courses WHERE id = ?').get(round.course_id);
  const tees = JSON.parse(course.tees_json);
  const tee = tees.find((t) => t.id === round.tee_id) || tees[0];
  const holes = tee.holes || [];
  const rand = mulberry32(seed);
  const now = `${round.played_on}T16:00:00.000Z`;

  const insertScore = db.prepare(`
    INSERT INTO scores (round_id, group_id, player_id, hole, gross, drive_used, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const insertTeam = db.prepare(`
    INSERT INTO team_holes (round_id, group_id, hole, gross, drive_player_id, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  for (const group of groups) {
    const playerIds = JSON.parse(group.player_ids_json);
    const driveTally = Object.fromEntries(playerIds.map((pid) => [pid, 0]));
    for (const hole of holes) {
      const par = hole.par;
      if (format.family === 'scramble') {
        const driver = playerIds[(hole.number - 1) % playerIds.length];
        const teamGross = plausibleGross(par, 10, rand, -1);
        insertTeam.run(round.id, group.id, hole.number, teamGross, driver, now);
        for (const pid of playerIds) {
          insertScore.run(round.id, group.id, pid, hole.number, teamGross, pid === driver ? 1 : 0, now);
        }
        continue;
      }

      const driver = playerIds[(hole.number - 1) % playerIds.length];
      for (const pid of playerIds) {
        const player = players.find((p) => p.id === pid);
        const bias = priyaBoost && player?.name === 'Priya Shah' ? -1 : 0;
        const gross = plausibleGross(par, player?.handicap_index ?? 18, rand, bias);
        const driveUsed = format.family === 'shambles' && pid === driver ? 1 : 0;
        if (driveUsed) driveTally[pid] += 1;
        insertScore.run(round.id, group.id, pid, hole.number, gross, driveUsed, now);
      }
    }
  }

  db.prepare('UPDATE events SET revealed = 1, blackout_after_hole = NULL WHERE id = ?').run(event.id);
}

function playingIds(members, sitOut) {
  const skip = new Set(sitOut || []);
  return members.filter((m) => !skip.has(m.name)).map((m) => m.id);
}

export function ensureDemoSociety(db) {
  const existing = db.prepare('SELECT * FROM societies WHERE code = ?').get(DEMO_SOCIETY_CODE);
  if (existing) return existing;
  return createDemoSociety(db);
}

export function createDemoSociety(db) {
  const existing = db.prepare('SELECT * FROM societies WHERE code = ?').get(DEMO_SOCIETY_CODE);
  if (existing) wipeSociety(db, existing.id);

  const created = createSociety(db, {
    name: 'Paphos Golf Society',
    seasonYear: 2026,
    pin: DEMO_SOCIETY_PIN,
    code: DEMO_SOCIETY_CODE,
    scoringRule: 'best_n',
    bestN: 6,
  });
  const society = created.society;
  db.prepare('UPDATE societies SET admin_token = ? WHERE id = ?').run(token(), society.id);

  const members = MEMBERS.map((member) => addSocietyMember(db, society, {
    name: member.name,
    handicapIndex: member.hi,
    gender: member.gender,
    defaultTee: member.defaultTee,
  }));

  const allRounds = [ROUND_2025, ...ROUNDS_2026];
  allRounds.forEach((spec, index) => {
    const round = createSocietyRound(db, society, {
      name: spec.name,
      courseId: spec.courseId,
      teeId: spec.teeId,
      formatText: spec.formatText,
      playedOn: spec.playedOn,
      memberIds: playingIds(members, spec.sitOut),
      blackoutAfterHole: null,
    });
    fillRoundScores(db, round.event, { seed: 20260 + index, priyaBoost: spec.playedOn.startsWith('2026') });
    db.prepare(`UPDATE rounds SET status = 'live' WHERE event_id = ?`).run(round.event.id);
  });

  return db.prepare('SELECT * FROM societies WHERE id = ?').get(society.id);
}
