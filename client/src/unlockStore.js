const UNLOCK_KEY = 'foremat.unlock';

function readStore() {
  try {
    return JSON.parse(sessionStorage.getItem(UNLOCK_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

function writeStore(next) {
  sessionStorage.setItem(UNLOCK_KEY, JSON.stringify(next));
}

function codeKey(code) {
  return String(code || '').trim().toUpperCase();
}

export function loadUnlocks() {
  return readStore();
}

export function rememberOrganiserUnlock(code, { token, pin } = {}) {
  const key = codeKey(code);
  if (!key) return;
  const store = readStore();
  store.organiser = store.organiser || {};
  store.organiser[key] = {
    ...(store.organiser[key] || {}),
    ...(token ? { token } : {}),
    ...(pin ? { pin: String(pin) } : {}),
  };
  writeStore(store);
}

export function rememberSocietyUnlock(code, { token, pin } = {}) {
  const key = codeKey(code);
  if (!key) return;
  const store = readStore();
  store.society = store.society || {};
  store.society[key] = {
    ...(store.society[key] || {}),
    ...(token ? { token } : {}),
    ...(pin ? { pin: String(pin) } : {}),
  };
  writeStore(store);
}

export function organiserUnlockFor(code) {
  return readStore().organiser?.[codeKey(code)] || null;
}

export function societyUnlockFor(code) {
  return readStore().society?.[codeKey(code)] || null;
}

export function mergeUnlocksIntoSession(session) {
  const next = { ...(session || {}) };
  const store = readStore();
  const eventCode = codeKey(next.code);
  const societyCode = codeKey(next.societyCode);

  if (eventCode && store.organiser?.[eventCode]?.token && !next.organiserToken) {
    next.organiserToken = store.organiser[eventCode].token;
  }
  if (eventCode && store.organiser?.[eventCode]?.pin && !next.demoPin) {
    next.demoPin = store.organiser[eventCode].pin;
  }
  if (societyCode && store.society?.[societyCode]?.token && !next.societyAdminToken) {
    next.societyAdminToken = store.society[societyCode].token;
  }
  if (societyCode && store.society?.[societyCode]?.pin && !next.demoSocietyPin) {
    next.demoSocietyPin = store.society[societyCode].pin;
  }
  return next;
}

export function persistSessionUnlocks(session) {
  if (!session) return;
  if (session.code && session.organiserToken) {
    rememberOrganiserUnlock(session.code, { token: session.organiserToken, pin: session.demoPin });
  }
  if (session.societyCode && session.societyAdminToken) {
    rememberSocietyUnlock(session.societyCode, { token: session.societyAdminToken, pin: session.demoSocietyPin });
  }
}
