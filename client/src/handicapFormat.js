export function formatHandicapIndex(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return '';
  if (numeric < 0) return `+${Math.abs(numeric).toFixed(1)}`;
  return numeric.toFixed(1);
}

export function playingHandicapLabel(player) {
  if (!player) return '';
  if (player.playingHandicapManual) return `Playing ${player.playingHandicap} (manual)`;
  return `Playing ${player.playingHandicap}`;
}
