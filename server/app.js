import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { COURSES, defaultTeeId, findTee } from './data/courses.js';
import { createDemoTrip, DEMO_CODE, DEMO_PIN, ensureDemoTrip } from './demo.js';
import { createDemoSociety, DEMO_SOCIETY_CODE, DEMO_SOCIETY_PIN, ensureDemoSociety } from './societyDemo.js';
import {
  ensureWednesdayFiddle,
  WEDNESDAY_FIDDLE_CODE,
  WEDNESDAY_FIDDLE_NAME,
  WEDNESDAY_FIDDLE_PIN,
} from './wednesdayFiddle.js';
import {
  addSocietyMember,
  buildSeasonLeaderboard,
  createSociety,
  createSocietyRound,
  getSocietyByCode,
  isSocietyAdmin,
  listSocietyMembers,
  lookupJoinCode,
  removeSocietyMember,
  societyPayload,
  updateSocietyMember,
} from './societyService.js';
import {
  buildEventPayload,
  getCourse,
  getEventByCode,
  getRound,
  listCourses,
  scoreEventRound,
  persistRoundFormat,
  uniqueJoinCode,
} from './eventService.js';
import { id, organiserPin, token } from './ids.js';
import { defaultFormat, formatFromRequest, QUICK_FORMATS, roundOrganiserFields } from './scoring/parser.js';
import { publicLeaderboard } from './scoring/engine.js';
import { applyFourballAction, applyPairAction, resolveRoundStatus } from './groupService.js';
import {
  clearInvalidRoundPlayerTees,
  parseHandicapIndex,
  setRoundPlayerTee,
  setRoundPlayingHandicapOverride,
  updatePlayerHandicapIndex,
} from './handicapService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function requireEvent(db, req, res) {
  const event = getEventByCode(db, req.params.code);
  if (!event) {
    res.status(404).json({ error: 'No society found for that code.' });
    return null;
  }
  return event;
}

function isOrganiser(event, req) {
  const header = req.get('x-organiser-token') || req.body?.organiserToken || req.query?.organiserToken;
  const pin = req.get('x-organiser-pin') || req.body?.pin;
  return header === event.organiser_token || (pin && String(pin) === String(event.organiser_pin));
}

function requireOrganiser(event, req, res) {
  if (!isOrganiser(event, req)) {
    res.status(403).json({ error: 'Organiser PIN required.' });
    return false;
  }
  return true;
}

function requireSociety(db, req, res) {
  const society = getSocietyByCode(db, req.params.code);
  if (!society) {
    res.status(404).json({ error: 'No society found for that code.' });
    return null;
  }
  return society;
}

function requireSocietyAdmin(society, req, res) {
  if (!isSocietyAdmin(society, req)) {
    res.status(403).json({ error: 'Society Admin PIN required.' });
    return false;
  }
  return true;
}

export function createApp(db) {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, app: 'FOREmat', time: new Date().toISOString() });
  });

  app.get('/api/courses', (req, res) => {
    res.json({ courses: listCourses(db, req.query?.q || '') });
  });

  app.get('/api/formats/quick', (_req, res) => {
    res.json({ formats: QUICK_FORMATS });
  });

  app.post('/api/formats/parse', (req, res) => {
    const format = formatFromRequest(req.body || {});
    res.json({ format });
  });

  app.post('/api/demo', (_req, res) => {
    const event = createDemoTrip(db);
    res.json({
      code: event.code,
      pin: DEMO_PIN,
      name: event.name,
    });
  });

  app.get('/api/demo', (_req, res) => {
    const event = ensureDemoTrip(db);
    res.json({ code: event.code, pin: DEMO_PIN, name: event.name });
  });

  app.post('/api/demo-society', (_req, res) => {
    const society = createDemoSociety(db);
    res.json({
      code: society.code,
      pin: DEMO_SOCIETY_PIN,
      name: society.name,
    });
  });

  app.get('/api/demo-society', (_req, res) => {
    const society = ensureDemoSociety(db);
    res.json({ code: society.code, pin: DEMO_SOCIETY_PIN, name: society.name });
  });

  app.get('/api/wednesday-fiddle', (_req, res) => {
    const society = ensureWednesdayFiddle(db);
    res.json({
      code: society.code,
      pin: WEDNESDAY_FIDDLE_PIN,
      name: society.name || WEDNESDAY_FIDDLE_NAME,
    });
  });

  app.get('/api/join/:code', (req, res) => {
    const found = lookupJoinCode(db, req.params.code);
    if (!found) {
      res.status(404).json({ error: 'No round or society found for that code.' });
      return;
    }
    res.json(found);
  });

  app.post('/api/societies', (req, res) => {
    const created = createSociety(db, req.body || {});
    res.json({
      code: created.society.code,
      pin: created.pin,
      organiserToken: created.adminToken,
      societyId: created.society.id,
      name: created.society.name,
      seasonYear: created.society.season_year,
    });
  });

  app.post('/api/societies/:code/admin', (req, res) => {
    const society = requireSociety(db, req, res);
    if (!society) return;
    if (String(req.body?.pin || '') !== String(society.admin_pin)) {
      res.status(403).json({ error: 'That Society Admin PIN is not correct.' });
      return;
    }
    res.json({ organiserToken: society.admin_token, code: society.code });
  });

  app.get('/api/societies/:code', (req, res) => {
    const society = requireSociety(db, req, res);
    if (!society) return;
    res.json(societyPayload(db, society, {
      admin: isSocietyAdmin(society, req),
      year: req.query.year,
    }));
  });

  app.get('/api/societies/:code/season', (req, res) => {
    const society = requireSociety(db, req, res);
    if (!society) return;
    res.json({
      society: {
        code: society.code,
        name: society.name,
        seasonYear: society.season_year,
        scoringRule: society.scoring_rule,
        bestN: society.best_n,
      },
      ...buildSeasonLeaderboard(db, society, req.query.year),
    });
  });

  app.get('/api/societies/:code/members', (req, res) => {
    const society = requireSociety(db, req, res);
    if (!society) return;
    res.json({ members: listSocietyMembers(db, society.id) });
  });

  app.post('/api/societies/:code/members', (req, res) => {
    const society = requireSociety(db, req, res);
    if (!society) return;
    if (!requireSocietyAdmin(society, req, res)) return;
    try {
      addSocietyMember(db, society, req.body || {});
      res.json(societyPayload(db, society, { admin: true, year: req.body?.year }));
    } catch (err) {
      res.status(err.status || 500).json({ error: err.message || 'Could not add that player.' });
    }
  });

  app.put('/api/societies/:code/members/:memberId', (req, res) => {
    const society = requireSociety(db, req, res);
    if (!society) return;
    if (!requireSocietyAdmin(society, req, res)) return;
    try {
      const updated = updateSocietyMember(db, society, req.params.memberId, req.body || {});
      if (!updated) {
        res.status(404).json({ error: 'Member not found.' });
        return;
      }
      res.json(societyPayload(db, society, { admin: true, year: req.body?.year }));
    } catch (err) {
      res.status(err.status || 500).json({ error: err.message || 'Could not update that player.' });
    }
  });

  app.delete('/api/societies/:code/members/:memberId', (req, res) => {
    const society = requireSociety(db, req, res);
    if (!society) return;
    if (!requireSocietyAdmin(society, req, res)) return;
    const removed = removeSocietyMember(db, society, req.params.memberId);
    if (!removed) {
      res.status(404).json({ error: 'Member not found.' });
      return;
    }
    res.json(societyPayload(db, society, { admin: true }));
  });

  app.post('/api/societies/:code/rounds', (req, res) => {
    const society = requireSociety(db, req, res);
    if (!society) return;
    if (!requireSocietyAdmin(society, req, res)) return;
    try {
      const created = createSocietyRound(db, society, req.body || {});
      res.json({
        ...societyPayload(db, society, { admin: true }),
        round: {
          code: created.code,
          roundId: created.roundId,
          organiserToken: created.organiserToken,
          pin: created.pin,
          playingCount: created.playingCount,
        },
      });
    } catch (err) {
      res.status(err.status || 500).json({ error: err.message || 'Could not start that round.' });
    }
  });

  app.post('/api/events', (req, res) => {
    const name = String(req.body?.name || 'Society Day').trim();
    const kind = req.body?.kind === 'trip' ? 'trip' : 'day';
    const pin = String(req.body?.pin || organiserPin());
    const courseId = req.body?.courseId || COURSES[0].id;
    const course = getCourse(db, courseId);
    const teeId = findTee(course, req.body?.teeId || defaultTeeId(course))?.id || defaultTeeId(course);
    const format = req.body?.formatText || req.body?.format || req.body?.handicapAllowance != null || req.body?.minDrivesPerPlayer != null
      ? formatFromRequest(req.body)
      : defaultFormat();
    const organiserFields = roundOrganiserFields(format);
    const eventId = id('evt_');
    const roundId = id('rnd_');
    const code = uniqueJoinCode(db);
    const organiserToken = token();
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO events (id, code, name, kind, organiser_pin, organiser_token, blackout_after_hole, revealed, current_round_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
    `).run(eventId, code, name, kind, pin, organiserToken, req.body?.blackoutAfterHole ?? 15, roundId, now);

    db.prepare(`
      INSERT INTO rounds (id, event_id, name, round_number, course_id, tee_id, format_json, format_text, handicap_allowance, min_drives_per_player, played_on, status)
      VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, 'setup')
    `).run(roundId, eventId, kind === 'trip' ? 'Round 1' : 'Society Round', courseId, teeId, JSON.stringify(format), format.sourceText, organiserFields.handicapAllowance, organiserFields.minDrivesPerPlayer, now.slice(0, 10));

    if (kind === 'trip' && Number(req.body?.rounds) > 1) {
      const total = Math.min(6, Number(req.body.rounds));
      for (let n = 2; n <= total; n += 1) {
        db.prepare(`
          INSERT INTO rounds (id, event_id, name, round_number, course_id, tee_id, format_json, format_text, handicap_allowance, min_drives_per_player, played_on, status)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'setup')
        `).run(id('rnd_'), eventId, `Round ${n}`, n, courseId, teeId, JSON.stringify(format), format.sourceText, organiserFields.handicapAllowance, organiserFields.minDrivesPerPlayer, now.slice(0, 10));
      }
    }

    res.json({ code, pin, organiserToken, eventId, roundId });
  });

  app.post('/api/events/:code/organiser', (req, res) => {
    const event = requireEvent(db, req, res);
    if (!event) return;
    if (String(req.body?.pin || '') !== String(event.organiser_pin)) {
      res.status(403).json({ error: 'That Organiser PIN is not correct.' });
      return;
    }
    res.json({ organiserToken: event.organiser_token, code: event.code });
  });

  app.get('/api/events/:code', (req, res) => {
    const event = requireEvent(db, req, res);
    if (!event) return;
    try {
      const payload = buildEventPayload(db, event, {
        roundId: req.query.roundId,
        viewerGroupId: req.query.groupId || null,
        organiser: isOrganiser(event, req),
      });
      res.json(payload);
    } catch (err) {
      res.status(err.status || 500).json({ error: err.message || 'The Scorecard could not be loaded.' });
    }
  });

  app.get('/api/events/:code/leaderboard', (req, res) => {
    const event = requireEvent(db, req, res);
    if (!event) return;
    const rounds = db.prepare('SELECT * FROM rounds WHERE event_id = ? ORDER BY round_number').all(event.id);
    const round = rounds.find((r) => r.id === (req.query.roundId || event.current_round_id)) || rounds[0];
    const { scored } = scoreEventRound(db, event, round);
    const board = publicLeaderboard(scored);

    const leaked = [];
    if (!event.revealed && event.blackout_after_hole) {
      for (const group of board.groups) {
        for (const hole of group.holes || []) {
          const holeNo = hole.hole || hole.number;
          if (holeNo > event.blackout_after_hole) leaked.push(holeNo);
        }
      }
    }

    res.json({
      ...board,
      code: event.code,
      roundId: round.id,
      leakGuard: leaked.length === 0,
    });
  });

  app.get('/api/events/:code/handicaps', (req, res) => {
    const event = requireEvent(db, req, res);
    if (!event) return;
    const payload = buildEventPayload(db, event, { roundId: req.query.roundId, organiser: isOrganiser(event, req) });
    res.json({
      course: payload.course,
      tee: payload.tee,
      format: payload.round.format,
      courseTeeBanner: payload.courseTeeBanner,
      players: payload.players.map((p) => ({
        id: p.id,
        name: p.name,
        handicapIndex: p.handicapIndex,
        courseHandicap: p.courseHandicap,
        playingHandicap: p.playingHandicap,
        calculatedPlayingHandicap: p.calculatedPlayingHandicap,
        manualPlayingHandicap: p.manualPlayingHandicap,
        playingHandicapManual: Boolean(p.playingHandicapManual),
        allowancePercent: p.allowancePercent,
        isGhost: p.isGhost,
        shots: p.shots,
        teeId: p.teeId,
        teeName: p.teeName,
        teeSummary: p.teeSummary,
        teeOverride: Boolean(p.teeOverride),
        slopeRating: p.slopeRating,
        courseRating: p.courseRating,
        teePar: p.teePar,
      })),
      groups: payload.groups,
    });
  });

  app.post('/api/events/:code/scores', (req, res) => {
    const event = requireEvent(db, req, res);
    if (!event) return;
    const roundId = req.body?.roundId || event.current_round_id;
    const round = getRound(db, roundId);
    if (!round || round.event_id !== event.id) {
      res.status(400).json({ error: 'Round not found.' });
      return;
    }
    if (resolveRoundStatus(round) === 'setup') {
      res.status(409).json({ error: 'The Organiser has not started this round yet.' });
      return;
    }
    const groupId = req.body?.groupId;
    const hole = Number(req.body?.hole);
    if (!groupId || !Number.isInteger(hole) || hole < 1 || hole > 18) {
      res.status(400).json({ error: 'Group and hole are required.' });
      return;
    }

    const now = new Date().toISOString();
    let format;
    try {
      format = JSON.parse(round.format_json);
    } catch {
      res.status(400).json({ error: 'This round format could not be read.' });
      return;
    }

    try {
      if (format.family === 'scramble') {
        db.prepare(`
          INSERT INTO team_holes (round_id, group_id, hole, gross, drive_player_id, updated_at)
          VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(round_id, group_id, hole) DO UPDATE SET
            gross = COALESCE(excluded.gross, team_holes.gross),
            drive_player_id = COALESCE(excluded.drive_player_id, team_holes.drive_player_id),
            updated_at = excluded.updated_at
        `).run(roundId, groupId, hole, req.body?.teamGross ?? null, req.body?.drivePlayerId || null, now);

        if (req.body?.drivePlayerId) {
          const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
          const playerIds = JSON.parse(group.player_ids_json);
          for (const pid of playerIds) {
            db.prepare(`
              INSERT INTO scores (round_id, group_id, player_id, hole, gross, drive_used, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(round_id, player_id, hole) DO UPDATE SET
                drive_used = excluded.drive_used,
                group_id = excluded.group_id,
                updated_at = excluded.updated_at
            `).run(roundId, groupId, pid, hole, req.body?.teamGross ?? null, pid === req.body.drivePlayerId ? 1 : 0, now);
          }
        }
      } else {
        const entries = Array.isArray(req.body?.scores) ? req.body.scores : [];
        const drivePlayerId = req.body?.drivePlayerId || null;
        const upsert = db.prepare(`
          INSERT INTO scores (round_id, group_id, player_id, hole, gross, drive_used, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(round_id, player_id, hole) DO UPDATE SET
            gross = COALESCE(excluded.gross, scores.gross),
            drive_used = excluded.drive_used,
            group_id = excluded.group_id,
            updated_at = excluded.updated_at
        `);
        const tx = db.transaction(() => {
          for (const entry of entries) {
            if (!entry?.playerId) continue;
            const gross = entry.gross == null || entry.gross === '' ? null : Number(entry.gross);
            upsert.run(
              roundId,
              groupId,
              entry.playerId,
              hole,
              Number.isFinite(gross) ? gross : null,
              drivePlayerId ? (entry.playerId === drivePlayerId ? 1 : 0) : (entry.driveUsed ? 1 : 0),
              now,
            );
          }
        });
        tx();
      }

      const payload = buildEventPayload(db, getEventByCode(db, event.code), {
        roundId,
        viewerGroupId: groupId,
        organiser: isOrganiser(event, req),
      });
      res.json(payload);
    } catch (err) {
      res.status(err.status || 500).json({ error: err.message || 'The score could not be saved.' });
    }
  });

  app.post('/api/events/:code/format/parse', (req, res) => {
    const event = requireEvent(db, req, res);
    if (!event) return;
    res.json({ format: formatFromRequest(req.body || {}) });
  });

  app.put('/api/events/:code/format', (req, res) => {
    const event = requireEvent(db, req, res);
    if (!event) return;
    if (!requireOrganiser(event, req, res)) return;
    const roundId = req.body?.roundId || event.current_round_id;
    const format = formatFromRequest(req.body || {});
    persistRoundFormat(db, roundId, event.id, format);
    res.json(buildEventPayload(db, event, { roundId, organiser: true }));
  });

  app.post('/api/events/:code/presets', (req, res) => {
    const event = requireEvent(db, req, res);
    if (!event) return;
    if (!requireOrganiser(event, req, res)) return;
    const format = formatFromRequest(req.body || {});
    const presetId = id('pre_');
    db.prepare('INSERT INTO presets (id, event_id, name, format_text, format_json) VALUES (?, ?, ?, ?, ?)')
      .run(presetId, event.id, req.body?.name || format.name, format.sourceText, JSON.stringify(format));
    res.json({ id: presetId, format });
  });

  app.put('/api/events/:code/setup', (req, res) => {
    const event = requireEvent(db, req, res);
    if (!event) return;
    if (!requireOrganiser(event, req, res)) return;
    const roundId = req.body?.roundId || event.current_round_id;

    if (req.body?.blackoutAfterHole !== undefined) {
      const value = req.body.blackoutAfterHole === null || req.body.blackoutAfterHole === 'off'
        ? null
        : Number(req.body.blackoutAfterHole);
      db.prepare('UPDATE events SET blackout_after_hole = ?, revealed = 0 WHERE id = ?').run(value, event.id);
    }
    if (req.body?.currentRoundId) {
      db.prepare('UPDATE events SET current_round_id = ? WHERE id = ?').run(req.body.currentRoundId, event.id);
    }
    if (req.body?.courseId || req.body?.teeId) {
      const round = getRound(db, roundId);
      const courseId = req.body.courseId || round.course_id;
      const course = getCourse(db, courseId);
      const requestedTeeId = req.body.teeId || (req.body.courseId ? defaultTeeId(course) : round.tee_id);
      const teeId = findTee(course, requestedTeeId)?.id || defaultTeeId(course);
      db.prepare('UPDATE rounds SET course_id = ?, tee_id = ? WHERE id = ?')
        .run(courseId, teeId, roundId);
      if (req.body.courseId) clearInvalidRoundPlayerTees(db, roundId, course);
    }
    if (req.body?.name) {
      db.prepare('UPDATE events SET name = ? WHERE id = ?').run(String(req.body.name), event.id);
    }

    const fresh = getEventByCode(db, event.code);
    res.json(buildEventPayload(db, fresh, { roundId, organiser: true }));
  });

  app.post('/api/events/:code/players', (req, res) => {
    const event = requireEvent(db, req, res);
    if (!event) return;
    if (!requireOrganiser(event, req, res)) return;
    try {
      const playerId = id('pl_');
      db.prepare(`
        INSERT INTO players (id, event_id, name, handicap_index, is_ghost, ghost_rule, ghost_source_player_id)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        playerId,
        event.id,
        String(req.body?.name || 'Player').trim(),
        parseHandicapIndex(req.body?.handicapIndex ?? 18),
        req.body?.isGhost ? 1 : 0,
        req.body?.ghostRule || null,
        req.body?.ghostSourcePlayerId || null,
      );
      res.json(buildEventPayload(db, event, { organiser: true }));
    } catch (err) {
      res.status(err.status || 500).json({ error: err.message || 'Could not add that player.' });
    }
  });

  app.put('/api/events/:code/players/:playerId', (req, res) => {
    const event = requireEvent(db, req, res);
    if (!event) return;
    if (!requireOrganiser(event, req, res)) return;
    const current = db.prepare('SELECT * FROM players WHERE id = ? AND event_id = ?').get(req.params.playerId, event.id);
    if (!current) {
      res.status(404).json({ error: 'Player not found.' });
      return;
    }
    try {
      db.prepare(`
        UPDATE players SET name = ?, handicap_index = ?, is_ghost = ?, ghost_rule = ?, ghost_source_player_id = ?
        WHERE id = ?
      `).run(
        req.body?.name ?? current.name,
        req.body?.handicapIndex != null ? parseHandicapIndex(req.body.handicapIndex) : current.handicap_index,
        req.body?.isGhost == null ? current.is_ghost : (req.body.isGhost ? 1 : 0),
        req.body?.ghostRule ?? current.ghost_rule,
        req.body?.ghostSourcePlayerId ?? current.ghost_source_player_id,
        current.id,
      );
      if (req.body?.handicapIndex != null) {
        updatePlayerHandicapIndex(db, event, current.id, req.body.handicapIndex);
      }
      res.json(buildEventPayload(db, event, { organiser: true }));
    } catch (err) {
      res.status(err.status || 500).json({ error: err.message || 'Could not update that player.' });
    }
  });

  app.put('/api/events/:code/players/:playerId/handicap', (req, res) => {
    const event = requireEvent(db, req, res);
    if (!event) return;
    try {
      updatePlayerHandicapIndex(db, event, req.params.playerId, req.body?.handicapIndex);
      const roundId = req.body?.roundId || event.current_round_id;
      res.json(buildEventPayload(db, getEventByCode(db, event.code), {
        roundId,
        viewerGroupId: req.body?.groupId || req.query?.groupId || null,
        organiser: isOrganiser(event, req),
      }));
    } catch (err) {
      res.status(err.status || 500).json({ error: err.message || 'Could not update that Handicap Index.' });
    }
  });

  app.put('/api/events/:code/rounds/:roundId/tee', (req, res) => {
    const event = requireEvent(db, req, res);
    if (!event) return;
    try {
      const round = getRound(db, req.params.roundId);
      if (!round || round.event_id !== event.id) {
        res.status(404).json({ error: 'Round not found.' });
        return;
      }
      const course = getCourse(db, req.body?.courseId || round.course_id);
      if (!course) {
        res.status(400).json({ error: 'Pick a course before choosing a tee.' });
        return;
      }
      const teeId = findTee(course, req.body?.teeId || defaultTeeId(course))?.id || defaultTeeId(course);
      db.prepare('UPDATE rounds SET course_id = ?, tee_id = ? WHERE id = ?')
        .run(course.id, teeId, round.id);
      if (req.body?.courseId) clearInvalidRoundPlayerTees(db, round.id, course);
      res.json(buildEventPayload(db, getEventByCode(db, event.code), {
        roundId: round.id,
        viewerGroupId: req.body?.groupId || req.query?.groupId || null,
        organiser: isOrganiser(event, req),
      }));
    } catch (err) {
      res.status(err.status || 500).json({ error: err.message || 'Could not change that tee.' });
    }
  });

  app.put('/api/events/:code/rounds/:roundId/players/:playerId/tee', (req, res) => {
    const event = requireEvent(db, req, res);
    if (!event) return;
    try {
      const round = getRound(db, req.params.roundId);
      if (!round || round.event_id !== event.id) {
        res.status(404).json({ error: 'Round not found.' });
        return;
      }
      const course = getCourse(db, round.course_id);
      const tee = findTee(course, round.tee_id || defaultTeeId(course));
      const clear = req.body?.useRoundTee === true || req.body?.teeId == null || req.body?.teeId === '' || req.body?.teeId === 'round';
      setRoundPlayerTee(
        db,
        event,
        round.id,
        req.params.playerId,
        clear ? null : req.body.teeId,
        { course, roundTeeId: tee?.id },
      );
      res.json(buildEventPayload(db, getEventByCode(db, event.code), {
        roundId: round.id,
        viewerGroupId: req.body?.groupId || req.query?.groupId || null,
        organiser: isOrganiser(event, req),
      }));
    } catch (err) {
      res.status(err.status || 500).json({ error: err.message || 'Could not change that player tee.' });
    }
  });

  app.put('/api/events/:code/rounds/:roundId/players/:playerId/playing-handicap', (req, res) => {
    const event = requireEvent(db, req, res);
    if (!event) return;
    try {
      const clear = req.body?.manualPlayingHandicap == null
        || req.body?.manualPlayingHandicap === ''
        || req.body?.reset === true
        || req.body?.useCalculated === true;
      setRoundPlayingHandicapOverride(
        db,
        event,
        req.params.roundId,
        req.params.playerId,
        clear ? null : req.body.manualPlayingHandicap,
      );
      res.json(buildEventPayload(db, getEventByCode(db, event.code), {
        roundId: req.params.roundId,
        viewerGroupId: req.body?.groupId || req.query?.groupId || null,
        organiser: isOrganiser(event, req),
      }));
    } catch (err) {
      res.status(err.status || 500).json({ error: err.message || 'Could not update that Playing Handicap.' });
    }
  });

  app.put('/api/events/:code/groups', (req, res) => {
    const event = requireEvent(db, req, res);
    if (!event) return;
    if (!requireOrganiser(event, req, res)) return;
    const roundId = req.body?.roundId || event.current_round_id;
    const groups = Array.isArray(req.body?.groups) ? req.body.groups : [];
    const tx = db.transaction(() => {
      db.prepare('DELETE FROM groups WHERE round_id = ?').run(roundId);
      groups.forEach((g, index) => {
        db.prepare('INSERT INTO groups (id, round_id, name, sort_order, player_ids_json) VALUES (?, ?, ?, ?, ?)')
          .run(g.id || id('grp_'), roundId, g.name || `Fourball ${index + 1}`, index + 1, JSON.stringify(g.playerIds || []));
      });
    });
    tx();
    res.json(buildEventPayload(db, event, { roundId, organiser: true }));
  });

  app.post('/api/events/:code/groups/auto', (req, res) => {
    const event = requireEvent(db, req, res);
    if (!event) return;
    if (!requireOrganiser(event, req, res)) return;
    const roundId = req.body?.roundId || event.current_round_id;
    const players = db.prepare('SELECT id FROM players WHERE event_id = ? ORDER BY name').all(event.id);
    const existing = db.prepare('SELECT * FROM groups WHERE round_id = ? ORDER BY sort_order').all(roundId);
    const tx = db.transaction(() => {
      if (!existing.length) {
        for (let i = 0; i < players.length; i += 4) {
          const slice = players.slice(i, i + 4).map((p) => p.id);
          db.prepare('INSERT INTO groups (id, round_id, name, sort_order, player_ids_json) VALUES (?, ?, ?, ?, ?)')
            .run(id('grp_'), roundId, `Fourball ${Math.floor(i / 4) + 1}`, Math.floor(i / 4) + 1, JSON.stringify(slice));
        }
        return;
      }
      const assigned = new Set(existing.flatMap((group) => JSON.parse(group.player_ids_json || '[]')));
      const remaining = players.map((p) => p.id).filter((pid) => !assigned.has(pid));
      const groups = existing.map((group) => ({
        id: group.id,
        playerIds: JSON.parse(group.player_ids_json || '[]'),
      }));
      for (const playerId of remaining) {
        let target = groups.find((group) => group.playerIds.length < 4);
        if (!target) {
          const groupId = id('grp_');
          db.prepare('INSERT INTO groups (id, round_id, name, sort_order, player_ids_json) VALUES (?, ?, ?, ?, ?)')
            .run(groupId, roundId, `Fourball ${groups.length + 1}`, groups.length + 1, JSON.stringify([]));
          target = { id: groupId, playerIds: [] };
          groups.push(target);
        }
        target.playerIds.push(playerId);
        db.prepare('UPDATE groups SET player_ids_json = ? WHERE id = ?').run(JSON.stringify(target.playerIds), target.id);
      }
    });
    tx();
    res.json(buildEventPayload(db, event, { roundId, organiser: true }));
  });

  app.post('/api/events/:code/pairs', (req, res) => {
    const event = requireEvent(db, req, res);
    if (!event) return;
    try {
      applyPairAction(db, event, req.body || {});
      const roundId = req.body?.roundId || event.current_round_id;
      res.json(buildEventPayload(db, getEventByCode(db, event.code), {
        roundId,
        viewerGroupId: req.body?.groupId || null,
        organiser: isOrganiser(event, req),
      }));
    } catch (err) {
      res.status(err.status || 500).json({
        error: err.message || 'Could not update the pairs.',
      });
    }
  });

  app.post('/api/events/:code/fourballs', (req, res) => {
    const event = requireEvent(db, req, res);
    if (!event) return;
    if (!requireOrganiser(event, req, res)) return;
    try {
      applyFourballAction(db, event, req.body || {});
      const roundId = req.body?.roundId || event.current_round_id;
      res.json(buildEventPayload(db, getEventByCode(db, event.code), { roundId, organiser: true }));
    } catch (err) {
      res.status(err.status || 500).json({
        error: err.message || 'Could not update the fourballs.',
        needsConfirm: Boolean(err.needsConfirm),
        scoreCount: err.scoreCount || 0,
        playerId: err.playerId || null,
      });
    }
  });

  app.post('/api/events/:code/rounds/:roundId/start', (req, res) => {
    const event = requireEvent(db, req, res);
    if (!event) return;
    if (!requireOrganiser(event, req, res)) return;
    try {
      applyFourballAction(db, event, { action: 'start', roundId: req.params.roundId });
      res.json(buildEventPayload(db, getEventByCode(db, event.code), { roundId: req.params.roundId, organiser: true }));
    } catch (err) {
      res.status(err.status || 500).json({ error: err.message || 'Could not start the round.' });
    }
  });

  app.post('/api/events/:code/reveal', (req, res) => {
    const event = requireEvent(db, req, res);
    if (!event) return;
    if (!requireOrganiser(event, req, res)) return;
    db.prepare('UPDATE events SET revealed = 1 WHERE id = ?').run(event.id);
    const fresh = getEventByCode(db, event.code);
    res.json(buildEventPayload(db, fresh, { organiser: true, roundId: req.body?.roundId }));
  });

  app.post('/api/events/:code/rounds', (req, res) => {
    const event = requireEvent(db, req, res);
    if (!event) return;
    if (!requireOrganiser(event, req, res)) return;
    const count = db.prepare('SELECT COUNT(*) AS n FROM rounds WHERE event_id = ?').get(event.id).n;
    const format = req.body?.formatText || req.body?.text || req.body?.format || req.body?.handicapAllowance != null || req.body?.minDrivesPerPlayer != null
      ? formatFromRequest(req.body)
      : defaultFormat();
    const organiserFields = roundOrganiserFields(format);
    const roundId = id('rnd_');
    const courseId = req.body?.courseId || 'belfry-brabazon';
    const course = getCourse(db, courseId);
    const teeId = findTee(course, req.body?.teeId || defaultTeeId(course))?.id || defaultTeeId(course);
    db.prepare(`
      INSERT INTO rounds (id, event_id, name, round_number, course_id, tee_id, format_json, format_text, handicap_allowance, min_drives_per_player, played_on, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'setup')
    `).run(
      roundId,
      event.id,
      req.body?.name || `Round ${count + 1}`,
      count + 1,
      courseId,
      teeId,
      JSON.stringify(format),
      format.sourceText,
      organiserFields.handicapAllowance,
      organiserFields.minDrivesPerPlayer,
      String(req.body?.playedOn || new Date().toISOString()).slice(0, 10),
    );
    db.prepare('UPDATE events SET kind = ?, current_round_id = ? WHERE id = ?').run('trip', roundId, event.id);
    res.json(buildEventPayload(db, getEventByCode(db, event.code), { roundId, organiser: true }));
  });

  app.post('/api/courses', (req, res) => {
    const courseId = req.body?.id || id('crs_');
    const tees = req.body?.tees || [];
    db.prepare(`
      INSERT INTO courses (id, name, location, custom, tees_json, aliases_json, par, distance_unit)
      VALUES (?, ?, ?, 1, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET name = excluded.name, location = excluded.location, tees_json = excluded.tees_json, aliases_json = excluded.aliases_json, par = excluded.par, distance_unit = excluded.distance_unit, custom = 1
    `).run(
      courseId,
      req.body?.name || 'Custom course',
      req.body?.location || '',
      JSON.stringify(tees),
      JSON.stringify(req.body?.aliases || []),
      req.body?.par ?? tees[0]?.par ?? null,
      req.body?.distanceUnit || tees[0]?.unit || 'yards',
    );
    res.json({ course: getCourse(db, courseId) });
  });

  app.put('/api/courses/:courseId', (req, res) => {
    const existing = getCourse(db, req.params.courseId);
    if (!existing) {
      res.status(404).json({ error: 'Course not found.' });
      return;
    }
    db.prepare('UPDATE courses SET name = ?, location = ?, tees_json = ?, custom = 1 WHERE id = ?')
      .run(req.body?.name || existing.name, req.body?.location ?? existing.location, JSON.stringify(req.body?.tees || existing.tees), existing.id);
    res.json({ course: getCourse(db, existing.id) });
  });

  const dist = path.resolve(__dirname, '..', 'dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist));
    app.use((req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      res.sendFile(path.join(dist, 'index.html'));
    });
  }

  app.use((err, _req, res, _next) => {
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on the server.' });
  });

  return app;
}

export { DEMO_CODE, DEMO_PIN, DEMO_SOCIETY_CODE, DEMO_SOCIETY_PIN, WEDNESDAY_FIDDLE_CODE, WEDNESDAY_FIDDLE_PIN };
