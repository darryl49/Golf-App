function httpError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

/**
 * Parse a Handicap Index. Accepts decimals, plus handicaps as -1.2 or +1.2
 * (plus is stored as a negative index, matching WHS Course Handicap maths).
 */
export function parseHandicapIndex(value) {
  if (value == null || value === '') {
    throw httpError('Enter a Handicap Index.');
  }
  let raw = String(value).trim().replace(',', '.');
  let plus = false;
  if (raw.startsWith('+')) {
    plus = true;
    raw = raw.slice(1).trim();
  }
  const numeric = Number(raw);
  if (!Number.isFinite(numeric)) {
    throw httpError('Handicap Index must be a number such as 14.2 or +1.2.');
  }
  const index = plus ? -Math.abs(numeric) : numeric;
  if (index < -10 || index > 54) {
    throw httpError('Handicap Index must be between +10.0 and 54.0.');
  }
  return Math.round(index * 10) / 10;
}

export function parseManualPlayingHandicap(value) {
  if (value == null || value === '') {
    throw httpError('Enter a Playing Handicap as a whole number of strokes.');
  }
  const numeric = Number(String(value).trim().replace(',', '.'));
  if (!Number.isFinite(numeric) || Math.round(numeric) !== numeric) {
    throw httpError('Playing Handicap must be a whole number of strokes.');
  }
  const strokes = Math.round(numeric);
  if (strokes < -10 || strokes > 54) {
    throw httpError('Playing Handicap must be between -10 and 54.');
  }
  return strokes;
}

export function loadRoundPlayingOverrides(db, roundId) {
  try {
    const rows = db.prepare(`
      SELECT player_id AS playerId, manual_playing_handicap AS manualPlayingHandicap
      FROM round_handicap_overrides
      WHERE round_id = ?
    `).all(roundId);
    return new Map(rows.map((row) => [row.playerId, Number(row.manualPlayingHandicap)]));
  } catch {
    return new Map();
  }
}

function latestSocietyEventId(db, societyId) {
  return db.prepare(`
    SELECT id FROM events
    WHERE society_id = ?
    ORDER BY created_at DESC
    LIMIT 1
  `).get(societyId)?.id || null;
}

export function syncMemberHandicapToOpenRounds(db, societyId, memberId, handicapIndex) {
  const latestEventId = latestSocietyEventId(db, societyId);
  const events = db.prepare('SELECT id FROM events WHERE society_id = ?').all(societyId);
  const updatePlayer = db.prepare(`
    UPDATE players SET handicap_index = ?
    WHERE event_id = ? AND society_member_id = ?
  `);

  for (const event of events) {
    const rounds = db.prepare('SELECT status FROM rounds WHERE event_id = ?').all(event.id);
    const setup = rounds.some((round) => String(round.status || '').trim().toLowerCase() === 'setup');
    if (setup || event.id === latestEventId) {
      updatePlayer.run(handicapIndex, event.id, memberId);
    }
  }
}

export function updatePlayerHandicapIndex(db, event, playerId, handicapIndex) {
  const player = db.prepare('SELECT * FROM players WHERE id = ? AND event_id = ?').get(playerId, event.id);
  if (!player) throw httpError('Player not found.', 404);
  const index = parseHandicapIndex(handicapIndex);

  const tx = db.transaction(() => {
    db.prepare('UPDATE players SET handicap_index = ? WHERE id = ?').run(index, player.id);
    if (player.society_member_id) {
      db.prepare('UPDATE society_members SET handicap_index = ? WHERE id = ?').run(index, player.society_member_id);
      if (event.society_id) {
        syncMemberHandicapToOpenRounds(db, event.society_id, player.society_member_id, index);
      }
    }
  });
  tx();
  return index;
}

export function setRoundPlayingHandicapOverride(db, event, roundId, playerId, manualPlayingHandicap) {
  const round = db.prepare('SELECT * FROM rounds WHERE id = ? AND event_id = ?').get(roundId, event.id);
  if (!round) throw httpError('Round not found.', 404);
  const player = db.prepare('SELECT * FROM players WHERE id = ? AND event_id = ?').get(playerId, event.id);
  if (!player) throw httpError('Player not found.', 404);

  if (manualPlayingHandicap == null || manualPlayingHandicap === '') {
    db.prepare('DELETE FROM round_handicap_overrides WHERE round_id = ? AND player_id = ?').run(round.id, player.id);
    return null;
  }

  const strokes = parseManualPlayingHandicap(manualPlayingHandicap);
  db.prepare(`
    INSERT INTO round_handicap_overrides (round_id, player_id, manual_playing_handicap, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(round_id, player_id) DO UPDATE SET
      manual_playing_handicap = excluded.manual_playing_handicap,
      updated_at = excluded.updated_at
  `).run(round.id, player.id, strokes, new Date().toISOString());
  return strokes;
}
