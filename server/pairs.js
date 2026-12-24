import { matchPlayMatchStatus } from './sideComp.js';

export function uniqueIds(ids) {
  const seen = new Set();
  const next = [];
  for (const id of ids || []) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    next.push(id);
  }
  return next;
}

export function defaultPairs(playerIds = []) {
  const ids = uniqueIds(playerIds);
  return {
    pair1: ids.slice(0, 2),
    pair2: ids.slice(2, 4),
  };
}

export function canSelectPairs(playerIds = []) {
  return uniqueIds(playerIds).length >= 3;
}

export function normalizePairs(playerIds = [], pair1 = [], pair2 = []) {
  const ids = uniqueIds(playerIds);
  const allowed = new Set(ids);
  let nextPair1 = uniqueIds(pair1).filter((id) => allowed.has(id)).slice(0, 2);
  let nextPair2 = uniqueIds(pair2).filter((id) => allowed.has(id) && !nextPair1.includes(id)).slice(0, 2);

  if (nextPair1.length < 2 || (ids.length >= 4 && nextPair2.length < 2) || (ids.length === 3 && nextPair2.length < 1)) {
    const fallback = defaultPairs(ids);
    if (nextPair1.length < 2) nextPair1 = fallback.pair1;
    const remaining = ids.filter((id) => !nextPair1.includes(id));
    nextPair2 = remaining.slice(0, 2);
  } else {
    const remaining = ids.filter((id) => !nextPair1.includes(id) && !nextPair2.includes(id));
    nextPair2 = [...nextPair2, ...remaining].slice(0, 2);
  }

  return { pair1: nextPair1, pair2: nextPair2 };
}

export function pairsFromPair1(playerIds = [], pair1Ids = []) {
  const ids = uniqueIds(playerIds);
  const pair1 = uniqueIds(pair1Ids).filter((id) => ids.includes(id)).slice(0, 2);
  if (pair1.length !== 2) {
    throw new Error('Pick two players for Pair 1.');
  }
  return {
    pair1,
    pair2: ids.filter((id) => !pair1.includes(id)).slice(0, 2),
  };
}

export function orderFromPairs(playerIds = [], pair1 = [], pair2 = []) {
  const ids = uniqueIds(playerIds);
  const normalized = normalizePairs(ids, pair1, pair2);
  const used = new Set([...normalized.pair1, ...normalized.pair2]);
  return [...normalized.pair1, ...normalized.pair2, ...ids.filter((id) => !used.has(id))];
}

export function swapPairs(playerIds = [], pair1 = [], pair2 = []) {
  const normalized = normalizePairs(playerIds, pair1, pair2);
  return { pair1: normalized.pair2, pair2: normalized.pair1 };
}

export function movePlayerToPair(playerIds = [], pair1 = [], pair2 = [], playerId, targetPair) {
  const ids = uniqueIds(playerIds);
  if (!ids.includes(playerId)) {
    throw new Error('That player is not in this fourball.');
  }
  const normalized = normalizePairs(ids, pair1, pair2);
  const target = Number(targetPair) === 2 ? 2 : 1;
  const currentPair = normalized.pair1.includes(playerId) ? 1 : 2;
  if (currentPair === target) return normalized;

  const from = currentPair === 1 ? [...normalized.pair1] : [...normalized.pair2];
  const to = target === 1 ? [...normalized.pair1] : [...normalized.pair2];
  const swapWith = to[to.length - 1];
  const nextFrom = from.map((id) => (id === playerId ? swapWith : id)).filter(Boolean);
  const nextTo = to.map((id) => (id === swapWith ? playerId : id));
  if (!nextTo.includes(playerId)) nextTo.push(playerId);

  return target === 1
    ? normalizePairs(ids, nextTo, nextFrom)
    : normalizePairs(ids, nextFrom, nextTo);
}

export function matchPlayStatus(pair1Wins, pair2Wins, extras = {}) {
  if (extras && (extras.holesPlayed != null || extras.clinched || extras.totalHoles != null)) {
    return matchPlayMatchStatus({
      pair1Wins,
      pair2Wins,
      holesPlayed: extras.holesPlayed,
      totalHoles: extras.totalHoles ?? 18,
      clinched: extras.clinched,
    });
  }
  const diff = Number(pair1Wins || 0) - Number(pair2Wins || 0);
  if (!diff) return 'All square';
  if (diff > 0) return `Pair 1 · ${diff} up`;
  return `Pair 2 · ${Math.abs(diff)} up`;
}

export function pairLabel(players, pairIds) {
  const names = (pairIds || [])
    .map((id) => players.find((player) => player.id === id)?.name)
    .filter(Boolean);
  if (names.length >= 2) return `${names[0]} and ${names[1]}`;
  return names[0] || 'Pair';
}
