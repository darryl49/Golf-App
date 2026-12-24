import { parseJson } from './db.js';
import { parseHandicapIndex } from './handicapService.js';
import { id } from './ids.js';
import {
  canSelectPairs,
  defaultPairs,
  movePlayerToPair,
  normalizePairs,
  orderFromPairs,
  pairsFromPair1,
  swapPairs,
} from './pairs.js';
import {
  SIDE_COMP_BETTERBALL,
  SIDE_COMP_OFF,
  isSideCompOn,
  normalizeSideCompFormat,
  sideCompFromLegacy,
} from './sideComp.js';

const MAX_GROUP_SIZE = 4;

function httpError(message, status = 400, extra = {}) {
  const error = new Error(message);
  error.status = status;
  Object.assign(error, extra);
  return error;
}

export function resolveRoundStatus(round) {
  const status = String(round?.status || '').trim().toLowerCase();
  if (status === 'setup' || status === 'live') return status;
  return 'live';
}

export function isPairFormat(format) {
  if (!format) return false;
  return format.competition === 'pairs'
    || format.family === 'vegas'
    || format.family === 'sixes'
    || format.family === 'pairs_betterball';
}

function parsePairIds(value) {
  const parsed = parseJson(value, null);
  return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
}

export function hydrateGroupPairs(group, format) {
  const playerIds = group.playerIds || [];
  const stored = normalizePairs(playerIds, group.pair1Ids, group.pair2Ids);
  const pairFormat = isPairFormat(format);
  const playerOrder = pairFormat ? orderFromPairs(playerIds, stored.pair1, stored.pair2) : playerIds;
  const sideCompFormat = sideCompFromLegacy(group);
  return {
    ...group,
    playerIds: playerOrder,
    pair1Ids: stored.pair1,
    pair2Ids: stored.pair2,
    sideCompFormat,
    inFourballPairs: Boolean(group.inFourballPairs) || pairFormat || isSideCompOn(sideCompFormat),
  };
}

function groupFromRow(row) {
  const playerIds = parseJson(row.player_ids_json, []);
  const pairs = normalizePairs(playerIds, parsePairIds(row.pair1_ids_json), parsePairIds(row.pair2_ids_json));
  return {
    id: row.id,
    roundId: row.round_id,
    name: row.name,
    sortOrder: row.sort_order,
    playerIds,
    pair1Ids: pairs.pair1,
    pair2Ids: pairs.pair2,
    inFourballPairs: Boolean(row.in_fourball_pairs),
    sideCompFormat: sideCompFromLegacy({
      sideCompFormat: row.side_comp_format,
      inFourballPairs: Boolean(row.in_fourball_pairs),
    }),
  };
}

function loadGroup(db, groupId, roundId) {
  const row = db.prepare('SELECT * FROM groups WHERE id = ? AND round_id = ?').get(groupId, roundId);
  if (!row) throw httpError('Fourball not found.', 404);
  return groupFromRow(row);
}

function loadGroups(db, roundId) {
  return db.prepare('SELECT * FROM groups WHERE round_id = ? ORDER BY sort_order ASC').all(roundId).map(groupFromRow);
}

function saveGroupPlayers(db, groupId, playerIds, pairs = null) {
  const nextPairs = pairs
    ? normalizePairs(playerIds, pairs.pair1, pairs.pair2)
    : defaultPairs(playerIds);
  db.prepare(`
    UPDATE groups
    SET player_ids_json = ?, pair1_ids_json = ?, pair2_ids_json = ?
    WHERE id = ?
  `).run(
    JSON.stringify(playerIds),
    JSON.stringify(nextPairs.pair1),
    JSON.stringify(nextPairs.pair2),
    groupId,
  );
}

function persistSideComp(db, groupId, sideCompFormat) {
  const format = normalizeSideCompFormat(sideCompFormat);
  db.prepare(`
    UPDATE groups
    SET side_comp_format = ?, in_fourball_pairs = ?
    WHERE id = ?
  `).run(format, isSideCompOn(format) ? 1 : 0, groupId);
  return format;
}

function saveGroupPairs(db, group, pairs, { reorderPlayers = false, inFourballPairs, sideCompFormat } = {}) {
  const nextPairs = normalizePairs(group.playerIds, pairs.pair1, pairs.pair2);
  const nextPlayers = reorderPlayers
    ? orderFromPairs(group.playerIds, nextPairs.pair1, nextPairs.pair2)
    : group.playerIds;
  const nextSide = sideCompFormat == null
    ? sideCompFromLegacy({
      sideCompFormat: group.sideCompFormat,
      inFourballPairs: inFourballPairs == null ? group.inFourballPairs : inFourballPairs,
    })
    : normalizeSideCompFormat(sideCompFormat);
  db.prepare(`
    UPDATE groups
    SET player_ids_json = ?, pair1_ids_json = ?, pair2_ids_json = ?, in_fourball_pairs = ?, side_comp_format = ?
    WHERE id = ?
  `).run(
    JSON.stringify(nextPlayers),
    JSON.stringify(nextPairs.pair1),
    JSON.stringify(nextPairs.pair2),
    isSideCompOn(nextSide) ? 1 : 0,
    nextSide,
    group.id,
  );
  return { playerIds: nextPlayers, ...nextPairs, sideCompFormat: nextSide };
}

function findGroupForPlayer(groups, playerId) {
  return groups.find((group) => group.playerIds.includes(playerId)) || null;
}

function playerScoreCount(db, roundId, playerId) {
  const scores = db.prepare(`
    SELECT COUNT(*) AS n FROM scores
    WHERE round_id = ? AND player_id = ? AND gross IS NOT NULL
  `).get(roundId, playerId).n;
  const drives = db.prepare(`
    SELECT COUNT(*) AS n FROM team_holes
    WHERE round_id = ? AND drive_player_id = ?
  `).get(roundId, playerId).n;
  return scores + drives;
}

function requireConfirmIfScored(db, roundId, playerId, confirm, actionLabel) {
  const count = playerScoreCount(db, roundId, playerId);
  if (count > 0 && !confirm) {
    throw httpError(
      `${actionLabel} This player already has scores on the card. Confirm to keep the other players' scores and recalculate the board.`,
      409,
      { needsConfirm: true, scoreCount: count, playerId },
    );
  }
  return count;
}

function nextGroupName(groups) {
  return `Fourball ${groups.length + 1}`;
}

function ensureRound(db, event, roundId) {
  const round = db.prepare('SELECT * FROM rounds WHERE id = ?').get(roundId || event.current_round_id);
  if (!round || round.event_id !== event.id) throw httpError('Round not found.');
  return round;
}

function listActiveMembers(db, societyId) {
  return db.prepare(`
    SELECT id, name, handicap_index AS handicapIndex
    FROM society_members
    WHERE society_id = ? AND removed_at IS NULL
    ORDER BY name ASC
  `).all(societyId);
}

function getEventPlayer(db, eventId, playerId) {
  return db.prepare('SELECT * FROM players WHERE id = ? AND event_id = ?').get(playerId, eventId);
}

export function addEventPlayer(db, event, body = {}) {
  const playerId = id('pl_');
  db.prepare(`
    INSERT INTO players (id, event_id, name, handicap_index, is_ghost, ghost_rule, ghost_source_player_id, society_member_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    playerId,
    event.id,
    String(body.name || 'Player').trim() || 'Player',
    parseHandicapIndex(body.handicapIndex ?? 18),
    body.isGhost ? 1 : 0,
    body.ghostRule || (body.isGhost ? 'net_par' : null),
    body.ghostSourcePlayerId || null,
    body.societyMemberId || null,
  );
  return db.prepare('SELECT * FROM players WHERE id = ?').get(playerId);
}

function ensurePlayerFromMember(db, event, memberId) {
  if (!event.society_id) throw httpError('This round is not linked to a society roster.');
  const existing = db.prepare(`
    SELECT * FROM players WHERE event_id = ? AND society_member_id = ?
  `).get(event.id, memberId);
  if (existing) return existing;
  const member = listActiveMembers(db, event.society_id).find((item) => item.id === memberId);
  if (!member) throw httpError('That player is not on the society roster.', 404);
  return addEventPlayer(db, event, {
    name: member.name,
    handicapIndex: member.handicapIndex,
    societyMemberId: member.id,
  });
}

function resolveAssignablePlayer(db, event, body = {}) {
  if (body.playerId) {
    const player = getEventPlayer(db, event.id, body.playerId);
    if (!player) throw httpError('Player not found.', 404);
    return player;
  }
  if (body.memberId) return ensurePlayerFromMember(db, event, body.memberId);
  if (body.guest || body.name) {
    return addEventPlayer(db, event, {
      name: body.name || body.guest?.name,
      handicapIndex: body.handicapIndex ?? body.guest?.handicapIndex ?? 18,
      isGhost: Boolean(body.isGhost),
      ghostRule: body.ghostRule,
    });
  }
  throw httpError('Pick a player, roster member or guest.');
}

function removePlayerFromGroups(db, roundId, playerId) {
  const groups = loadGroups(db, roundId);
  for (const group of groups) {
    if (!group.playerIds.includes(playerId)) continue;
    saveGroupPlayers(db, group.id, group.playerIds.filter((id) => id !== playerId));
  }
}

function insertAtSlot(playerIds, playerId, slot) {
  const next = playerIds.filter((id) => id !== playerId);
  if (next.length >= MAX_GROUP_SIZE) throw httpError('That fourball already has four players.');
  if (slot == null || slot === '' || Number(slot) >= next.length) {
    next.push(playerId);
    return next;
  }
  const index = Math.max(0, Math.min(next.length, Number(slot)));
  next.splice(index, 0, playerId);
  return next.slice(0, MAX_GROUP_SIZE);
}

function reassignScoresToGroup(db, roundId, playerId, groupId) {
  db.prepare('UPDATE scores SET group_id = ? WHERE round_id = ? AND player_id = ?').run(groupId, roundId, playerId);
}

export function startRound(db, event, roundId) {
  const round = ensureRound(db, event, roundId);
  db.prepare(`UPDATE rounds SET status = 'live' WHERE id = ?`).run(round.id);
  return round.id;
}

export function addFourball(db, event, roundId) {
  const round = ensureRound(db, event, roundId);
  const groups = loadGroups(db, round.id);
  const groupId = id('grp_');
  db.prepare('INSERT INTO groups (id, round_id, name, sort_order, player_ids_json) VALUES (?, ?, ?, ?, ?)')
    .run(groupId, round.id, nextGroupName(groups), groups.length + 1, JSON.stringify([]));
  return groupId;
}

export function removeFourball(db, event, roundId, groupId) {
  const round = ensureRound(db, event, roundId);
  const group = loadGroup(db, groupId, round.id);
  if (group.playerIds.length) throw httpError('Move or drop the players before removing this fourball.');
  const scored = db.prepare('SELECT COUNT(*) AS n FROM scores WHERE round_id = ? AND group_id = ? AND gross IS NOT NULL').get(round.id, groupId).n;
  if (scored) throw httpError('This fourball already has scores, so it cannot be removed.');
  db.prepare('DELETE FROM groups WHERE id = ?').run(groupId);
  const remaining = loadGroups(db, round.id);
  remaining.forEach((item, index) => {
    db.prepare('UPDATE groups SET sort_order = ?, name = ? WHERE id = ?')
      .run(index + 1, item.name.startsWith('Fourball ') ? `Fourball ${index + 1}` : item.name, item.id);
  });
}

export function assignPlayerToGroup(db, event, body = {}) {
  const round = ensureRound(db, event, body.roundId);
  const group = loadGroup(db, body.groupId, round.id);
  const player = resolveAssignablePlayer(db, event, body);
  const groups = loadGroups(db, round.id);
  const current = findGroupForPlayer(groups, player.id);
  if (current && current.id !== group.id) {
    saveGroupPlayers(db, current.id, current.playerIds.filter((pid) => pid !== player.id));
    reassignScoresToGroup(db, round.id, player.id, group.id);
  }
  const next = insertAtSlot(
    group.playerIds.filter((pid) => pid !== player.id),
    player.id,
    body.slot,
  );
  saveGroupPlayers(db, group.id, next);
  return player.id;
}

export function dropPlayerFromRound(db, event, body = {}) {
  const round = ensureRound(db, event, body.roundId);
  const player = getEventPlayer(db, event.id, body.playerId);
  if (!player) throw httpError('Player not found.', 404);
  requireConfirmIfScored(db, round.id, player.id, Boolean(body.confirm), 'Drop this player from the fourball?');

  const groups = loadGroups(db, round.id);
  const group = body.groupId ? loadGroup(db, body.groupId, round.id) : findGroupForPlayer(groups, player.id);
  if (!group) throw httpError('That player is not in a fourball.');
  const slot = group.playerIds.indexOf(player.id);
  const remaining = group.playerIds.filter((pid) => pid !== player.id);

  if (body.fillGhost) {
    const ghost = addEventPlayer(db, event, {
      name: body.ghostName || 'Ghost player',
      handicapIndex: body.handicapIndex ?? player.handicap_index ?? 18,
      isGhost: true,
      ghostRule: body.ghostRule || 'net_par',
    });
    remaining.splice(Math.max(0, slot), 0, ghost.id);
    saveGroupPlayers(db, group.id, remaining.slice(0, MAX_GROUP_SIZE));
  } else {
    saveGroupPlayers(db, group.id, remaining);
  }

  db.prepare(`
    UPDATE team_holes SET drive_player_id = NULL
    WHERE round_id = ? AND drive_player_id = ?
  `).run(round.id, player.id);

  return { playerId: player.id, keptOnRoster: true };
}

export function substitutePlayer(db, event, body = {}) {
  const round = ensureRound(db, event, body.roundId);
  const group = loadGroup(db, body.groupId, round.id);
  const outgoing = getEventPlayer(db, event.id, body.playerId);
  if (!outgoing) throw httpError('Player not found.', 404);
  if (!group.playerIds.includes(outgoing.id)) throw httpError('That player is not in this fourball.');
  requireConfirmIfScored(db, round.id, outgoing.id, Boolean(body.confirm), 'Substitute this player?');

  const incoming = resolveAssignablePlayer(db, event, {
    playerId: body.replacementPlayerId,
    memberId: body.replacementMemberId,
    name: body.replacementName || body.guest?.name,
    handicapIndex: body.replacementHandicapIndex ?? body.guest?.handicapIndex,
    guest: body.guest,
  });
  if (incoming.id === outgoing.id) throw httpError('Pick a different player to substitute.');

  removePlayerFromGroups(db, round.id, incoming.id);
  const next = group.playerIds.map((pid) => (pid === outgoing.id ? incoming.id : pid));
  saveGroupPlayers(db, group.id, next);
  reassignScoresToGroup(db, round.id, incoming.id, group.id);
  db.prepare(`
    UPDATE team_holes SET drive_player_id = NULL
    WHERE round_id = ? AND drive_player_id = ?
  `).run(round.id, outgoing.id);
  return { outgoingId: outgoing.id, incomingId: incoming.id };
}

export function movePlayerToGroup(db, event, body = {}) {
  const round = ensureRound(db, event, body.roundId);
  const player = getEventPlayer(db, event.id, body.playerId);
  if (!player) throw httpError('Player not found.', 404);
  const target = loadGroup(db, body.toGroupId, round.id);
  const groups = loadGroups(db, round.id);
  const source = body.fromGroupId
    ? loadGroup(db, body.fromGroupId, round.id)
    : findGroupForPlayer(groups, player.id);

  if (source) {
    saveGroupPlayers(db, source.id, source.playerIds.filter((pid) => pid !== player.id));
  }
  if (target.playerIds.includes(player.id)) return player.id;
  const next = insertAtSlot(target.playerIds, player.id, body.slot);
  saveGroupPlayers(db, target.id, next);
  reassignScoresToGroup(db, round.id, player.id, target.id);
  return player.id;
}

export function swapGroupSlots(db, event, body = {}) {
  const round = ensureRound(db, event, body.roundId);
  const group = loadGroup(db, body.groupId, round.id);
  const slotA = Number(body.slotA);
  const slotB = Number(body.slotB);
  if (!Number.isInteger(slotA) || !Number.isInteger(slotB)) throw httpError('Pick two slots to swap.');
  if (slotA < 0 || slotB < 0 || slotA >= group.playerIds.length || slotB >= group.playerIds.length) {
    throw httpError('Those pair slots are empty.');
  }
  const next = [...group.playerIds];
  [next[slotA], next[slotB]] = [next[slotB], next[slotA]];
  saveGroupPlayers(db, group.id, next, defaultPairs(next));
}

function roundFormat(db, round) {
  return parseJson(round?.format_json, {});
}

export function setFourballPairs(db, event, body = {}) {
  const round = ensureRound(db, event, body.roundId);
  const group = loadGroup(db, body.groupId, round.id);
  if (!canSelectPairs(group.playerIds)) {
    throw httpError('Need at least three players in the fourball to select pairs.');
  }

  const format = roundFormat(db, round);
  const pairFormat = isPairFormat(format);
  let nextPairs = normalizePairs(group.playerIds, group.pair1Ids, group.pair2Ids);

  if (body.swapPairs || body.action === 'swap-pairs') {
    nextPairs = swapPairs(group.playerIds, nextPairs.pair1, nextPairs.pair2);
  } else if (body.playerId && (body.pair === 1 || body.pair === 2 || body.pair === '1' || body.pair === '2')) {
    nextPairs = movePlayerToPair(
      group.playerIds,
      nextPairs.pair1,
      nextPairs.pair2,
      body.playerId,
      Number(body.pair),
    );
  } else if (Array.isArray(body.pair1) || Array.isArray(body.playerIds)) {
    try {
      nextPairs = pairsFromPair1(group.playerIds, body.pair1 || body.playerIds);
    } catch (err) {
      throw httpError(err.message);
    }
  } else if (Array.isArray(body.pair2)) {
    try {
      const pair2 = pairsFromPair1(group.playerIds, body.pair2);
      nextPairs = { pair1: pair2.pair2, pair2: pair2.pair1 };
    } catch (err) {
      throw httpError(err.message);
    }
  }

  let nextSide = sideCompFromLegacy(group);
  if (body.sideCompFormat != null) {
    nextSide = normalizeSideCompFormat(body.sideCompFormat);
  } else if (body.inFourballPairs != null) {
    nextSide = body.inFourballPairs ? (isSideCompOn(group.sideCompFormat) ? group.sideCompFormat : SIDE_COMP_BETTERBALL) : SIDE_COMP_OFF;
  }

  return saveGroupPairs(db, group, nextPairs, {
    reorderPlayers: pairFormat,
    sideCompFormat: nextSide,
  });
}

export function setSideCompetition(db, event, body = {}) {
  const round = ensureRound(db, event, body.roundId);
  const group = loadGroup(db, body.groupId, round.id);
  const requested = body.sideCompFormat != null
    ? normalizeSideCompFormat(body.sideCompFormat)
    : (body.inFourballPairs ? SIDE_COMP_BETTERBALL : SIDE_COMP_OFF);
  if (isSideCompOn(requested) && !canSelectPairs(group.playerIds)) {
    throw httpError('Need at least three players in the fourball to play a side competition.');
  }
  const format = persistSideComp(db, group.id, requested);
  return { sideCompFormat: format, inFourballPairs: isSideCompOn(format) };
}

export function setInFourballPairs(db, event, body = {}) {
  return setSideCompetition(db, event, {
    ...body,
    sideCompFormat: body.sideCompFormat != null
      ? body.sideCompFormat
      : (body.inFourballPairs ? SIDE_COMP_BETTERBALL : SIDE_COMP_OFF),
  });
}

export function applyPairAction(db, event, body = {}) {
  const action = String(body.action || '').trim();
  const tx = db.transaction(() => {
    if (
      action === 'set-side-comp'
      || action === 'toggle-in-fourball-pairs'
      || (body.sideCompFormat != null && !action && !body.pair1 && !body.playerId && !body.swapPairs)
      || (body.inFourballPairs != null && !action && !body.pair1 && !body.playerId && !body.swapPairs)
    ) {
      return setSideCompetition(db, event, body);
    }
    return setFourballPairs(db, event, body);
  });
  return tx();
}

export function fillGhostSlot(db, event, body = {}) {
  const round = ensureRound(db, event, body.roundId);
  const group = loadGroup(db, body.groupId, round.id);
  if (group.playerIds.length >= MAX_GROUP_SIZE) throw httpError('That fourball already has four players.');
  const ghost = addEventPlayer(db, event, {
    name: body.name || 'Ghost player',
    handicapIndex: body.handicapIndex ?? 18,
    isGhost: true,
    ghostRule: body.ghostRule || 'net_par',
  });
  const next = insertAtSlot(group.playerIds, ghost.id, body.slot);
  saveGroupPlayers(db, group.id, next);
  return ghost.id;
}

export function replaceGhostPlayer(db, event, body = {}) {
  const round = ensureRound(db, event, body.roundId);
  const group = loadGroup(db, body.groupId, round.id);
  const ghost = getEventPlayer(db, event.id, body.ghostPlayerId || body.playerId);
  if (!ghost || !ghost.is_ghost) throw httpError('Pick the Ghost player to replace.');
  if (!group.playerIds.includes(ghost.id)) throw httpError('That Ghost player is not in this fourball.');
  return substitutePlayer(db, event, {
    ...body,
    playerId: ghost.id,
    confirm: true,
  });
}

export function applyFourballAction(db, event, body = {}) {
  const action = String(body.action || '').trim();
  const tx = db.transaction(() => {
    switch (action) {
      case 'add-group':
        return addFourball(db, event, body.roundId);
      case 'remove-group':
        return removeFourball(db, event, body.roundId, body.groupId);
      case 'assign':
        return assignPlayerToGroup(db, event, body);
      case 'drop':
        return dropPlayerFromRound(db, event, body);
      case 'substitute':
        return substitutePlayer(db, event, body);
      case 'move':
        return movePlayerToGroup(db, event, body);
      case 'swap':
        return swapGroupSlots(db, event, body);
      case 'set-pairs':
      case 'swap-pairs':
      case 'move-to-pair':
        return setFourballPairs(db, event, body);
      case 'toggle-in-fourball-pairs':
      case 'set-side-comp':
        return setSideCompetition(db, event, body);
      case 'fill-ghost':
        return fillGhostSlot(db, event, body);
      case 'replace-ghost':
        return replaceGhostPlayer(db, event, body);
      case 'start':
        return startRound(db, event, body.roundId);
      default:
        throw httpError('Unknown fourball action.');
    }
  });
  return tx();
}

export function rosterForEvent(db, event, players, groups) {
  const assigned = new Map();
  for (const group of groups) {
    for (const playerId of group.playerIds) assigned.set(playerId, group.id);
  }

  const eventPlayers = players.map((player) => ({
    ...player,
    assignedGroupId: assigned.get(player.id) || null,
    source: player.societyMemberId ? 'roster' : (player.isGhost ? 'ghost' : 'guest'),
  }));

  const roster = [];
  if (event.society_id) {
    for (const member of listActiveMembers(db, event.society_id)) {
      const linked = eventPlayers.find((player) => player.societyMemberId === member.id);
      roster.push({
        memberId: member.id,
        playerId: linked?.id || null,
        name: member.name,
        handicapIndex: member.handicapIndex,
        assignedGroupId: linked ? assigned.get(linked.id) || null : null,
        onRound: Boolean(linked),
      });
    }
  }

  const unassignedPlayers = eventPlayers.filter((player) => !player.assignedGroupId);
  const unassignedMembers = roster.filter((member) => !member.assignedGroupId);

  return { roster, unassignedPlayers, unassignedMembers, eventPlayers };
}

export function groupScoreMap(db, roundId) {
  const rows = db.prepare(`
    SELECT player_id AS playerId, COUNT(*) AS n
    FROM scores
    WHERE round_id = ? AND gross IS NOT NULL
    GROUP BY player_id
  `).all(roundId);
  return Object.fromEntries(rows.map((row) => [row.playerId, row.n]));
}
