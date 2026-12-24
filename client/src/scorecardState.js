export function asArray(value) {
  return Array.isArray(value) ? value : [];
}

export function clampHole(hole) {
  const holeNumber = Number(hole);
  if (!Number.isFinite(holeNumber)) return 1;
  return Math.min(18, Math.max(1, Math.round(holeNumber)));
}

export function resolveScorecardGroup(data, session) {
  const groups = asArray(data?.groups);
  if (!groups.length) return null;
  if (session?.groupId) {
    const match = groups.find((group) => group.id === session.groupId);
    if (match) return match;
  }
  if (session?.playerId) {
    return groups.find((group) => asArray(group.playerIds).includes(session.playerId)) || null;
  }
  return null;
}

export function resolveTeeHole(data, hole) {
  const holes = asArray(data?.tee?.holes);
  const holeNumber = clampHole(hole);
  return holes.find((item) => Number(item?.number) === holeNumber) || null;
}

export function scorecardPlayers(group, players) {
  return asArray(group?.playerIds)
    .map((id) => asArray(players).find((player) => player.id === id))
    .filter(Boolean);
}

export function displayedGross(playerId, { draft, serverScore, holeResult }) {
  if (draft && Object.prototype.hasOwnProperty.call(draft, playerId)) {
    return draft[playerId];
  }
  if (serverScore?.gross != null) return serverScore.gross;
  const fromResult = asArray(holeResult?.players).find((player) => player.playerId === playerId)?.gross;
  return fromResult ?? null;
}

export function nextGrossValue(current, delta, par) {
  if (current == null) {
    if (delta > 0) return Math.max(1, Math.min(15, Number(par) || 1));
    return Math.max(1, Math.min(15, (Number(par) || 1) + delta));
  }
  return Math.max(1, Math.min(15, Number(current) + delta));
}

export function holeScorePayload(players, grossByPlayer, drivePlayerId) {
  return asArray(players).map((player) => ({
    playerId: player.id,
    gross: grossByPlayer[player.id] ?? null,
    driveUsed: drivePlayerId === player.id,
  }));
}

export function scorecardLoadState({ data, error, session, group, teeHole }) {
  if (!session?.groupId && !session?.playerId) return 'join';
  if (error && !data) return 'error';
  if (!data) return 'loading';
  if (!asArray(data.groups).length) return 'no-groups';
  if (!group) return 'join';
  if (!data.tee || !asArray(data.tee.holes).length) return 'no-tee';
  if (!teeHole) return 'no-tee';
  if (!data.round?.format) return 'error';
  return 'ready';
}
