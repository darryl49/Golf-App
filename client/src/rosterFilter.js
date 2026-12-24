export function sortByName(items) {
  return [...(items || [])].sort((a, b) => String(a?.name || '').localeCompare(String(b?.name || ''), 'en-GB', { sensitivity: 'base' }));
}

export function matchesName(name, query) {
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) return true;
  return String(name || '').toLowerCase().includes(needle);
}

export function filterByName(items, query) {
  return sortByName(items).filter((item) => matchesName(item.name, query));
}

export function waitingRosterMembers(unassignedMembers) {
  return sortByName((unassignedMembers || []).filter((member) => !member.playerId));
}

export function substituteCandidates({
  unassignedPlayers = [],
  unassignedMembers = [],
  excludePlayerId = null,
  query = '',
} = {}) {
  const players = (unassignedPlayers || [])
    .filter((player) => player.id !== excludePlayerId)
    .map((player) => ({
      key: `player:${player.id}`,
      kind: 'player',
      id: player.id,
      name: player.name,
      handicapIndex: player.handicapIndex,
      isGhost: Boolean(player.isGhost),
    }));
  const members = waitingRosterMembers(unassignedMembers).map((member) => ({
    key: `member:${member.memberId}`,
    kind: 'member',
    id: member.memberId,
    name: member.name,
    handicapIndex: member.handicapIndex,
    isGhost: false,
  }));
  return filterByName([...players, ...members], query);
}
