import {
  courseMatchesQuery,
  defaultTeeId,
  findTee,
  formatCourseTeeBanner,
  formatTeeSummary,
  isSelectableCourse,
  normalizeTee,
  teeShortName,
} from './data/courses.js';
import { parseJson } from './db.js';
import {
  computePlayerHandicaps,
  recommendedAllowance,
  shotMap,
} from './scoring/handicap.js';
import { attachTeamHandicaps, publicLeaderboard, scoreInFourballPairs, scoreRound, scoreSideCompetition } from './scoring/engine.js';
import { applyFormatOverrides, defaultFormat, formatFromRequest } from './scoring/parser.js';
import { groupScoreMap, hydrateGroupPairs, isPairFormat, resolveRoundStatus, rosterForEvent } from './groupService.js';
import { clearInvalidRoundPlayerTees, loadRoundPlayerTees, loadRoundPlayingOverrides } from './handicapService.js';
import { canSelectPairs } from './pairs.js';
import { isSideCompOn, sideCompFromLegacy, sideCompLabel } from './sideComp.js';

function courseFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    location: row.location,
    custom: Boolean(row.custom),
    aliases: parseJson(row.aliases_json, []),
    par: row.par ?? null,
    distanceUnit: row.distance_unit || null,
    country: String(row.location || '').toLowerCase().includes('cyprus') ? 'Cyprus' : null,
    tees: parseJson(row.tees_json, []).map((tee) => normalizeTee(tee)),
  };
}

export function listCourses(db, query = '', { selectable = false } = {}) {
  return db.prepare('SELECT * FROM courses ORDER BY custom ASC, name ASC').all()
    .map(courseFromRow)
    .filter((course) => !selectable || isSelectableCourse(course))
    .filter((course) => courseMatchesQuery(course, query));
}

const SELECTABLE_COURSE_ORDER = ['secret-valley', 'elea-estate', 'aphrodite-hills', 'minthis'];

export function listSelectableCourses(db, query = '') {
  return listCourses(db, query, { selectable: true }).sort((a, b) => (
    SELECTABLE_COURSE_ORDER.indexOf(a.id) - SELECTABLE_COURSE_ORDER.indexOf(b.id)
  ));
}

export function getCourse(db, courseId) {
  const row = db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId);
  return courseFromRow(row);
}

export function getEventByCode(db, code) {
  return db.prepare('SELECT * FROM events WHERE upper(code) = upper(?)').get(String(code || '').trim());
}

export function getRound(db, roundId) {
  return db.prepare('SELECT * FROM rounds WHERE id = ?').get(roundId);
}

function loadPlayers(db, eventId) {
  return db.prepare('SELECT * FROM players WHERE event_id = ? ORDER BY name ASC').all(eventId).map((p) => ({
    id: p.id,
    eventId: p.event_id,
    name: p.name,
    handicapIndex: p.handicap_index,
    isGhost: Boolean(p.is_ghost),
    ghostRule: p.ghost_rule,
    ghostSourcePlayerId: p.ghost_source_player_id,
    societyMemberId: p.society_member_id || null,
  }));
}

function parsePairIds(value) {
  const parsed = parseJson(value, null);
  return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
}

function loadGroups(db, roundId) {
  return db.prepare('SELECT * FROM groups WHERE round_id = ? ORDER BY sort_order ASC').all(roundId).map((g) => ({
    id: g.id,
    roundId: g.round_id,
    name: g.name,
    sortOrder: g.sort_order,
    playerIds: parseJson(g.player_ids_json, []),
    pair1Ids: parsePairIds(g.pair1_ids_json),
    pair2Ids: parsePairIds(g.pair2_ids_json),
    inFourballPairs: Boolean(g.in_fourball_pairs),
    sideCompFormat: sideCompFromLegacy({
      sideCompFormat: g.side_comp_format,
      inFourballPairs: Boolean(g.in_fourball_pairs),
    }),
  }));
}

function loadScores(db, roundId) {
  return db.prepare('SELECT * FROM scores WHERE round_id = ?').all(roundId).map((s) => ({
    roundId: s.round_id,
    groupId: s.group_id,
    playerId: s.player_id,
    hole: s.hole,
    gross: s.gross,
    driveUsed: Boolean(s.drive_used),
  }));
}

function loadTeamHoles(db, roundId) {
  return db.prepare('SELECT * FROM team_holes WHERE round_id = ?').all(roundId).map((s) => ({
    roundId: s.round_id,
    groupId: s.group_id,
    hole: s.hole,
    gross: s.gross,
    drivePlayerId: s.drive_player_id,
  }));
}

export function resolveRoundFormat(round) {
  const stored = parseJson(round?.format_json, defaultFormat());
  const overrides = {};
  const allowance = round?.handicap_allowance ?? stored.handicapAllowance ?? stored.allowancePercent;
  const minDrives = round?.min_drives_per_player ?? stored.minDrivesPerPlayer ?? stored.minDrives;
  if (minDrives != null) overrides.minDrivesPerPlayer = minDrives;

  if (stored.family === 'scramble') {
    const useTeamSplit = stored.scrambleUseTeamSplit ?? !stored.allowanceLocked;
    if (useTeamSplit) {
      overrides.scrambleUseTeamSplit = true;
    } else {
      overrides.scrambleUseTeamSplit = false;
      if (allowance != null) overrides.handicapAllowance = allowance;
    }
  } else if (allowance != null) {
    overrides.handicapAllowance = allowance;
  }

  return applyFormatOverrides(stored, overrides);
}

export function persistRoundFormat(db, roundId, eventId, format) {
  db.prepare(`
    UPDATE rounds
    SET format_json = ?, format_text = ?, handicap_allowance = ?, min_drives_per_player = ?
    WHERE id = ? AND event_id = ?
  `).run(
    JSON.stringify(format),
    format.sourceText || '',
    format.handicapAllowance ?? format.allowancePercent ?? null,
    format.minDrivesPerPlayer ?? format.minDrives ?? 0,
    roundId,
    eventId,
  );
}

function setupHasFormat(body = {}) {
  return Boolean(
    body.formatText
    || body.text
    || body.format
    || body.handicapAllowance != null
    || body.allowancePercent != null
    || body.minDrivesPerPlayer != null
    || body.minDrives != null
    || body.scrambleUseTeamSplit != null,
  );
}

export function applyRoundSetup(db, event, body = {}) {
  const roundId = body.roundId || event.current_round_id;

  if (body.blackoutAfterHole !== undefined) {
    const value = body.blackoutAfterHole === null || body.blackoutAfterHole === 'off'
      ? null
      : Number(body.blackoutAfterHole);
    db.prepare('UPDATE events SET blackout_after_hole = ?, revealed = 0 WHERE id = ?').run(value, event.id);
  }
  if (body.currentRoundId) {
    db.prepare('UPDATE events SET current_round_id = ? WHERE id = ?').run(body.currentRoundId, event.id);
  }
  if (body.courseId || body.teeId) {
    const round = getRound(db, roundId);
    const courseId = body.courseId || round.course_id;
    const course = getCourse(db, courseId);
    const requestedTeeId = body.teeId || (body.courseId ? defaultTeeId(course) : round.tee_id);
    const teeId = findTee(course, requestedTeeId)?.id || defaultTeeId(course);
    db.prepare('UPDATE rounds SET course_id = ?, tee_id = ? WHERE id = ?')
      .run(courseId, teeId, roundId);
    if (body.courseId) clearInvalidRoundPlayerTees(db, roundId, course);
  }
  if (body.name) {
    db.prepare('UPDATE events SET name = ? WHERE id = ?').run(String(body.name), event.id);
  }
  if (setupHasFormat(body)) {
    persistRoundFormat(db, roundId, event.id, formatFromRequest(body));
  }

  return roundId;
}

function publicTee(tee) {
  if (!tee) return null;
  return {
    id: tee.id,
    name: tee.name,
    shortName: teeShortName(tee),
    colour: tee.colour || null,
    gender: tee.gender || null,
    slopeRating: tee.slopeRating,
    courseRating: tee.courseRating,
    par: tee.par,
    summary: formatTeeSummary(tee),
    holes: tee.holes || [],
  };
}

export function hydrateRound(db, event, round) {
  const format = resolveRoundFormat(round);
  const course = getCourse(db, round.course_id);
  const tee = findTee(course, round.tee_id || defaultTeeId(course));
  const allowance = format.allowancePercent ?? recommendedAllowance(format);
  const overrides = loadRoundPlayingOverrides(db, round.id);
  const playerTees = loadRoundPlayerTees(db, round.id);
  const players = loadPlayers(db, event.id).map((player) => {
    const overrideTeeId = playerTees.get(player.id) || null;
    const playerTee = findTee(course, overrideTeeId || round.tee_id || defaultTeeId(course)) || tee;
    const teeOverride = Boolean(overrideTeeId && playerTee?.id && tee?.id && playerTee.id !== tee.id);
    const hcps = playerTee
      ? computePlayerHandicaps({
          handicapIndex: player.handicapIndex,
          slopeRating: playerTee.slopeRating,
          courseRating: playerTee.courseRating,
          par: playerTee.par,
          allowancePercent: allowance,
        })
      : { courseHandicap: 0, playingHandicap: 0, allowancePercent: allowance };
    const calculatedPlayingHandicap = hcps.playingHandicap;
    const manualPlayingHandicap = overrides.has(player.id) ? overrides.get(player.id) : null;
    const playingHandicap = manualPlayingHandicap != null ? manualPlayingHandicap : calculatedPlayingHandicap;
    const holes = playerTee?.holes || [];
    return {
      ...player,
      ...hcps,
      calculatedPlayingHandicap,
      manualPlayingHandicap,
      playingHandicap,
      playingHandicapManual: manualPlayingHandicap != null,
      teeId: playerTee?.id || tee?.id || null,
      teeName: playerTee ? teeShortName(playerTee) : null,
      teeSummary: playerTee ? formatTeeSummary(playerTee) : null,
      teeOverride,
      slopeRating: playerTee?.slopeRating ?? null,
      courseRating: playerTee?.courseRating ?? null,
      teePar: playerTee?.par ?? null,
      holes,
      shots: playerTee ? shotMap(playingHandicap, holes) : [],
    };
  });
  let groups = loadGroups(db, round.id).map((group) => hydrateGroupPairs(group, format));
  groups = attachTeamHandicaps(groups, players, format);
  const scores = loadScores(db, round.id);
  const teamHoles = loadTeamHoles(db, round.id);
  return {
    format,
    course,
    tee: publicTee(tee),
    courseTeeBanner: formatCourseTeeBanner(course, tee),
    players,
    groups,
    scores,
    teamHoles,
    allowance,
  };
}

export function scoreEventRound(db, event, round, { revealOverride } = {}) {
  const hydrated = hydrateRound(db, event, round);
  const revealed = revealOverride ?? Boolean(event.revealed);
  const scored = scoreRound({
    format: hydrated.format,
    holes: hydrated.tee?.holes || [],
    players: hydrated.players,
    groups: hydrated.groups,
    scores: hydrated.scores,
    teamHoles: hydrated.teamHoles,
    maxHole: 18,
    blackoutAfterHole: event.blackout_after_hole,
    revealed,
  });
  return { ...hydrated, scored };
}

function stripLockedScores(scores, teamHoles, { viewerGroupId, organiser, revealed, blackoutAfterHole }) {
  if (revealed || !blackoutAfterHole || organiser) {
    return { scores, teamHoles };
  }
  return {
    scores: scores.filter((s) => s.hole <= blackoutAfterHole || s.groupId === viewerGroupId),
    teamHoles: teamHoles.filter((s) => s.hole <= blackoutAfterHole || s.groupId === viewerGroupId),
  };
}

function scorecardHolesForGroup(group, scored, format) {
  if (!group || !scored) return [];
  if (format?.competition === 'singles') {
    const byHole = new Map();
    for (const playerId of group.playerIds || []) {
      const playerGroup = (scored.groups || []).find((row) => row.groupId === `${group.id}:${playerId}`);
      for (const row of playerGroup?.holes || []) {
        const holeNo = row.hole || row.number;
        if (!byHole.has(holeNo)) {
          byHole.set(holeNo, {
            hole: holeNo,
            par: row.par,
            players: [],
            countingPlayerIds: [],
            complete: false,
          });
        }
        byHole.get(holeNo).players.push(row);
      }
    }
    return [...byHole.values()]
      .map((row) => ({
        ...row,
        complete: (group.playerIds || []).every((playerId) => row.players.find((item) => item.playerId === playerId)?.gross != null),
      }))
      .sort((a, b) => a.hole - b.hole);
  }
  return (scored.groups || []).find((row) => row.groupId === group.id)?.holes || [];
}

function mergeGhostScores(visibleScores, resolvedScores, { viewerGroupId, organiser, revealed, blackoutAfterHole }) {
  const keys = new Set((visibleScores || []).map((row) => `${row.playerId}:${row.hole}`));
  const extras = (resolvedScores || []).filter((row) => {
    if (!row?.ghostGenerated) return false;
    if (keys.has(`${row.playerId}:${row.hole}`)) return false;
    if (revealed || !blackoutAfterHole || organiser) return true;
    return row.hole <= blackoutAfterHole || row.groupId === viewerGroupId;
  });
  return [...(visibleScores || []), ...extras];
}

export function buildEventPayload(db, event, options = {}) {
  const {
    roundId,
    viewerGroupId = null,
    organiser = false,
  } = options;

  const rounds = db.prepare('SELECT * FROM rounds WHERE event_id = ? ORDER BY round_number ASC').all(event.id);
  const currentRound = rounds.find((r) => r.id === (roundId || event.current_round_id)) || rounds[0];
  if (!currentRound) {
    const error = new Error('This event has no round yet.');
    error.status = 404;
    throw error;
  }
  const { format, course, tee, courseTeeBanner, players, groups, scores, teamHoles, scored } = scoreEventRound(db, event, currentRound);
  const fullScored = (viewerGroupId || organiser)
    ? scoreEventRound(db, event, currentRound, { revealOverride: true }).scored
    : scored;
  const allocation = rosterForEvent(db, event, players, groups);
  const scoreCounts = groupScoreMap(db, currentRound.id);
  const pairFormat = isPairFormat(format);
  const slotLabels = ['A', 'B', 'C', 'D'];
  const visible = stripLockedScores(scores, teamHoles, {
    viewerGroupId,
    organiser,
    revealed: Boolean(event.revealed),
    blackoutAfterHole: event.blackout_after_hole,
  });
  const visibleScores = mergeGhostScores(visible.scores, fullScored.resolvedScores || scored.resolvedScores, {
    viewerGroupId,
    organiser,
    revealed: Boolean(event.revealed),
    blackoutAfterHole: event.blackout_after_hole,
  });

  const leaderboard = publicLeaderboard(scored);
  const tripStandings = event.kind === 'trip'
    ? buildTripStandings(db, event, rounds)
    : null;

  const presets = db.prepare('SELECT * FROM presets WHERE event_id = ? OR event_id IS NULL ORDER BY name ASC').all(event.id).map((p) => ({
    id: p.id,
    name: p.name,
    formatText: p.format_text,
    format: parseJson(p.format_json, {}),
  }));

  return {
    event: {
      id: event.id,
      code: event.code,
      name: event.name,
      kind: event.kind,
      blackoutAfterHole: event.blackout_after_hole,
      revealed: Boolean(event.revealed),
      currentRoundId: currentRound.id,
      societyId: event.society_id || null,
      societyCode: event.society_id
        ? db.prepare('SELECT code FROM societies WHERE id = ?').get(event.society_id)?.code || null
        : null,
      societyName: event.society_id
        ? db.prepare('SELECT name FROM societies WHERE id = ?').get(event.society_id)?.name || null
        : null,
    },
    rounds: rounds.map((r) => ({
      id: r.id,
      name: r.name,
      roundNumber: r.round_number,
      courseId: r.course_id,
      teeId: findTee(getCourse(db, r.course_id), r.tee_id || defaultTeeId(getCourse(db, r.course_id)))?.id || r.tee_id,
      playedOn: r.played_on || null,
      formatText: r.format_text,
      format: resolveRoundFormat(r),
      handicapAllowance: r.handicap_allowance ?? parseJson(r.format_json, {}).allowancePercent ?? null,
      minDrivesPerPlayer: r.min_drives_per_player ?? parseJson(r.format_json, {}).minDrives ?? 0,
      status: resolveRoundStatus(r),
    })),
    round: {
      id: currentRound.id,
      name: currentRound.name,
      roundNumber: currentRound.round_number,
      courseId: currentRound.course_id,
      teeId: tee?.id || currentRound.tee_id,
      playedOn: currentRound.played_on || null,
      formatText: currentRound.format_text,
      format,
      handicapAllowance: currentRound.handicap_allowance ?? format.allowancePercent,
      minDrivesPerPlayer: currentRound.min_drives_per_player ?? format.minDrives ?? 0,
      status: resolveRoundStatus(currentRound),
      pairFormat,
    },
    course,
    tee,
    courseTeeBanner,
    players: allocation.eventPlayers.map((player) => ({
      ...player,
      scoreCount: scoreCounts[player.id] || 0,
    })),
    roster: allocation.roster,
    unassignedPlayers: allocation.unassignedPlayers,
    unassignedMembers: allocation.unassignedMembers,
    groups: groups.map((g) => {
      const sideCompFormat = sideCompFromLegacy(g);
      const sideOn = isSideCompOn(sideCompFormat);
      const showPairs = pairFormat || sideOn;
      const pair1 = g.pair1Ids || [];
      const pair2 = g.pair2Ids || [];
      const slotPlayers = pairFormat ? g.playerIds : g.playerIds;
      const ownCard = Boolean(organiser || g.id === viewerGroupId);
      const blackoutOn = Boolean(!event.revealed && event.blackout_after_hole);
      const sideMaxHole = blackoutOn && !ownCard ? event.blackout_after_hole : 18;
      const sideScores = ownCard
        ? (fullScored.resolvedScores || scored.resolvedScores || scores)
        : (scored.resolvedScores || scores);
      let inFourball = scored.inFourballByGroup?.[g.id] || null;
      if (g.inFourballPairs || pairFormat) {
        inFourball = scoreInFourballPairs({
          group: { ...g, sideCompFormat: pairFormat && !sideOn ? 'off' : sideCompFormat },
          players,
          holes: tee?.holes || [],
          scores: sideScores,
          format,
          maxHole: pairFormat && !sideOn ? sideMaxHole : 18,
        });
      }
      const sideComp = sideOn
        ? scoreSideCompetition({
          group: { ...g, sideCompFormat },
          players,
          holes: tee?.holes || [],
          scores: sideScores,
          format,
          maxHole: sideMaxHole,
        })
        : null;
      if (sideOn) inFourball = sideComp;
      const mainPairLive = pairFormat ? (scored.groups.find((sg) => sg.groupId === g.id) || fullScored.groups.find((sg) => sg.groupId === g.id)) : null;
      return {
        ...g,
        thru: scored.groups.find((sg) => sg.groupId === g.id)?.thru
          ?? Math.max(0, ...g.playerIds.map((pid) => scored.entries.find((e) => e.id === pid)?.thru || 0)),
        locked: scored.groups.find((sg) => sg.groupId === g.id)?.locked
          || g.playerIds.some((pid) => scored.entries.find((entry) => entry.id === pid)?.locked)
          || false,
        statusLabel: scored.groups.find((sg) => sg.groupId === g.id)?.statusLabel
          || (g.playerIds.some((pid) => scored.entries.find((entry) => entry.id === pid)?.locked)
            ? 'Finished · 16–18 locked'
            : null),
        driveTracker: scored.groups.find((sg) => sg.groupId === g.id)?.driveTracker || [],
        canSelectPairs: canSelectPairs(g.playerIds),
        slots: [0, 1, 2, 3].map((slot) => {
          const playerId = slotPlayers[slot] || null;
          const player = playerId ? players.find((item) => item.id === playerId) : null;
          const pairNumber = pair1.includes(playerId) ? 1 : pair2.includes(playerId) ? 2 : null;
          return {
            slot,
            label: pairFormat ? slotLabels[slot] : `Player ${slot + 1}`,
            pair: showPairs ? pairNumber : (pairFormat ? (slot < 2 ? 1 : 2) : null),
            playerId,
            name: player?.name || null,
            isGhost: Boolean(player?.isGhost),
            playingHandicap: player?.playingHandicap ?? null,
            playingHandicapManual: Boolean(player?.playingHandicapManual),
            courseHandicap: player?.courseHandicap ?? null,
          };
        }),
        pair1: showPairs || canSelectPairs(g.playerIds) ? pair1 : null,
        pair2: showPairs || canSelectPairs(g.playerIds) ? pair2 : null,
        inFourballPairs: sideOn || Boolean(pairFormat),
        inFourball: (sideOn || pairFormat) ? inFourball : null,
        sideCompFormat,
        sideCompLabel: sideCompLabel(sideCompFormat),
        sideComp,
        mainPairLive: pairFormat && mainPairLive
          ? {
            scoring: format.family,
            pairs: mainPairLive.pairs || null,
            thru: mainPairLive.thru || 0,
          }
          : null,
        holes: ownCard
          ? scorecardHolesForGroup(g, fullScored, format)
          : scorecardHolesForGroup(g, scored, format),
      };
    }),
    scores: visibleScores,
    teamHoles: visible.teamHoles,
    leaderboard,
    tripStandings,
    presets,
    organiser: organiser
      ? {
          pinHint: 'Organiser PIN required to change setup or reveal the leaderboard.',
        }
      : undefined,
  };
}

function buildTripStandings(db, event, rounds) {
  return rounds.map((round) => {
    const { scored, format } = scoreEventRound(db, event, round);
    return {
      roundId: round.id,
      name: round.name,
      lowestWins: Boolean(format.lowestWins),
      entries: scored.entries.slice(0, 5).map((entry) => ({
        id: entry.id,
        name: entry.name,
        total: entry.total,
        thru: entry.thru,
        position: entry.position,
      })),
    };
  });
}

export function uniqueJoinCode(db) {
  for (let i = 0; i < 20; i += 1) {
    const n = 100 + Math.floor(Math.random() * 900);
    const code = `PAR-${n}`;
    const exists = db.prepare('SELECT 1 FROM events WHERE code = ?').get(code);
    const society = db.prepare('SELECT 1 FROM societies WHERE code = ?').get(code);
    if (!exists && !society) return code;
  }
  return `PAR-${Date.now().toString().slice(-3)}`;
}
