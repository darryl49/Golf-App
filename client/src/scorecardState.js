export function asArray(value) {
  return Array.isArray(value) ? value : [];
}

export function resolveScorecardGroup(data, session) {
  const groups = asArray(data?.groups);
  if (!groups.length) return null;
  if (session?.groupId) {
    return groups.find((group) => group.id === session.groupId) || null;
  }
  return null;
}

export function resolveTeeHole(data, hole) {
  const holes = asArray(data?.tee?.holes);
  const holeNumber = Number(hole);
  return holes.find((item) => Number(item?.number) === holeNumber) || null;
}

export function scorecardPlayers(group, players) {
  return asArray(group?.playerIds)
    .map((id) => asArray(players).find((player) => player.id === id))
    .filter(Boolean);
}

export function scorecardLoadState({ data, error, session, group, teeHole }) {
  if (!session?.groupId) return 'join';
  if (error) return 'error';
  if (!data) return 'loading';
  if (!asArray(data.groups).length) return 'no-groups';
  if (!group) return 'join';
  if (!data.tee || !asArray(data.tee.holes).length) return 'no-tee';
  if (!teeHole) return 'no-tee';
  if (!data.round?.format) return 'error';
  return 'ready';
}
