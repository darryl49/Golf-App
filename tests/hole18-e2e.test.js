import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createApp } from '../server/app.js';
import { openDatabase } from '../server/db.js';
import {
  createSocietyRound,
  listSocietyMembers,
} from '../server/societyService.js';
import { ensureWednesdayFiddle } from '../server/wednesdayFiddle.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const FORMATS = [
  { text: 'Pairs betterball Stableford, 4BBB, A&B vs C&D, 85% handicap', family: 'pairs_betterball', fullUi: true },
  { text: 'Fourball best 2 Stableford, 85% handicap, best two scores count', family: 'best_two', fullUi: false },
  { text: 'Singles Stableford, 95% handicap', family: 'stableford', fullUi: false },
  { text: '4-ball shambles, 85% handicap, 3 drives each, best 2 stableford count', family: 'shambles', fullUi: false },
  { text: 'Vegas pairs, A&B vs C&D, birdie flip, lowest total wins', family: 'vegas', fullUi: false },
];

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      resolve({ server, url: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

async function json(url, options) {
  const res = await fetch(url, options);
  const body = await res.json().catch(() => ({}));
  return { res, body };
}

async function ensureBuild() {
  await new Promise((resolve, reject) => {
    const child = spawn('npm', ['run', 'build'], { cwd: root, stdio: 'inherit' });
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error('build failed'))));
  });
}

async function goToHole(page, target) {
  for (let i = 0; i < 22; i += 1) {
    const heading = page.locator('.hole-line h1');
    await heading.waitFor({ timeout: 8000 });
    const current = Number(String(await heading.innerText()).replace(/\D/g, ''));
    if (current === target) return;
    if (current < target) await page.getByRole('button', { name: 'Next hole' }).click();
    else await page.getByRole('button', { name: 'Previous hole' }).click();
  }
  throw new Error(`Could not reach hole ${target}`);
}

async function enterHoleScores(page, family) {
  if (family === 'shambles') {
    const drive = page.locator('.drive-btn').first();
    if (await drive.count()) await drive.click();
  }
  const cards = page.locator('.player-card');
  const count = await cards.count();
  for (let i = 0; i < count; i += 1) {
    const plus = cards.nth(i).locator('.score-controls .pm-btn').last();
    if (await plus.count()) {
      await plus.click();
    }
  }
}

async function fillHolesApi(url, code, roundId, group, lastHole, family) {
  for (let hole = 1; hole <= lastHole; hole += 1) {
    const drivePlayerId = family === 'shambles' ? group.playerIds[(hole - 1) % group.playerIds.length] : null;
    const saved = await json(`${url}/api/events/${code}/scores`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roundId,
        groupId: group.id,
        hole,
        drivePlayerId,
        scores: group.playerIds.map((playerId) => ({
          playerId,
          gross: 5,
          driveUsed: drivePlayerId === playerId,
        })),
      }),
    });
    assert.equal(saved.res.status, 200, saved.body.error);
  }
}

test('mobile Scorecard can enter and amend every Hole 18 score', { timeout: 240000 }, async () => {
  await ensureBuild();
  const dbPath = path.join(os.tmpdir(), `foremat-hole18-e2e-${Date.now()}.db`);
  const db = openDatabase(dbPath);
  const app = createApp(db);
  const { server, url } = await listen(app);
  const browser = await chromium.launch({ headless: true });

  try {
    const society = ensureWednesdayFiddle(db);
    for (const format of FORMATS) {
      const members = listSocietyMembers(db, society.id).slice(0, 4);
      const created = createSocietyRound(db, society, {
        name: `E2E ${format.family}`,
        courseId: 'secret-valley',
        formatText: format.text,
        memberIds: members.map((member) => member.id),
        blackoutAfterHole: 15,
      });
      const headers = {
        'Content-Type': 'application/json',
        'x-organiser-token': created.organiserToken,
      };
      let event = await json(`${url}/api/events/${created.code}`, { headers });
      const group = event.body.groups[0];
      await json(`${url}/api/events/${created.code}/pairs`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          roundId: event.body.round.id,
          groupId: group.id,
          pair1: group.playerIds.slice(0, 2),
          inFourballPairs: true,
        }),
      });
      await json(`${url}/api/events/${created.code}/rounds/${event.body.round.id}/players/${group.playerIds[0]}/playing-handicap`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({ manualPlayingHandicap: 11, groupId: group.id }),
      });
      await json(`${url}/api/events/${created.code}/rounds/${event.body.round.id}/start`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ roundId: event.body.round.id }),
      });
      event = await json(`${url}/api/events/${created.code}?groupId=${group.id}`);
      if (!format.fullUi) {
        await fillHolesApi(url, created.code, event.body.round.id, event.body.groups[0], 17, format.family);
      }

      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      const pageErrors = [];
      const consoleErrors = [];
      const httpErrors = [];
      page.on('pageerror', (err) => pageErrors.push(String(err)));
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('response', (res) => {
        if (res.status() >= 400) httpErrors.push(`${res.status()} ${res.url()}`);
      });
      if (format.fullUi) {
        await page.route('**/api/events/**/scores', async (route) => {
          await new Promise((resolve) => setTimeout(resolve, 250));
          await route.continue();
        });
      }

      const player = event.body.players.find((item) => item.id === group.playerIds[0]);
      await page.goto(`${url}/e/${created.code}/join`, { waitUntil: 'networkidle' });
      await page.getByText(event.body.groups[0].name).click();
      await page.getByText(player.name, { exact: true }).click();
      await page.getByRole('button', { name: 'Go to the first tee' }).click();
      await page.getByRole('heading', { name: 'Hole 1' }).waitFor({ timeout: 10000 });

      const startHole = format.fullUi ? 1 : 18;
      for (let hole = startHole; hole <= 18; hole += 1) {
        await goToHole(page, hole);
        await enterHoleScores(page, format.family);
        await page.waitForTimeout(format.fullUi ? 400 : 250);
        const body = await page.locator('body').innerText();
        assert.equal(body.includes('This screen could not load'), false, body.slice(0, 400));
        assert.equal(body.includes('could not be loaded'), false, body.slice(0, 400));
        const scores = await page.locator('.player-card .score-symbol-num').allInnerTexts();
        assert.equal(scores.filter((value) => value !== '–' && value !== '-').length >= 4, true, `${format.family} hole ${hole} ${scores}`);
      }

      await goToHole(page, 18);
      await page.getByText(/Thru 18/).waitFor({ timeout: 20000 });
      const nextDisabled = await page.getByRole('button', { name: 'Next hole' }).isDisabled();
      assert.equal(nextDisabled, true);
      await page.getByRole('button', { name: 'Next hole' }).click({ force: true }).catch(() => {});
      assert.equal(await page.locator('.hole-line h1').innerText(), 'Hole 18');

      if (format.fullUi) {
        fs.mkdirSync('/opt/cursor/artifacts', { recursive: true });
        await page.screenshot({ path: '/opt/cursor/artifacts/hole-18-scored-mobile.png', fullPage: true });
      }

      const firstPlus = page.locator('.player-card').first().locator('.score-controls .pm-btn').last();
      const beforeAmend = await page.locator('.player-card').first().locator('.score-symbol-num').innerText();
      await firstPlus.click();
      await page.waitForTimeout(800);
      const afterAmend = await page.locator('.player-card').first().locator('.score-symbol-num').innerText();
      assert.notEqual(afterAmend, beforeAmend);

      assert.deepEqual(pageErrors, []);
      assert.deepEqual(httpErrors, []);
      assert.equal(consoleErrors.filter((line) => !/favicon|Download the React DevTools/i.test(line)).length, 0, consoleErrors.join('\n'));
      await page.close();
    }

    await json(`${url}/api/demo`, { method: 'POST' });
    const demo = await json(`${url}/api/events/PAR-482`);
    const demoGroup = demo.body.groups[2];
    const demoPlayer = demo.body.players.find((item) => item.id === demoGroup.playerIds[0]);
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(String(err)));
    await page.goto(`${url}/e/PAR-482/join`, { waitUntil: 'networkidle' });
    await page.getByText('Fourball 3').click();
    await page.getByText(demoPlayer.name, { exact: true }).click();
    await page.getByRole('button', { name: 'Go to the first tee' }).click();
    await goToHole(page, 18);
    await enterHoleScores(page, 'shambles');
    await page.waitForTimeout(400);
    const demoScores = await page.locator('.player-card .score-symbol-num').allInnerTexts();
    assert.equal(demoScores.filter((value) => value !== '–' && value !== '-').length >= 4, true, String(demoScores));
    assert.deepEqual(pageErrors, []);
    await page.close();
  } finally {
    await browser.close();
    server.close();
    db.close();
    fs.rmSync(dbPath, { force: true });
    fs.rmSync(`${dbPath}-wal`, { force: true });
    fs.rmSync(`${dbPath}-shm`, { force: true });
  }
});
