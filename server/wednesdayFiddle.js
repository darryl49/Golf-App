import { addSocietyMember, createSociety, getSocietyByCode } from './societyService.js';
import { token } from './ids.js';

export const WEDNESDAY_FIDDLE_CODE = 'TWF-2026';
export const WEDNESDAY_FIDDLE_PIN = '1357';
export const WEDNESDAY_FIDDLE_NAME = 'The Wednesday Fiddle';
export const WEDNESDAY_FIDDLE_SEASON = 2026;
export const WEDNESDAY_FIDDLE_BEST_N = 15;
export const WEDNESDAY_FIDDLE_AS_OF = '2026-12-19';
export const WEDNESDAY_FIDDLE_START = '2026-02-11';
export const WEDNESDAY_FIDDLE_END = '2027-03-31';

export const WEDNESDAY_FIDDLE_MEMBERS = [
  { name: 'John Collinson', qualifiers: 16, counted: 15, gross: 106, penalties: -2, total: 104 },
  { name: 'Andy Baillie', qualifiers: 19, counted: 15, gross: 105, penalties: -2, total: 103 },
  { name: 'Rob Humphreys', qualifiers: 22, counted: 15, gross: 109, penalties: -6, total: 103 },
  { name: 'Sandy McNicol', qualifiers: 18, counted: 15, gross: 109, penalties: -6, total: 103 },
  { name: 'Freddy H', qualifiers: 16, counted: 15, gross: 101, penalties: -4, total: 97 },
  { name: 'Jim Hinder', qualifiers: 15, counted: 15, gross: 91, penalties: -6, total: 85 },
  { name: 'Willie El-Fakir', qualifiers: 13, counted: 13, gross: 77, penalties: -6, total: 71 },
  { name: 'Paul Jones', qualifiers: 13, counted: 13, gross: 72, penalties: -6, total: 66 },
  { name: "Eddie O'Mahoney", qualifiers: 11, counted: 11, gross: 68, penalties: -4, total: 64 },
  { name: 'Steve Rayment', qualifiers: 5, counted: 5, gross: 56, penalties: 0, total: 56 },
  { name: 'Seb', qualifiers: 11, counted: 11, gross: 58, penalties: -6, total: 52 },
  { name: 'Matt Glassman', qualifiers: 7, counted: 7, gross: 54, penalties: -2, total: 52 },
  { name: 'John Coyle', qualifiers: 12, counted: 12, gross: 57, penalties: -6, total: 51 },
  { name: 'David Boog', qualifiers: 8, counted: 8, gross: 51, penalties: 0, total: 51 },
  { name: 'Felix Moakler', qualifiers: 14, counted: 14, gross: 58, penalties: -8, total: 50 },
  { name: 'Dave Hardy', qualifiers: 11, counted: 11, gross: 56, penalties: -8, total: 48 },
  { name: 'Andy Cave', qualifiers: 5, counted: 5, gross: 40, penalties: 0, total: 40 },
  { name: 'Sammo', qualifiers: 7, counted: 7, gross: 41, penalties: -2, total: 39 },
  { name: 'Jason Woods', qualifiers: 10, counted: 10, gross: 44, penalties: -6, total: 38 },
  { name: 'Toby Brooks', qualifiers: 4, counted: 4, gross: 33, penalties: 0, total: 33 },
  { name: 'Declan Bennett', qualifiers: 5, counted: 5, gross: 33, penalties: 0, total: 33 },
  { name: 'Gary Brand', qualifiers: 5, counted: 5, gross: 32, penalties: -2, total: 30 },
  { name: 'Iain Humphrey', qualifiers: 9, counted: 9, gross: 36, penalties: -6, total: 30 },
  { name: 'Sham', qualifiers: 8, counted: 8, gross: 37, penalties: -8, total: 29 },
  { name: 'Terry Gillam', qualifiers: 5, counted: 5, gross: 28, penalties: 0, total: 28 },
  { name: 'Uncle John', qualifiers: 8, counted: 8, gross: 34, penalties: -6, total: 28 },
  { name: 'Mick Tenant (Afghan)', qualifiers: 8, counted: 8, gross: 31, penalties: -6, total: 25 },
  { name: 'Rob Hemmings (Robbo)', qualifiers: 7, counted: 7, gross: 28, penalties: -4, total: 24 },
  { name: 'Barry (Bazza)', qualifiers: 4, counted: 4, gross: 19, penalties: -2, total: 17 },
  { name: 'Shaun Adams', qualifiers: 7, counted: 7, gross: 20, penalties: -4, total: 16 },
  { name: 'Jason Puncheon', qualifiers: 2, counted: 2, gross: 12, penalties: 0, total: 12 },
  { name: 'Brian Meldrum', qualifiers: 3, counted: 3, gross: 14, penalties: -2, total: 12 },
  { name: 'Mark Cole', qualifiers: 5, counted: 5, gross: 14, penalties: -4, total: 10 },
  { name: 'Ian MacLeod', qualifiers: 3, counted: 3, gross: 12, penalties: -2, total: 10 },
  { name: 'Phil Sliman', qualifiers: 2, counted: 2, gross: 10, penalties: -2, total: 8 },
  { name: 'Scott W', qualifiers: 4, counted: 4, gross: 12, penalties: -4, total: 8 },
  { name: 'Darryll', qualifiers: 1, counted: 1, gross: 7, penalties: 0, total: 7 },
  { name: 'Ron Hughes', qualifiers: 4, counted: 4, gross: 9, penalties: -4, total: 5 },
  { name: 'Nick', qualifiers: 2, counted: 2, gross: 7, penalties: -2, total: 5 },
  { name: 'Allesandro G', qualifiers: 1, counted: 1, gross: 5, penalties: 0, total: 5 },
  { name: 'Phil Ward', qualifiers: 2, counted: 2, gross: 5, penalties: -2, total: 3 },
  { name: 'Chris Hartwell', qualifiers: 2, counted: 2, gross: 5, penalties: -2, total: 3 },
  { name: 'Alex G', qualifiers: 3, counted: 3, gross: 6, penalties: -4, total: 2 },
  { name: 'Joe Lines', qualifiers: 4, counted: 4, gross: 5, penalties: -6, total: -1 },
  { name: 'Matt Storey', qualifiers: 1, counted: 1, gross: 0, penalties: -2, total: -2 },
  { name: 'Alfie', qualifiers: 1, counted: 1, gross: 0, penalties: -2, total: -2 },
];

function insertBaseline(db, societyId, memberId, row, sortOrder) {
  db.prepare(`
    INSERT INTO society_season_baselines (
      society_id, member_id, year, qualifiers_played, counted_rounds,
      gross_points, penalties, total_points, as_of, sort_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    societyId,
    memberId,
    WEDNESDAY_FIDDLE_SEASON,
    row.qualifiers,
    row.counted,
    row.gross,
    row.penalties,
    row.total,
    WEDNESDAY_FIDDLE_AS_OF,
    sortOrder,
  );
}

export function ensureWednesdayFiddle(db) {
  const existing = getSocietyByCode(db, WEDNESDAY_FIDDLE_CODE);
  if (existing) return existing;

  const seed = db.transaction(() => {
    const already = getSocietyByCode(db, WEDNESDAY_FIDDLE_CODE);
    if (already) return already;

    const created = createSociety(db, {
      name: WEDNESDAY_FIDDLE_NAME,
      seasonYear: WEDNESDAY_FIDDLE_SEASON,
      pin: WEDNESDAY_FIDDLE_PIN,
      code: WEDNESDAY_FIDDLE_CODE,
      scoringRule: 'best_n',
      bestN: WEDNESDAY_FIDDLE_BEST_N,
    });
    const society = created.society;
    db.prepare('UPDATE societies SET admin_token = ? WHERE id = ?').run(token(), society.id);

    WEDNESDAY_FIDDLE_MEMBERS.forEach((row, index) => {
      const member = addSocietyMember(db, society, {
        name: row.name,
        handicapIndex: 18.0,
      });
      insertBaseline(db, society.id, member.id, row, index + 1);
    });

    return db.prepare('SELECT * FROM societies WHERE id = ?').get(society.id);
  });

  return seed();
}
