export function teeShortName(tee) {
  if (!tee) return '';
  const name = String(tee.shortName || tee.name || tee.id || '').trim();
  return name.replace(/\s*\/\s*(Championship|Medal|Forward)$/i, '').trim() || name;
}

export function formatTeeSummary(tee) {
  if (!tee) return '';
  if (tee.summary) return tee.summary;
  return `${teeShortName(tee)} · Slope ${tee.slopeRating} · CR ${tee.courseRating} · Par ${tee.par}`;
}

export function formatCourseTeeBanner(course, tee) {
  if (!course && !tee) return '';
  if (!tee) return course?.name || '';
  if (!course) return formatTeeSummary(tee);
  return `${course.name} · ${formatTeeSummary(tee)}`;
}

export function playerTeeBadge(player) {
  if (!player?.teeOverride) return '';
  const name = player.teeName || 'Tee';
  return `${name} tee · Slope ${player.slopeRating}`;
}

export function defaultTeeId(course) {
  const tees = course?.tees || [];
  if (!tees.length) return 'yellow';
  return (
    tees.find((tee) => tee.id === 'yellow')
    || tees.find((tee) => tee.id === 'yellow-men')
    || tees.find((tee) => tee.colour === 'yellow' && tee.gender !== 'Women')
    || tees[0]
  ).id;
}
