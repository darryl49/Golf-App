import test from 'node:test';
import assert from 'node:assert/strict';
import {
  courseHandicap,
  playingHandicap,
  scrambleTeamHandicap,
  shotsOnHole,
  stablefordPoints,
} from '../server/scoring/handicap.js';

test('WHS Course Handicap uses slope, course rating and par', () => {
  // 12.4 * (132/113) + (71.5 - 72) = 14.484... → 14
  assert.equal(courseHandicap(12.4, 132, 71.5, 72), 14);
  // scratch off a hard course: 0 * slope + (74.6 - 72) = 2.6 → 3
  assert.equal(courseHandicap(0, 140, 74.6, 72), 3);
  // plus handicap
  assert.equal(courseHandicap(-2.0, 113, 72, 72), -2);
});

test('Playing Handicap applies the format allowance after Course Handicap', () => {
  assert.equal(playingHandicap(14, 95), 13);
  assert.equal(playingHandicap(14, 85), 12);
  assert.equal(playingHandicap(20, 85), 17);
});

test('shots received follow Stroke Index, including handicaps over 18', () => {
  assert.equal(shotsOnHole(0, 1), 0);
  assert.equal(shotsOnHole(17, 17), 1);
  assert.equal(shotsOnHole(17, 18), 0);
  assert.equal(shotsOnHole(18, 18), 1);
  assert.equal(shotsOnHole(20, 1), 2);
  assert.equal(shotsOnHole(20, 2), 2);
  assert.equal(shotsOnHole(20, 3), 1);
  assert.equal(shotsOnHole(36, 18), 2);
});

test('plus handicaps give shots back from Stroke Index 18', () => {
  assert.equal(shotsOnHole(-1, 18), -1);
  assert.equal(shotsOnHole(-1, 17), 0);
  assert.equal(shotsOnHole(-2, 18), -1);
  assert.equal(shotsOnHole(-2, 17), -1);
  assert.equal(shotsOnHole(-2, 16), 0);
  assert.equal(shotsOnHole(-18, 1), -1);
  assert.equal(shotsOnHole(-20, 18), -2);
  assert.equal(shotsOnHole(-20, 17), -2);
  assert.equal(shotsOnHole(-20, 16), -1);
});

test('Stableford points from net score', () => {
  assert.equal(stablefordPoints(2, 4), 4);
  assert.equal(stablefordPoints(3, 4), 3);
  assert.equal(stablefordPoints(4, 4), 2);
  assert.equal(stablefordPoints(5, 4), 1);
  assert.equal(stablefordPoints(6, 4), 0);
});

test('WHS scramble team allowances', () => {
  assert.equal(scrambleTeamHandicap([8, 12, 16, 20], [25, 20, 15, 10]), 9);
  // 8*0.25 + 12*0.20 + 16*0.15 + 20*0.10 = 2 + 2.4 + 2.4 + 2 = 8.8 → 9
  assert.equal(scrambleTeamHandicap([10, 18], [35, 15]), 6);
  // 10*0.35 + 18*0.15 = 3.5 + 2.7 = 6.2 → 6
  assert.equal(scrambleTeamHandicap([9, 12, 21], [30, 20, 10]), 7);
});
