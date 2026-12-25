import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const base = `http://127.0.0.1:${process.env.CHESS_E2E_PORT || 4188}`;
const shotDir = path.resolve(import.meta.dirname, '..', 'screenshots');
fs.mkdirSync(shotDir, { recursive: true });

const browser = await chromium.launch({ headless: true });
const desktop = await browser.newContext({
  viewport: { width: 1440, height: 1050 },
  deviceScaleFactor: 1,
});
const page = await desktop.newPage();
const errors = [];
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text());
});
page.on('pageerror', (error) => errors.push(error.message));

await page.goto(base, { waitUntil: 'networkidle' });
await page.waitForSelector('.chess-board .square');
await page.waitForFunction(() => {
  const badge = document.querySelector('.engine-badge');
  return badge && badge.textContent.includes('Engine ready');
});

const initialSquares = await page.locator('.chess-board .square').count();
const initialPieces = await page.locator('.chess-board .piece').count();
if (initialSquares !== 64 || initialPieces !== 32) {
  throw new Error(`Unexpected board: ${initialSquares} squares, ${initialPieces} pieces`);
}
const botButtons = await page.locator('.ladder-grid button').count();
if (botButtons !== 8) {
  throw new Error(`Expected 8 bot difficulty buttons, found ${botButtons}`);
}
const defaultClock = await page.locator('.editable-clock').first().textContent();
if (!defaultClock.includes('15:00')) {
  throw new Error(`Expected 15:00 default clock, got ${defaultClock}`);
}

await page.screenshot({
  path: path.join(shotDir, 'desktop-setup.png'),
  fullPage: true,
});

await page.getByRole('button', { name: /Master/ }).first().click();
await page.locator('.start-button').click();
await page.waitForSelector('.status-block strong');
await page.waitForFunction(
  () => document.querySelector('[data-square="e2"]')?.classList.contains('interactive') ||
    document.querySelector('.square.interactive'),
);

// Change bot strength during an active game.
await page.locator('.ladder-grid button').filter({ hasText: 'Expert' }).click();
await page.waitForFunction(() =>
  document.querySelector('.ladder-current')?.textContent?.includes('2300 Elo'),
);

// Edit the clock directly by clicking it and typing a new number of minutes.
await page.locator('.editable-clock').first().click();
await page.locator('.clock-edit-input').fill('20');
await page.locator('.clock-edit-input').press('Enter');
await page.waitForFunction(() =>
  [...document.querySelectorAll('.editable-clock')].every((el) =>
    el.textContent.includes('20:00'),
  ),
);
await page.locator('[data-square="e2"]').click();
await page.locator('[data-square="e4"]').click();

await page.waitForFunction(
  () => {
    const rows = [...document.querySelectorAll('.move-row')];
    return rows.length >= 1 && rows[0].textContent.includes('e4');
  },
  { timeout: 12000 },
);
await page.waitForFunction(
  () => {
    const row = document.querySelector('.move-row');
    return Boolean(row && row.children[2] && row.children[2].textContent.trim());
  },
  { timeout: 12000 },
);

const moveRow = await page.locator('.move-row').first().textContent();
await page.screenshot({
  path: path.join(shotDir, 'desktop-game.png'),
  fullPage: true,
});

await page.getByRole('button', { name: 'Online Match' }).click();
await page.waitForSelector('.online-locked');
await page.screenshot({
  path: path.join(shotDir, 'desktop-online-locked.png'),
  fullPage: true,
});

await page.getByRole('button', { name: 'Leaderboard' }).click();
await page.waitForSelector('.leaderboard-view');
await page.screenshot({
  path: path.join(shotDir, 'desktop-leaderboard.png'),
  fullPage: true,
});

const mobile = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 1,
});
const mpage = await mobile.newPage();
mpage.on('console', (message) => {
  if (message.type() === 'error') errors.push(`mobile: ${message.text()}`);
});
mpage.on('pageerror', (error) => errors.push(`mobile: ${error.message}`));
await mpage.goto(base, { waitUntil: 'networkidle' });
await mpage.waitForSelector('.chess-board .square');
await mpage.waitForFunction(() => {
  const badge = document.querySelector('.engine-badge');
  return badge && badge.textContent.includes('Engine ready');
});
await mpage.screenshot({
  path: path.join(shotDir, 'mobile-setup.png'),
  fullPage: true,
});

const mobileOverflow = await mpage.evaluate(() => ({
  scrollWidth: document.documentElement.scrollWidth,
  clientWidth: document.documentElement.clientWidth,
  board: document.querySelector('.board-frame')?.getBoundingClientRect().toJSON(),
}));

console.log(JSON.stringify({
  initialSquares,
  initialPieces,
  botButtons,
  defaultClock: defaultClock.replace(/\s+/g, ' ').trim(),
  moveRow: moveRow?.replace(/\s+/g, ' ').trim(),
  mobileOverflow,
  errors,
}, null, 2));

await browser.close();
if (errors.length) process.exitCode = 1;
