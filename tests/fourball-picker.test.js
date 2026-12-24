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
} from '../server/societyService.js';
import {
  assignBodyFromCandidate,
  emptySlotLabel,
  slotPickerCandidates,
} from '../client/src/fourballPicker.js';

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, url: `http://127.0.0.1:${port}` });
    });
  });
}

async function withServer(fn) {
  const dbPath = path.join(os.tmpdir(), `foremat-picker-${Date.now()}-${Math.random()}.db`);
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

test('slot picker lists unassigned round players and Society roster members', () => {
  const candidates = slotPickerCandidates({
    unassignedPlayers: [
      { id: 'pl_guest', name: 'Guest Player', handicapIndex: 14, isGhost: false },
    ],
    unassignedMembers: [
      { memberId: 'mem_wait', playerId: null, name: 'Barry Quinn', handicapIndex: 18 },
      { memberId: 'mem_in', playerId: 'pl_in', name: 'Already Playing', handicapIndex: 9 },
    ],
  });
  assert.equal(candidates.some((item) => item.name === 'Guest Player' && item.kind === 'player'), true);
  assert.equal(candidates.some((item) => item.name === 'Barry Quinn' && item.kind === 'member'), true);
  assert.equal(candidates.some((item) => item.name === 'Already Playing'), false);

  const searched = slotPickerCandidates({
    unassignedPlayers: [
      { id: 'pl_guest', name: 'Guest Player', handicapIndex: 14, isGhost: false },
    ],
    unassignedMembers: [
      { memberId: 'mem_wait', playerId: null, name: 'Barry Quinn', handicapIndex: 18 },
    ],
    query: 'bar',
  });
  assert.equal(searched.length, 1);
  assert.equal(searched[0].name, 'Barry Quinn');
  assert.equal(emptySlotLabel({ label: 'A' }, true), 'A · Empty slot');
});

test('assign body uses playerId for round players and memberId for roster members', () => {
  assert.deepEqual(
    assignBodyFromCandidate({ kind: 'player', id: 'pl_1', name: 'Pat' }, 'grp_1', 0),
    { action: 'assign', groupId: 'grp_1', slot: 0, playerId: 'pl_1', memberId: undefined },
  );
  assert.deepEqual(
    assignBodyFromCandidate({ kind: 'member', id: 'mem_1', memberId: 'mem_1', name: 'Barry' }, 'grp_2', 1),
    { action: 'assign', groupId: 'grp_2', slot: 1, playerId: undefined, memberId: 'mem_1' },
  );
});

test('organiser can add a fourball and assign an unassigned player and a Society roster member', async () => {
  await withServer(async ({ db, url }) => {
    const society = createSociety(db, { name: 'Picker Society', pin: '1357' }).society;
    const members = [
      addSocietyMember(db, society, { name: 'Alistair Crowe', handicapIndex: 8.4 }),
      addSocietyMember(db, society, { name: 'Ben Hargreaves', handicapIndex: 12.1 }),
      addSocietyMember(db, society, { name: 'Callum Reid', handicapIndex: 16.7 }),
      addSocietyMember(db, society, { name: 'Dylan Moss', handicapIndex: 21.3 }),
      addSocietyMember(db, society, { name: 'Ewan Fraser', handicapIndex: 6.2 }),
    ];
    const created = createSocietyRound(db, society, {
      name: 'Picker day',
      courseId: 'secret-valley',
      teeId: 'yellow-men',
      formatText: 'Fourball best 2 Stableford, 85% handicap, best two scores count',
      memberIds: members.slice(0, 4).map((member) => member.id),
    });
    const headers = organiserHeaders(created.organiserToken);

    const before = await json(`${url}/api/events/${created.code}`, { headers });
    const sittingOut = before.body.unassignedMembers.find((member) => member.memberId === members[4].id);
    assert.ok(sittingOut);
    assert.equal(sittingOut.playerId, null);

    const added = await json(`${url}/api/events/${created.code}/fourballs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ action: 'add-group', roundId: created.roundId }),
    });
    assert.equal(added.res.status, 200);
    assert.equal(added.body.groups.length, 2);
    const newGroup = added.body.groups[1];
    assert.equal(newGroup.playerIds.length, 0);
    assert.equal(newGroup.slots.filter((slot) => !slot.playerId).length, 4);

    const dropped = added.body.players.find((player) => player.name === 'Alistair Crowe');
    const afterDrop = await json(`${url}/api/events/${created.code}/fourballs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'drop',
        roundId: created.roundId,
        groupId: added.body.groups[0].id,
        playerId: dropped.id,
      }),
    });
    assert.equal(afterDrop.body.unassignedPlayers.some((player) => player.id === dropped.id), true);

    const placedUnassigned = await json(`${url}/api/events/${created.code}/fourballs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'assign',
        roundId: created.roundId,
        groupId: newGroup.id,
        slot: 0,
        playerId: dropped.id,
      }),
    });
    const placedPlayer = placedUnassigned.body.players.find((player) => player.id === dropped.id);
    const filledGroup = placedUnassigned.body.groups.find((group) => group.id === newGroup.id);
    assert.equal(filledGroup.playerIds.includes(dropped.id), true);
    assert.equal(filledGroup.slots[0].playerId, dropped.id);
    assert.equal(typeof placedPlayer.courseHandicap, 'number');
    assert.equal(typeof placedPlayer.playingHandicap, 'number');
    assert.equal(placedPlayer.playingHandicap, Math.round(placedPlayer.courseHandicap * 0.85));

    const placedRoster = await json(`${url}/api/events/${created.code}/fourballs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'assign',
        roundId: created.roundId,
        groupId: newGroup.id,
        slot: 1,
        memberId: members[4].id,
      }),
    });
    const rosterPlayer = placedRoster.body.players.find((player) => player.societyMemberId === members[4].id);
    const rosterGroup = placedRoster.body.groups.find((group) => group.id === newGroup.id);
    assert.ok(rosterPlayer);
    assert.equal(rosterGroup.playerIds.includes(rosterPlayer.id), true);
    assert.equal(typeof rosterPlayer.courseHandicap, 'number');
    assert.equal(typeof rosterPlayer.playingHandicap, 'number');
    assert.equal(placedRoster.body.unassignedMembers.some((member) => member.memberId === members[4].id), false);
  });
});
