import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.js';
import { openDatabase } from '../server/db.js';
import {
  addSocietyMember,
  createSociety,
  createSocietyRound,
  listSocietyMembers,
} from '../server/societyService.js';
import {
  filterByName,
  substituteCandidates,
  waitingRosterMembers,
} from '../client/src/rosterFilter.js';

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, url: `http://127.0.0.1:${port}` });
    });
  });
}

async function withServer(fn) {
  const dbPath = path.join(os.tmpdir(), `foremat-roster-${Date.now()}-${Math.random()}.db`);
  const db = openDatabase(dbPath);
  const app = createApp(db);
  const { server, url } = await listen(app);
  try {
    await fn({ db, url });
  } finally {
    server.close();
    db.close();
    fs.rmSync(dbPath, { force: true });
    fs.rmSync(`${dbPath}-wal`, { force: true });
    fs.rmSync(`${dbPath}-shm`, { force: true });
  }
}

async function json(url, options) {
  const res = await fetch(url, options);
  const body = await res.json().catch(() => ({}));
  return { res, body };
}

function organiserHeaders(token) {
  return {
    'Content-Type': 'application/json',
    'x-organiser-token': token,
  };
}

const SOCIETY_NAMES = [
  'Alistair Crowe', 'Ben Hargreaves', 'Callum Reid', 'Dylan Moss',
  'Ewan Fraser', 'Finlay Grant', 'George Patel', 'Hamish Boyd',
  'Iain McLeod', 'James Whitaker', 'Kieran Walsh', 'Liam O\'Connor',
  'Morgan Ellis', 'Niall Byrne', 'Owen Pritchard', 'Priya Shah',
  'Rory Campbell', 'Stuart Lang', 'Tom Ellison', 'Will Hart',
  'Adam Brooks', 'Barry Quinn', 'Colin Magee', 'Declan Shaw',
  'Elliot Nash', 'Fraser Dunn', 'Gavin Holt', 'Harry Keane',
  'Ian Porter', 'Jack Reilly', 'Karl Jensen', 'Lewis Grant',
  'Mark Ellis', 'Neil Harper', 'Oscar Flynn', 'Paul Brennan',
  'Quentin Shaw', 'Ross Miller', 'Sean Duffy', 'Tony Walsh',
  'Ulrich Stein', 'Victor Lang', 'Wayne Cole', 'Xavier Dunn',
  'Yuri Petrov', 'Zane Murphy', 'Aaron Blake', 'Brian Cox',
  'Chris Nolan', 'David Kerr', 'Edward Shaw',
];

test('roster search sorts alphabetically and narrows a 51-member Society by name', () => {
  assert.equal(SOCIETY_NAMES.length, 51);
  const members = SOCIETY_NAMES.map((name, index) => ({
    memberId: `mem_${index}`,
    playerId: index < 16 ? `pl_${index}` : null,
    name,
    handicapIndex: 6 + (index % 18),
  }));
  const waiting = waitingRosterMembers(members);
  assert.equal(waiting.length, 35);
  assert.deepEqual(waiting.map((member) => member.name), [...waiting.map((member) => member.name)].sort((a, b) => a.localeCompare(b, 'en-GB')));

  const aaron = filterByName(waiting, 'aar');
  assert.equal(aaron.length, 1);
  assert.equal(aaron[0].name, 'Aaron Blake');
  assert.equal(typeof aaron[0].handicapIndex, 'number');

  const sha = filterByName(waiting, 'sha');
  assert.ok(sha.length >= 2);
  assert.equal(sha.every((member) => member.name.toLowerCase().includes('sha')), true);
});

test('substitute search finds a Society roster member for a Sunday dropout', () => {
  const unassignedPlayers = [
    { id: 'pl_guest', name: 'Guest Player', handicapIndex: 14, isGhost: false },
  ];
  const unassignedMembers = SOCIETY_NAMES.slice(16).map((name, index) => ({
    memberId: `mem_${index}`,
    playerId: null,
    name,
    handicapIndex: 8 + (index % 12),
  }));

  const idle = substituteCandidates({
    unassignedPlayers,
    unassignedMembers,
    excludePlayerId: 'pl_out',
    query: '',
  });
  assert.equal(idle.some((item) => item.name === 'Guest Player'), true);
  assert.equal(idle.some((item) => item.kind === 'member'), true);

  const matches = substituteCandidates({
    unassignedPlayers,
    unassignedMembers,
    excludePlayerId: 'pl_out',
    query: 'aar',
  });
  assert.equal(matches.length, 1);
  assert.equal(matches[0].name, 'Aaron Blake');
  assert.equal(matches[0].kind, 'member');
  assert.equal(matches[0].handicapIndex != null, true);
});

test('51-member Society keeps non-playing roster available and can substitute a dropout', async () => {
  await withServer(async ({ db, url }) => {
    const society = createSociety(db, { name: 'Large Society', pin: '1357' }).society;
    const members = SOCIETY_NAMES.map((name, index) => addSocietyMember(db, society, {
      name,
      handicapIndex: 5 + (index % 20),
    }));
    assert.equal(listSocietyMembers(db, society.id).length, 51);

    const playing = members.slice(0, 16);
    const created = createSocietyRound(db, society, {
      name: 'Sunday fourballs',
      formatText: 'Fourball best 2 Stableford, 85% handicap, best two scores count',
      memberIds: playing.map((member) => member.id),
    });

    const event = await json(`${url}/api/events/${created.code}`, {
      headers: organiserHeaders(created.organiserToken),
    });
    const waiting = waitingRosterMembers(event.body.unassignedMembers);
    assert.equal(event.body.players.length, 16);
    assert.equal(waiting.length, 35);
    assert.equal(waiting.every((member) => member.handicapIndex != null), true);
    assert.deepEqual(waiting.map((member) => member.name), [...waiting.map((member) => member.name)].sort((a, b) => a.localeCompare(b, 'en-GB', { sensitivity: 'base' })));

    const aaron = filterByName(waiting, 'aar');
    assert.equal(aaron.length, 1);
    assert.equal(aaron[0].name, 'Aaron Blake');

    const group = event.body.groups[0];
    const dropout = event.body.players.find((player) => player.id === group.playerIds[0]);
    const replacement = aaron[0];
    const substituted = await json(`${url}/api/events/${created.code}/fourballs`, {
      method: 'POST',
      headers: organiserHeaders(created.organiserToken),
      body: JSON.stringify({
        action: 'substitute',
        roundId: created.roundId,
        groupId: group.id,
        playerId: dropout.id,
        replacementMemberId: replacement.memberId,
      }),
    });
    assert.equal(substituted.res.status, 200);
    const updatedGroup = substituted.body.groups.find((item) => item.id === group.id);
    const incoming = substituted.body.players.find((player) => player.societyMemberId === replacement.memberId);
    assert.ok(incoming);
    assert.equal(updatedGroup.playerIds.includes(incoming.id), true);
    assert.equal(updatedGroup.playerIds.includes(dropout.id), false);
    assert.equal(listSocietyMembers(db, society.id).length, 51);
    assert.equal(substituted.body.roster.some((member) => member.memberId === replacement.memberId && member.assignedGroupId), true);
    assert.equal(waitingRosterMembers(substituted.body.unassignedMembers).length, 34);
  });
});
