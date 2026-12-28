import { mergeUnlocksIntoSession, persistSessionUnlocks } from './unlockStore.js';

const SESSION_KEY = 'foremat.session';

export function loadSession() {
  try {
    const stored = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    return mergeUnlocksIntoSession(stored);
  } catch {
    return mergeUnlocksIntoSession(null);
  }
}

export function saveSession(session) {
  persistSessionUnlocks(session);
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export function clearSession() {
  localStorage.removeItem(SESSION_KEY);
}

async function request(path, options = {}) {
  const session = loadSession();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  const societyCall = String(path).startsWith('/api/societies');
  const token = societyCall
    ? (session?.societyAdminToken || session?.organiserToken)
    : session?.organiserToken;
  if (token) headers['x-organiser-token'] = token;
  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(data.error || 'Request failed');
    error.needsConfirm = Boolean(data.needsConfirm);
    error.scoreCount = data.scoreCount || 0;
    throw error;
  }
  return data;
}

export const api = {
  health: () => request('/api/health'),
  courses: () => request('/api/courses'),
  course: (courseId) => request(`/api/courses/${courseId}`),
  quickFormats: () => request('/api/formats/quick'),
  parseFormat: (text, overrides = {}) => request('/api/formats/parse', { method: 'POST', body: JSON.stringify({ text, ...overrides }) }),
  demo: () => request('/api/demo', { method: 'POST' }),
  createEvent: (body) => request('/api/events', { method: 'POST', body: JSON.stringify(body) }),
  unlockOrganiser: (code, pin) => request(`/api/events/${code}/organiser`, { method: 'POST', body: JSON.stringify({ pin }) }),
  event: (code, { roundId, groupId } = {}) => {
    const params = new URLSearchParams();
    if (roundId) params.set('roundId', roundId);
    if (groupId) params.set('groupId', groupId);
    const q = params.toString();
    return request(`/api/events/${code}${q ? `?${q}` : ''}`);
  },
  leaderboard: (code, roundId) => request(`/api/events/${code}/leaderboard${roundId ? `?roundId=${roundId}` : ''}`),
  handicaps: (code, roundId) => request(`/api/events/${code}/handicaps${roundId ? `?roundId=${roundId}` : ''}`),
  saveScores: (code, body) => request(`/api/events/${code}/scores`, { method: 'POST', body: JSON.stringify(body) }),
  applyFormat: (code, body) => request(`/api/events/${code}/format`, { method: 'PUT', body: JSON.stringify(body) }),
  savePreset: (code, body) => request(`/api/events/${code}/presets`, { method: 'POST', body: JSON.stringify(body) }),
  setup: (code, body) => request(`/api/events/${code}/setup`, { method: 'PUT', body: JSON.stringify(body) }),
  updateRoundTee: (code, roundId, body) => request(`/api/events/${code}/rounds/${roundId}/tee`, { method: 'PUT', body: JSON.stringify(body) }),
  updatePlayerTee: (code, roundId, playerId, body) => request(`/api/events/${code}/rounds/${roundId}/players/${playerId}/tee`, { method: 'PUT', body: JSON.stringify(body) }),
  addPlayer: (code, body) => request(`/api/events/${code}/players`, { method: 'POST', body: JSON.stringify(body) }),
  updatePlayer: (code, playerId, body) => request(`/api/events/${code}/players/${playerId}`, { method: 'PUT', body: JSON.stringify(body) }),
  updatePlayerHandicap: (code, playerId, body) => request(`/api/events/${code}/players/${playerId}/handicap`, { method: 'PUT', body: JSON.stringify(body) }),
  updatePlayingHandicap: (code, roundId, playerId, body) => request(`/api/events/${code}/rounds/${roundId}/players/${playerId}/playing-handicap`, { method: 'PUT', body: JSON.stringify(body) }),
  autoGroups: (code, roundId) => request(`/api/events/${code}/groups/auto`, { method: 'POST', body: JSON.stringify({ roundId }) }),
  saveGroups: (code, body) => request(`/api/events/${code}/groups`, { method: 'PUT', body: JSON.stringify(body) }),
  pairs: (code, body) => request(`/api/events/${code}/pairs`, { method: 'POST', body: JSON.stringify(body) }),
  fourballs: async (code, body) => {
    const session = loadSession();
    const headers = { 'Content-Type': 'application/json' };
    if (session?.organiserToken) headers['x-organiser-token'] = session.organiserToken;
    const res = await fetch(`/api/events/${code}/fourballs`, { method: 'POST', headers, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const error = new Error(data.error || 'Request failed');
      error.needsConfirm = Boolean(data.needsConfirm);
      error.scoreCount = data.scoreCount || 0;
      throw error;
    }
    return data;
  },
  startRound: (code, roundId, body = {}) => request(`/api/events/${code}/rounds/${roundId}/start`, { method: 'POST', body: JSON.stringify({ roundId, ...body }) }),
  reveal: (code, pin) => request(`/api/events/${code}/reveal`, { method: 'POST', body: JSON.stringify({ pin }) }),
  addRound: (code, body) => request(`/api/events/${code}/rounds`, { method: 'POST', body: JSON.stringify(body) }),
  saveCourse: (body) => request('/api/courses', { method: 'POST', body: JSON.stringify(body) }),
  lookupJoin: (code) => request(`/api/join/${code}`),
  demoSociety: () => request('/api/demo-society'),
  wednesdayFiddle: () => request('/api/wednesday-fiddle'),
  createSociety: (body) => request('/api/societies', { method: 'POST', body: JSON.stringify(body) }),
  unlockSociety: (code, pin) => request(`/api/societies/${code}/admin`, { method: 'POST', body: JSON.stringify({ pin }) }),
  society: (code, year) => request(`/api/societies/${code}${year ? `?year=${year}` : ''}`),
  season: (code, year) => request(`/api/societies/${code}/season${year ? `?year=${year}` : ''}`),
  addMember: (code, body) => request(`/api/societies/${code}/members`, { method: 'POST', body: JSON.stringify(body) }),
  updateMember: (code, memberId, body) => request(`/api/societies/${code}/members/${memberId}`, { method: 'PUT', body: JSON.stringify(body) }),
  removeMember: (code, memberId) => request(`/api/societies/${code}/members/${memberId}`, { method: 'DELETE' }),
  startSocietyRound: (code, body) => request(`/api/societies/${code}/rounds`, { method: 'POST', body: JSON.stringify(body) }),
};
