export function isTypingTarget(active) {
  return Boolean(active && ['INPUT', 'SELECT', 'TEXTAREA'].includes(active.tagName));
}

/**
 * Background polling can wait while someone is typing, but the first Scorecard
 * (or other event) load must still run. Skipping that first fetch leaves the
 * page on "Loading scorecard" for as long as a Handicap or search field stays focused.
 */
export function shouldSkipEventRefresh({ typing, hasData }) {
  return Boolean(typing && hasData);
}

export function sessionForRoute(session, code) {
  const routeCode = String(code || '').toUpperCase();
  if (!routeCode) return session || null;
  if (session?.code && String(session.code).toUpperCase() === routeCode) return session;
  return {
    ...(session || {}),
    code: routeCode,
    groupId: null,
    playerId: null,
    roundId: null,
  };
}
