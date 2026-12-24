import { substituteCandidates } from './rosterFilter.js';

export function slotPickerCandidates({
  unassignedPlayers = [],
  unassignedMembers = [],
  query = '',
} = {}) {
  return substituteCandidates({
    unassignedPlayers,
    unassignedMembers,
    query,
  });
}

export function assignBodyFromCandidate(candidate, groupId, slot) {
  const playerId = candidate?.kind === 'player'
    ? candidate.id
    : (candidate?.playerId || (candidate?.kind !== 'member' ? candidate?.id : null));
  const memberId = candidate?.kind === 'member'
    ? candidate.id
    : (candidate?.memberId && !playerId ? candidate.memberId : null);

  return {
    action: 'assign',
    groupId,
    slot,
    playerId: playerId || undefined,
    memberId: memberId || undefined,
  };
}

export function emptySlotLabel(slot, pairFormat) {
  if (pairFormat && slot?.label) return `${slot.label} · Empty slot`;
  if (slot?.label) return `${slot.label} · Empty slot`;
  return 'Empty slot';
}
