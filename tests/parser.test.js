import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFormat } from '../server/scoring/parser.js';

test('parses plain-English Shambles with par-3 all-count', () => {
  const format = parseFormat('4-ball shambles, 85% handicap, 3 drives each, best 2 stableford count, all 4 on par 3s');
  assert.equal(format.family, 'shambles');
  assert.equal(format.teamSize, 4);
  assert.equal(format.allowancePercent, 85);
  assert.equal(format.minDrives, 3);
  assert.equal(format.countBest, 2);
  assert.equal(format.par3AllCount, true);
  assert.equal(format.requiresDrive, true);
  assert.match(format.summary, /Best 2/);
});

test('parses Vegas Pairs, Waltz, Yellow Ball, Multiplier, Sixes and Medal', () => {
  const vegas = parseFormat('Vegas pairs, A&B vs C&D, birdie flip, lowest total wins');
  assert.equal(vegas.family, 'vegas');
  assert.equal(vegas.vegasFlip, true);
  assert.equal(vegas.lowestWins, true);

  const waltz = parseFormat('Waltz cha-cha-cha 3-2-1, 4-ball Stableford');
  assert.equal(waltz.family, 'waltz');
  assert.deepEqual(waltz.waltzPattern, [3, 2, 1]);

  const yellow = parseFormat('Yellow ball, rotating player counts double');
  assert.equal(yellow.family, 'yellow_ball');

  const multiplier = parseFormat('Multiplier, multiply best 2 Stableford scores');
  assert.equal(multiplier.family, 'multiplier');

  const sixes = parseFormat('6-6-6 sixes, rotating pairs every 6 holes');
  assert.equal(sixes.family, 'sixes');

  const medal = parseFormat('Strokeplay medal, 95% handicap');
  assert.equal(medal.family, 'strokeplay');
  assert.equal(medal.lowestWins, true);
  assert.equal(medal.competition, 'singles');
});

test('parses Texas Scramble allowances and 2-ball teams', () => {
  const four = parseFormat('Texas scramble 4-ball, 25/20/15/10 team handicap, 3 drives each');
  assert.equal(four.family, 'scramble');
  assert.deepEqual(four.scrambleAllowances, [25, 20, 15, 10]);
  assert.equal(four.minDrives, 3);

  const two = parseFormat('Texas scramble 2-ball, 35/15');
  assert.equal(two.competition, 'pairs');
  assert.deepEqual(two.scrambleAllowances, [35, 15]);
});

test('parses singles and fourball Stableford defaults', () => {
  const singles = parseFormat('Singles Stableford, 95% handicap');
  assert.equal(singles.competition, 'singles');
  assert.equal(singles.allowancePercent, 95);

  const better = parseFormat('Fourball betterball Stableford, 85% handicap, best 1 counts');
  assert.equal(better.competition, 'team');
  assert.equal(better.countBest, 1);
});

test('parses Pairs betterball Stableford and Fourball best 2 Stableford', () => {
  for (const text of [
    'pairs betterball stableford',
    '4bbb',
    'betterball pairs',
    'Pairs betterball Stableford, 4BBB, A&B vs C&D, 85% handicap',
  ]) {
    const format = parseFormat(text);
    assert.equal(format.family, 'pairs_betterball');
    assert.equal(format.name, 'Pairs betterball Stableford');
    assert.equal(format.competition, 'pairs');
    assert.equal(format.countBest, 1);
    assert.equal(format.allowancePercent, 85);
    assert.equal(format.minDrives, 0);
    assert.equal(format.requiresDrive, false);
    assert.match(format.summary, /better Stableford score counts/i);
  }

  for (const text of [
    'best 2 of 4 stableford',
    'fourball best two stableford',
    'team of 4 best 2',
    'Fourball best 2 Stableford, 85% handicap, best two scores count',
  ]) {
    const format = parseFormat(text);
    assert.equal(format.family, 'best_two');
    assert.equal(format.name, 'Fourball best 2 Stableford');
    assert.equal(format.competition, 'team');
    assert.equal(format.countBest, 2);
    assert.equal(format.allowancePercent, 85);
    assert.equal(format.minDrives, 0);
    assert.equal(format.requiresDrive, false);
    assert.match(format.summary, /best two Stableford scores count/i);
    assert.doesNotMatch(format.summary, /drive/i);
  }

  const custom = parseFormat('pairs betterball stableford, 75% handicap');
  assert.equal(custom.allowancePercent, 75);

  const par3 = parseFormat('fourball best two stableford, all 4 on par 3s');
  assert.equal(par3.family, 'best_two');
  assert.equal(par3.par3AllCount, true);
  assert.match(par3.summary, /par 3/);
});
