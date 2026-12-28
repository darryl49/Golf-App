import { defaultTeeId, findTee } from './data/courses.js';
import { parseJson } from './db.js';
import { getCourse, getEventByCode, hydrateRound, scoreEventRound, uniqueJoinCode } from './eventService.js';
import { parseHandicapIndex, syncMemberHandicapToOpenRounds } from './handicapService.js';
import { id, organiserPin, token } from './ids.js';
import { shotsOnHole, stablefordPoints, netScore } from './scoring/handicap.js';
import { defaultFormat, formatFromRequest, roundOrganiserFields } from './scoring/parser.js';

export function currentSeasonYear() {
  return new Date().getFullYear();
}

export function getSocietyByCode(db, code) {
  return db.prepare('SELECT * FROM societies WHERE upper(code) = upper(?)').get(String(code || '').trim());
}

export function uniqueSocietyCode(db) {
  for (let i = 0; i < 30; i += 1) {
    const n = 100 + Math.floor(Math.random() * 900);
    const code = `SOC-${n}`;
    const society = db.prepare('SELECT 1 FROM societies WHERE code = ?').get(code);
    const event = db.prepare('SELECT 1 FROM events WHERE code = ?').get(code);
    if (!society && !event) return code;
  }
  return `SOC-${Date.now().toString().slice(-3)}`;
}

export function isSocietyAdmin(society, req) {
  const header = req.get('x-organiser-token') || req.body?.organiserToken || req.query?.organiserToken;
  const pin = req.get('x-organiser-pin') || req.body?.pin;
  return header === society.admin_token || (pin && String(pin) === String(society.admin_pin));
}

function memberFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    societyId: row.society_id,
    name: row.name,
    handicapIndex: row.handicap_index,
    gender: row.gender || null,
    defaultTee: row.default_tee || null,
    removed: Boolean(row.removed_at),
    removedAt: row.removed_at || null,
    createdAt: row.created_at,
  };
}

export function listSocietyMembers(db, societyId, { includeRemoved = false } = {}) {
  const rows = includeRemoved
    ? db.prepare('SELECT * FROM society_members WHERE society_id = ? ORDER BY name ASC').all(societyId)
    : db.prepare('SELECT * FROM society_members WHERE society_id = ? AND removed_at IS NULL ORDER BY name ASC').all(societyId);
  return rows.map(memberFromRow);
}

export function getSocietyMember(db, societyId, memberId) {
  return memberFromRow(
    db.prepare('SELECT * FROM society_members WHERE id = ? AND society_id = ?').get(memberId, societyId),
  );
}

function scoringRuleLabel(society) {
  if (society.scoring_rule === 'best_n' && society.best_n) {
    return `Best ${society.best_n} to count`;
  }
  return 'All rounds count';
}

function qualifiersLabel(played, counted) {
  if (played > counted) return `${played} (${counted})`;
  return String(played);
}

function splitSeasonPoints(points) {
  const value = Number(points) || 0;
  if (value < 0) return { gross: 0, penalties: value };
  return { gross: value, penalties: 0 };
}

function listSeasonBaselines(db, societyId, year) {
  try {
    return db.prepare(`
      SELECT * FROM society_season_baselines
      WHERE society_id = ? AND year = ?
    `).all(societyId, year);
  } catch {
    return [];
  }
}

function formatAsOfLabel(value) {
  if (!value) return null;
  return formatPlayedOn(value);
}

function roundYear(round, event) {
  const raw = round.played_on || event?.created_at || '';
  const year = Number(String(raw).slice(0, 4));
  return Number.isFinite(year) && year > 1900 ? year : currentSeasonYear();
}

function formatPlayedOn(value) {
  if (!value) return null;
  const date = new Date(`${String(value).slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 10);
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function assignTiedPositions(entries, key = 'seasonPoints') {
  entries.forEach((entry, index) => {
    if (index > 0 && entry[key] === entries[index - 1][key]) {
      entry.position = entries[index - 1].position;
    } else {
      entry.position = index + 1;
    }
  });
  return entries;
}

export const SEASON_POINTS_LEGEND = '1st +7 · 2nd +5 · 3rd +3 · Field +1 · Last −2';

export function seasonPointsForRank(position, fieldSize, lastPosition = fieldSize) {
  if (fieldSize <= 1) return 7;
  if (position === 1) return 7;
  if (position === lastPosition) return -2;
  if (position === 2) return 5;
  if (fieldSize >= 4 && position === 3) return 3;
  return 1;
}

export function formatSeasonPoints(points) {
  const value = Number(points) || 0;
  return value > 0 ? `+${value}` : `${value}`;
}

export function formatSeasonPointsWithUnit(points) {
  const value = Number(points) || 0;
  const unit = Math.abs(value) === 1 ? 'pt' : 'pts';
  return `${formatSeasonPoints(value)} ${unit}`;
}

export function placeLabel(position, lastPosition) {
  if (position === lastPosition && position !== 1) return 'Last';
  if (position === 1) return '1st';
  if (position === 2) return '2nd';
  if (position === 3) return '3rd';
  return `${position}th`;
}

function rankRoundEntries(entries, lowestWins) {
  const ranked = [...entries].sort((a, b) => {
    if ((a.thru || 0) === 0 && (b.thru || 0) !== 0) return 1;
    if ((b.thru || 0) === 0 && (a.thru || 0) !== 0) return -1;
    if (lowestWins) {
      if (a.total !== b.total) return a.total - b.total;
    } else if (a.total !== b.total) {
      return b.total - a.total;
    }
    return 0;
  });
  ranked.forEach((entry, index) => {
    if (index > 0 && entry.total === ranked[index - 1].total) {
      entry.seasonPosition = ranked[index - 1].seasonPosition;
    } else {
      entry.seasonPosition = index + 1;
    }
  });
  return ranked;
}

function isTeamOrPairsFormat(format) {
  if (!format) return false;
  if (format.competition === 'singles') return false;
  return true;
}

function individualStableford(player, holes, scores) {
  if (!player) return { total: 0, thru: 0 };
  let total = 0;
  let thru = 0;
  for (const hole of holes) {
    const row = scores.find((s) => s.playerId === player.id && s.hole === hole.number);
    if (row?.gross == null) break;
    const shots = shotsOnHole(player.playingHandicap, hole.strokeIndex);
    const net = netScore(row.gross, shots);
    total += stablefordPoints(net, hole.par);
    thru = hole.number;
  }
  return { total, thru };
}

function scrambleStableford(group, holes, teamHoles) {
  let total = 0;
  let thru = 0;
  const teamHcp = group.teamPlayingHandicap ?? 0;
  for (const hole of holes) {
    const row = teamHoles.find((t) => t.groupId === group.id && t.hole === hole.number);
    if (row?.gross == null) break;
    const shots = shotsOnHole(teamHcp, hole.strokeIndex);
    const net = netScore(row.gross, shots);
    total += stablefordPoints(net, hole.par);
    thru = hole.number;
  }
  return { total, thru };
}

function fieldSizeFor(entries) {
  return Math.max(entries.length, 1);
}

function teamEntryForPlayer(player, group, format, scored) {
  if (!group) return null;
  if (format.family === 'vegas') {
    const pair = (scored.groups.find((g) => g.groupId === group.id)?.pairs || [])
      .find((p) => p.playerIds.includes(player.id));
    return scored.entries.find((e) => e.id === pair?.id) || null;
  }
  return scored.entries.find((e) => e.groupId === group.id || e.id === group.id) || null;
}

export function playerResultsForRound(db, event, round) {
  const hydrated = hydrateRound(db, event, round);
  const { scored } = scoreEventRound(db, event, round, { revealOverride: true });
  const format = hydrated.format;
  const holes = hydrated.tee?.holes || [];
  const realPlayers = hydrated.players.filter((p) => !p.isGhost);
  const realIds = new Set(realPlayers.map((p) => p.id));
  const teamEvent = isTeamOrPairsFormat(format);

  let rankedField;
  if (teamEvent) {
    const completeEntries = scored.entries.filter((entry) => {
      if (format.family !== 'vegas') return (entry.thru || 0) > 0 || scored.entries.length === 1;
      const pair = scored.groups.flatMap((group) => group.pairs || []).find((item) => item.id === entry.id);
      return pair?.playerIds?.length === 2 && (entry.thru || 0) > 0;
    });
    rankedField = rankRoundEntries(completeEntries.length ? completeEntries : scored.entries, Boolean(format.lowestWins));
  } else {
    rankedField = rankRoundEntries(
      scored.entries.filter((entry) => realIds.has(entry.id)),
      Boolean(format.lowestWins),
    );
  }
  const fieldSize = fieldSizeFor(rankedField);
  const lastPosition = rankedField.reduce((max, entry) => Math.max(max, entry.seasonPosition || 0), 1);
  const results = [];

  for (const player of realPlayers) {
    const group = hydrated.groups.find((g) => g.playerIds.includes(player.id));
    if (!group && format.competition !== 'singles') continue;

    let fieldEntry;
    if (teamEvent) {
      fieldEntry = teamEntryForPlayer(player, group, format, scored);
      if (format.family === 'vegas') {
        const pair = (scored.groups.find((g) => g.groupId === group.id)?.pairs || [])
          .find((item) => item.playerIds.includes(player.id));
        if (!pair || pair.playerIds.length < 2) continue;
      }
      fieldEntry = rankedField.find((entry) => entry.id === fieldEntry?.id) || fieldEntry;
    } else {
      fieldEntry = rankedField.find((entry) => entry.id === player.id);
    }
    if (!fieldEntry) continue;

    let stableford;
    let thru = fieldEntry.thru || 0;
    if (format.family === 'scramble' && group) {
      const team = scrambleStableford(group, holes, hydrated.teamHoles);
      stableford = team.total;
      thru = team.thru || thru;
    } else {
      const own = individualStableford(player, player.holes?.length ? player.holes : holes, hydrated.scores);
      stableford = own.total;
      thru = own.thru || thru;
    }

    const position = fieldEntry.seasonPosition || fieldSize;
    const seasonPoints = seasonPointsForRank(position, fieldSize, lastPosition);
    const memberId = db.prepare('SELECT society_member_id FROM players WHERE id = ?').get(player.id)?.society_member_id || null;
    results.push({
      playerId: player.id,
      memberId,
      name: player.name,
      handicapIndex: player.handicapIndex,
      position,
      lastPosition,
      fieldSize,
      placeLabel: placeLabel(position, lastPosition),
      roundScore: fieldEntry.total ?? 0,
      stableford,
      thru,
      lowestWins: Boolean(format.lowestWins),
      seasonPoints,
      seasonPointsLabel: formatSeasonPoints(seasonPoints),
      seasonPointsText: formatSeasonPointsWithUnit(seasonPoints),
    });
  }

  return results;
}

function societyEvents(db, societyId) {
  return db.prepare('SELECT * FROM events WHERE society_id = ? ORDER BY created_at ASC').all(societyId);
}

export function listSocietyRounds(db, society, year = null) {
  const events = societyEvents(db, society.id);
  const rounds = [];
  for (const event of events) {
    const eventRounds = db.prepare('SELECT * FROM rounds WHERE event_id = ? ORDER BY round_number ASC').all(event.id);
    for (const round of eventRounds) {
      const playedYear = roundYear(round, event);
      if (year && playedYear !== Number(year)) continue;
      const course = getCourse(db, round.course_id);
      const format = parseJson(round.format_json, defaultFormat());
      const results = playerResultsForRound(db, event, round);
      const winner = [...results].sort((a, b) => a.position - b.position || b.seasonPoints - a.seasonPoints)[0];
      rounds.push({
        id: round.id,
        eventId: event.id,
        eventCode: event.code,
        name: round.name,
        roundNumber: round.round_number,
        playedOn: round.played_on || String(event.created_at).slice(0, 10),
        playedOnLabel: formatPlayedOn(round.played_on || event.created_at),
        year: playedYear,
        courseId: round.course_id,
        courseName: course?.name || 'Course',
        formatName: format.name || format.family || 'Round',
        formatFamily: format.family,
        winnerName: winner?.name || null,
        winnerScore: winner?.roundScore ?? null,
        results,
      });
    }
  }
  rounds.sort((a, b) => String(b.playedOn).localeCompare(String(a.playedOn)));
  return rounds;
}

function bestNSlice(rows, bestN, scoreKey) {
  if (!bestN || bestN <= 0 || rows.length <= bestN) return rows;
  return [...rows].sort((a, b) => b[scoreKey] - a[scoreKey]).slice(0, bestN);
}

export function buildSeasonLeaderboard(db, society, year) {
  const seasonYear = Number(year) || society.season_year || currentSeasonYear();
  const members = listSocietyMembers(db, society.id, { includeRemoved: true });
  const activeIds = new Set(members.filter((m) => !m.removed).map((m) => m.id));
  const rounds = listSocietyRounds(db, society, seasonYear);
  const baselines = listSeasonBaselines(db, society.id, seasonYear);
  const baselineByMember = new Map(baselines.map((row) => [row.member_id, row]));
  const byMember = new Map();

  for (const member of members) {
    if (!activeIds.has(member.id)) continue;
    byMember.set(member.id, {
      id: member.id,
      name: member.name,
      handicapIndex: member.handicapIndex,
      rounds: [],
    });
  }

  for (const round of rounds) {
    for (const result of round.results) {
      if (!result.memberId || !byMember.has(result.memberId)) continue;
      byMember.get(result.memberId).rounds.push({
        roundId: round.id,
        eventCode: round.eventCode,
        playedOn: round.playedOn,
        playedOnLabel: round.playedOnLabel,
        courseName: round.courseName,
        formatName: round.formatName,
        position: result.position,
        placeLabel: result.placeLabel,
        roundScore: result.roundScore,
        stableford: result.stableford,
        seasonPoints: result.seasonPoints,
        seasonPointsLabel: result.seasonPointsLabel,
        seasonPointsText: result.seasonPointsText,
        lowestWins: result.lowestWins,
      });
    }
  }

  const useBestN = society.scoring_rule === 'best_n' && society.best_n > 0;
  const bestN = useBestN ? society.best_n : null;
  const entries = [...byMember.values()].map((member) => {
    const played = member.rounds;
    const baseline = baselineByMember.get(member.id) || null;
    const countedPoints = useBestN ? bestNSlice(played, society.best_n, 'seasonPoints') : played;
    const countedStableford = useBestN ? bestNSlice(played, society.best_n, 'stableford') : played;
    const newPoints = countedPoints.reduce((sum, row) => sum + row.seasonPoints, 0);
    const newGross = countedPoints.reduce((sum, row) => sum + splitSeasonPoints(row.seasonPoints).gross, 0);
    const newPenalties = countedPoints.reduce((sum, row) => sum + splitSeasonPoints(row.seasonPoints).penalties, 0);
    const stablefordTotal = countedStableford.reduce((sum, row) => sum + row.stableford, 0);
    const baselinePlayed = baseline ? Number(baseline.qualifiers_played) || 0 : 0;
    const baselineCounted = baseline ? Number(baseline.counted_rounds) || 0 : 0;
    const roundsPlayed = baselinePlayed + played.length;
    let countedRounds = baselineCounted + countedPoints.length;
    if (bestN) countedRounds = Math.min(bestN, Math.max(countedRounds, Math.min(bestN, roundsPlayed)));
    const seasonPoints = (baseline ? Number(baseline.total_points) || 0 : 0) + newPoints;
    const grossPoints = (baseline ? Number(baseline.gross_points) || 0 : 0) + newGross;
    const penalties = (baseline ? Number(baseline.penalties) || 0 : 0) + newPenalties;
    return {
      id: member.id,
      name: member.name,
      handicapIndex: member.handicapIndex,
      roundsPlayed,
      countedRounds,
      qualifiersLabel: qualifiersLabel(roundsPlayed, countedRounds),
      seasonPoints,
      grossPoints,
      penalties,
      stablefordTotal,
      stablefordAverage: countedRounds ? Math.round((stablefordTotal / countedRounds) * 10) / 10 : 0,
      seedOrder: baseline?.sort_order ?? null,
      baseline: baseline
        ? {
          qualifiersPlayed: baselinePlayed,
          countedRounds: baselineCounted,
          grossPoints: Number(baseline.gross_points) || 0,
          penalties: Number(baseline.penalties) || 0,
          totalPoints: Number(baseline.total_points) || 0,
          asOf: baseline.as_of || null,
        }
        : null,
      history: [...played].sort((a, b) => String(b.playedOn).localeCompare(String(a.playedOn))),
    };
  });

  entries.sort((a, b) => {
    if (b.seasonPoints !== a.seasonPoints) return b.seasonPoints - a.seasonPoints;
    if (a.seedOrder != null && b.seedOrder != null && a.seedOrder !== b.seedOrder) {
      return a.seedOrder - b.seedOrder;
    }
    if (b.stablefordTotal !== a.stablefordTotal) return b.stablefordTotal - a.stablefordTotal;
    return a.name.localeCompare(b.name);
  });
  assignTiedPositions(entries, 'seasonPoints');

  const years = new Set([
    society.season_year,
    currentSeasonYear() - 1,
    currentSeasonYear(),
    currentSeasonYear() + 1,
  ]);
  for (const event of societyEvents(db, society.id)) {
    const eventRounds = db.prepare('SELECT * FROM rounds WHERE event_id = ?').all(event.id);
    for (const round of eventRounds) years.add(roundYear(round, event));
  }
  for (const row of baselines) years.add(row.year);

  const leader = entries.find((e) => e.roundsPlayed > 0) || entries[0] || null;
  const asOf = baselines.find((row) => row.as_of)?.as_of || null;
  const hasBaseline = baselines.length > 0;

  return {
    year: seasonYear,
    years: [...years].filter(Boolean).sort((a, b) => a - b),
    scoringRule: society.scoring_rule,
    bestN: society.best_n,
    scoringRuleLabel: scoringRuleLabel(society),
    pointsLegend: SEASON_POINTS_LEGEND,
    orderOfMerit: hasBaseline,
    orderOfMeritTitle: hasBaseline ? `${seasonYear} Order of Merit` : null,
    asOf,
    asOfLabel: formatAsOfLabel(asOf),
    leaderName: leader?.name || null,
    headline: leader?.roundsPlayed
      ? `${leader.name.split(' ')[0]} leads the ${seasonYear} standings`
      : `No ${seasonYear} rounds yet`,
    entries,
    rounds: rounds.map((round) => ({
      id: round.id,
      eventCode: round.eventCode,
      name: round.name,
      playedOn: round.playedOn,
      playedOnLabel: round.playedOnLabel,
      courseName: round.courseName,
      formatName: round.formatName,
      winnerName: round.winnerName,
      winnerScore: round.winnerScore,
    })),
  };
}

export function societyPayload(db, society, { admin = false, year } = {}) {
  const members = listSocietyMembers(db, society.id);
  const season = buildSeasonLeaderboard(db, society, year || society.season_year);
  const rounds = listSocietyRounds(db, society);
  const current = rounds[0] || null;
  return {
    society: {
      id: society.id,
      code: society.code,
      name: society.name,
      seasonYear: society.season_year,
      scoringRule: society.scoring_rule,
      bestN: society.best_n,
      scoringRuleLabel: scoringRuleLabel(society),
      createdAt: society.created_at,
    },
    members,
    season,
    rounds: rounds.map((round) => ({
      id: round.id,
      eventCode: round.eventCode,
      name: round.name,
      playedOn: round.playedOn,
      playedOnLabel: round.playedOnLabel,
      courseName: round.courseName,
      formatName: round.formatName,
      winnerName: round.winnerName,
      year: round.year,
    })),
    currentRound: current
      ? { id: current.id, eventCode: current.eventCode, name: current.name }
      : null,
    admin: admin
      ? { pinHint: 'Society Admin PIN required to change the roster or start a round.' }
      : undefined,
  };
}

export function createSociety(db, body = {}) {
  const name = String(body.name || 'Golf society').trim() || 'Golf society';
  const seasonYear = Number(body.seasonYear) || currentSeasonYear();
  const pin = String(body.pin || organiserPin());
  const scoringRule = body.scoringRule === 'best_n' ? 'best_n' : 'all';
  const bestN = scoringRule === 'best_n' ? Math.max(1, Number(body.bestN) || 6) : null;
  const societyId = id('soc_');
  const code = String(body.code || uniqueSocietyCode(db)).toUpperCase();
  const adminToken = token();
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO societies (id, code, name, season_year, admin_pin, admin_token, scoring_rule, best_n, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(societyId, code, name, seasonYear, pin, adminToken, scoringRule, bestN, now);

  return {
    society: db.prepare('SELECT * FROM societies WHERE id = ?').get(societyId),
    pin,
    adminToken,
  };
}

export function addSocietyMember(db, society, body = {}) {
  const memberId = id('mem_');
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO society_members (id, society_id, name, handicap_index, gender, default_tee, removed_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, NULL, ?)
  `).run(
    memberId,
    society.id,
    String(body.name || 'Player').trim() || 'Player',
    parseHandicapIndex(body.handicapIndex ?? 18),
    body.gender ? String(body.gender) : null,
    body.defaultTee ? String(body.defaultTee) : null,
    now,
  );
  return getSocietyMember(db, society.id, memberId);
}

export function updateSocietyMember(db, society, memberId, body = {}) {
  const current = db.prepare('SELECT * FROM society_members WHERE id = ? AND society_id = ?').get(memberId, society.id);
  if (!current || current.removed_at) return null;
  const handicapIndex = body.handicapIndex != null ? parseHandicapIndex(body.handicapIndex) : current.handicap_index;
  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE society_members
      SET name = ?, handicap_index = ?, gender = ?, default_tee = ?
      WHERE id = ?
    `).run(
      body.name != null ? String(body.name).trim() : current.name,
      handicapIndex,
      body.gender !== undefined ? (body.gender ? String(body.gender) : null) : current.gender,
      body.defaultTee !== undefined ? (body.defaultTee ? String(body.defaultTee) : null) : current.default_tee,
      current.id,
    );
    if (body.handicapIndex != null) {
      syncMemberHandicapToOpenRounds(db, society.id, current.id, handicapIndex);
    }
  });
  tx();
  return getSocietyMember(db, society.id, memberId);
}

export function removeSocietyMember(db, society, memberId) {
  const current = db.prepare('SELECT * FROM society_members WHERE id = ? AND society_id = ?').get(memberId, society.id);
  if (!current || current.removed_at) return null;
  db.prepare('UPDATE society_members SET removed_at = ? WHERE id = ?').run(new Date().toISOString(), current.id);
  return getSocietyMember(db, society.id, memberId);
}

function teeForMember(course, member, fallbackTeeId) {
  if (member?.defaultTee && findTee(course, member.defaultTee)) {
    return findTee(course, member.defaultTee).id;
  }
  if (member?.gender === 'Women' || member?.gender === 'Woman') {
    const ladies = (course?.tees || []).find((tee) => tee.gender === 'Women' && tee.colour === 'yellow')
      || (course?.tees || []).find((tee) => tee.gender === 'Women');
    if (ladies) return ladies.id;
  }
  return fallbackTeeId || defaultTeeId(course);
}

export function createSocietyRound(db, society, body = {}) {
  const members = listSocietyMembers(db, society.id);
  const requested = Array.isArray(body.memberIds) ? body.memberIds : members.map((m) => m.id);
  const playing = members.filter((m) => requested.includes(m.id));
  if (!playing.length) {
    const error = new Error('Pick at least one society member for this round.');
    error.status = 400;
    throw error;
  }

  const courseId = body.courseId || 'secret-valley';
  const course = getCourse(db, courseId);
  const teeId = findTee(course, body.teeId || defaultTeeId(course))?.id || defaultTeeId(course);
  const format = body.formatText || body.format || body.handicapAllowance != null || body.minDrivesPerPlayer != null
    ? formatFromRequest(body)
    : defaultFormat();
  const organiserFields = roundOrganiserFields(format);
  const eventId = id('evt_');
  const roundId = id('rnd_');
  const code = uniqueJoinCode(db);
  const organiserToken = token();
  const now = new Date().toISOString();
  const playedOn = String(body.playedOn || now.slice(0, 10)).slice(0, 10);
  const roundName = String(body.name || `${society.name} round`).trim();

  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO events (id, code, name, kind, organiser_pin, organiser_token, blackout_after_hole, revealed, current_round_id, created_at, society_id)
      VALUES (?, ?, ?, 'day', ?, ?, ?, 0, ?, ?, ?)
    `).run(
      eventId,
      code,
      roundName,
      society.admin_pin,
      organiserToken,
      body.blackoutAfterHole === undefined
        ? 15
        : (body.blackoutAfterHole === null || body.blackoutAfterHole === 'off' || body.blackoutAfterHole === ''
          ? null
          : Number(body.blackoutAfterHole)),
      roundId,
      `${playedOn}T08:00:00.000Z`,
      society.id,
    );

    db.prepare(`
      INSERT INTO rounds (id, event_id, name, round_number, course_id, tee_id, format_json, format_text, handicap_allowance, min_drives_per_player, played_on, status)
      VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, 'setup')
    `).run(
      roundId,
      eventId,
      roundName,
      courseId,
      teeId,
      JSON.stringify(format),
      format.sourceText,
      organiserFields.handicapAllowance,
      organiserFields.minDrivesPerPlayer,
      playedOn,
    );

    const playerIds = [];
    for (const member of playing) {
      const playerId = id('pl_');
      playerIds.push(playerId);
      db.prepare(`
        INSERT INTO players (id, event_id, name, handicap_index, is_ghost, ghost_rule, ghost_source_player_id, society_member_id)
        VALUES (?, ?, ?, ?, 0, NULL, NULL, ?)
      `).run(playerId, eventId, member.name, member.handicapIndex, member.id);
    }

    for (let i = 0; i < playerIds.length; i += 4) {
      const slice = playerIds.slice(i, i + 4);
      db.prepare('INSERT INTO groups (id, round_id, name, sort_order, player_ids_json) VALUES (?, ?, ?, ?, ?)')
        .run(id('grp_'), roundId, `Fourball ${Math.floor(i / 4) + 1}`, Math.floor(i / 4) + 1, JSON.stringify(slice));
    }
  });
  tx();

  return {
    event: getEventByCode(db, code),
    roundId,
    code,
    organiserToken,
    pin: society.admin_pin,
    playingCount: playing.length,
    teeHint: teeForMember(course, playing[0], teeId),
  };
}

export function lookupJoinCode(db, code) {
  const society = getSocietyByCode(db, code);
  if (society) return { type: 'society', code: society.code, name: society.name };
  const event = getEventByCode(db, code);
  if (event) {
    return {
      type: 'event',
      code: event.code,
      name: event.name,
      societyId: event.society_id || null,
    };
  }
  return null;
}
