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
import { ensureWednesdayFiddle, WEDNESDAY_FIDDLE_PIN } from '../server/wednesdayFiddle.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CYPRUS_NAMES = [
  'Secret Valley Golf Club',
  'Elea Estate Golf Club',
  'Aphrodite Hills Golf',
  'Minthis Golf Club (Minthis Hills)',
];

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      resolve({ server, url: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

async function ensureBuild() {
  await new Promise((resolve, reject) => {
    const child = spawn('npm', ['run', 'build'], { cwd: root, stdio: 'inherit' });
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error('build failed'))));
  });
}

async function courseNames(page) {
  return page.locator('.course-picker .course-option strong').allInnerTexts();
}

test('Wednesday Fiddle round setup is a single pass with Cyprus courses only', { timeout: 180000 }, async () => {
  await ensureBuild();
  const dbPath = path.join(os.tmpdir(), `foremat-organiser-e2e-${Date.now()}.db`);
  const db = openDatabase(dbPath);
  const app = createApp(db);
  const { server, url } = await listen(app);
  const browser = await chromium.launch({ headless: true });
  const artifacts = '/opt/cursor/artifacts';
  fs.mkdirSync(artifacts, { recursive: true });

  try {
    ensureWednesdayFiddle(db);
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(String(err)));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto(url, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Open The Wednesday Fiddle' }).click();
    await page.getByRole('link', { name: 'Society admin' }).click();
    await page.getByPlaceholder('PIN').fill(WEDNESDAY_FIDDLE_PIN);
    await page.getByRole('button', { name: 'Unlock' }).click();
    await page.getByRole('button', { name: 'Start a society round' }).click();

    await page.getByRole('heading', { name: 'Who is playing' }).waitFor();
    const societyCourses = await courseNames(page);
    assert.deepEqual(societyCourses, CYPRUS_NAMES);
    assert.equal(await page.getByPlaceholder('Search Minthis, Paphos or a club name').count(), 0);
    assert.equal(await page.getByText('The Belfry').count(), 0);
    await page.screenshot({ path: path.join(artifacts, 'society-new-round-cyprus-mobile.png'), fullPage: true });

    await page.getByRole('button', { name: /Elea Estate Golf Club/ }).click();
    await page.getByRole('button', { name: /Fourball Shambles/ }).click();
    await page.getByRole('button', { name: '80%' }).click();
    await page.locator('label.field', { hasText: 'Closing-holes blackout' }).locator('select').selectOption('14');
    await page.getByPlaceholder('Thursday society').fill('Wednesday single pass');
    await page.getByRole('button', { name: 'Set up the round' }).click();

    await page.getByRole('heading', { name: 'Organiser' }).waitFor();
    await page.getByText('Round settings').waitFor();
    assert.equal(await page.getByPlaceholder('PIN').count(), 0);
    const organiserCourses = await courseNames(page);
    assert.deepEqual(organiserCourses, CYPRUS_NAMES);
    assert.equal(await page.locator('.course-option.selected strong').innerText(), 'Elea Estate Golf Club');
    assert.equal(await page.locator('label.field', { hasText: 'Closing-holes blackout' }).locator('select').inputValue(), '14');
    assert.equal(await page.getByLabel('Handicap allowance percent').inputValue(), '80');
    await page.screenshot({ path: path.join(artifacts, 'organiser-cyprus-setup-mobile.png'), fullPage: true });

    await page.getByRole('button', { name: '90%' }).click();
    await page.waitForTimeout(4200);
    assert.equal(await page.getByLabel('Handicap allowance percent').inputValue(), '90');
    assert.equal(await page.locator('.course-option.selected strong').innerText(), 'Elea Estate Golf Club');

    await page.getByRole('button', { name: /Save and start the round|Start the round/ }).click();
    await page.getByText('Live · amend fourballs if someone drops out.').waitFor();

    const code = (await page.getByText(/Join code /).innerText()).replace('Join code ', '').split(' · ')[0].trim();
    const event = await fetch(`${url}/api/events/${code}`).then((r) => r.json());
    assert.equal(event.round.status, 'live');
    assert.equal(event.course.id, 'elea-estate');
    assert.equal(event.round.format.family, 'shambles');
    assert.equal(event.round.format.allowancePercent, 90);
    assert.equal(event.event.blackoutAfterHole, 14);

    await page.getByRole('link', { name: 'Season standings' }).click();
    await page.getByRole('link', { name: 'Society admin', exact: true }).click();
    assert.equal(await page.getByPlaceholder('PIN').count(), 0);
    await page.getByRole('heading', { name: 'Society admin' }).waitFor();

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${url}/start`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Continue' }).click();
    const homeCourses = await courseNames(page);
    assert.deepEqual(homeCourses, CYPRUS_NAMES);

    assert.deepEqual(errors, []);
    await context.close();
  } finally {
    await browser.close();
    server.close();
    db.close();
    fs.rmSync(dbPath, { force: true });
    fs.rmSync(`${dbPath}-wal`, { force: true });
    fs.rmSync(`${dbPath}-shm`, { force: true });
  }
});
