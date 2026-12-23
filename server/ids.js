import crypto from 'node:crypto';

export function id(prefix = '') {
  return `${prefix}${crypto.randomBytes(6).toString('hex')}`;
}

export function joinCode() {
  const n = 100 + Math.floor(Math.random() * 900);
  return `PAR-${n}`;
}

export function organiserPin() {
  return String(1000 + Math.floor(Math.random() * 9000));
}

export function token() {
  return crypto.randomBytes(16).toString('hex');
}
