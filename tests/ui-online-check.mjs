import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const base = `http://127.0.0.1:${process.env.CHESS_E2E_PORT || 4188}`;
const shotDir = path.resolve(import.meta.dirname, '..', 'screenshots');
fs.mkdirSync(shotDir, { recursive: true });

const browser = await chromium.launch({ headless: true });
const contextA = await browser.newContext({ viewport: { width: 1280, height: 960 } });
const contextB = await browser.newContext({ viewport: { width: 1280, height: 960 } });
const pageA = await contextA.newPage();
const pageB = await contextB.newPage();
const errors = [];
for (const [name, page] of [
  ['A', pageA],
  ['B', pageB],
]) {
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`${name}: ${message.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`${name}: ${error.message}`));
}

async function signup(page, username) {
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Sign in / Register' }).first().click();
  await page.getByRole('button', { name: 'Register', exact: true }).click();
  const inputs = page.locator('.account-form input');
  await inputs.nth(0).fill(username);
  await inputs.nth(1).fill('secret123');
  await inputs.nth(2).fill('secret123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForSelector('.account-chip');
  await page.waitForFunction(() => {
    const chip = document.querySelector('.account-chip');
    return chip && chip.textContent.includes('1500');
  });
  await page.getByRole('button', { name: 'Online Match' }).click();
  await page.waitForSelector('.match-button');
}

await signup(pageA, 'browserwhite');
await signup(pageB, 'browserblack');

await pageA.locator('.time-options button').filter({ hasText: '3+2' }).click();
await pageB.locator('.time-options button').filter({ hasText: '3+2' }).click();
await pageA.locator('.match-button').click();
await pageB.locator('.match-button').click();
await pageA.waitForSelector('.board-controls');
await pageB.waitForSelector('.board-controls');
await pageA.waitForFunction(() => document.querySelector('.control-panel')?.textContent?.includes('vs'));
await pageB.waitForFunction(() => document.querySelector('.control-panel')?.textContent?.includes('vs'));

// Determine white side from each board orientation class.
const whiteIsA = await pageA.locator('.board-frame').evaluate((node) =>
  node.classList.contains('orientation-white'),
);
const white = whiteIsA ? pageA : pageB;
const black = whiteIsA ? pageB : pageA;

await white.locator('[data-square="e2"]').click();
await white.locator('[data-square="e4"]').click();
await black.waitForFunction(
  () => [...document.querySelectorAll('.move-row')].some((row) => row.textContent.includes('e4')),
);
await black.locator('[data-square="c7"]').click();
await black.locator('[data-square="c5"]').click();
await white.waitForFunction(
  () => [...document.querySelectorAll('.move-row')].some((row) => row.textContent.includes('c5')),
);

await black.getByRole('button', { name: 'Resign' }).click();
await white.waitForFunction(
  () => document.querySelector('.result-summary')?.textContent?.includes('You win'),
);
const blackFinishedText = await black.locator('.control-panel').textContent();
if (!blackFinishedText.includes('You lose')) {
  throw new Error(`Resigning client received the wrong result: ${blackFinishedText}`);
}

await pageA.screenshot({
  path: path.join(shotDir, 'online-finished-a.png'),
  fullPage: true,
});
await pageB.screenshot({
  path: path.join(shotDir, 'online-finished-b.png'),
  fullPage: true,
});

await pageA.getByRole('button', { name: 'Back to lobby' }).click();
await pageA.getByRole('button', { name: 'Leaderboard' }).click();
await pageA.waitForSelector('.leaderboard-table');
const rows = await pageA.locator('.leaderboard-table tbody tr').allTextContents();

await pageA.getByRole('button', { name: 'Profile' }).click();
await pageA.waitForSelector('.profile-view .history-row');
const historyText = await pageA.locator('.profile-view').textContent();
await pageA.screenshot({
  path: path.join(shotDir, 'desktop-profile.png'),
  fullPage: true,
});
let reloadRecoveryWorked = false;
let resumedOnlineGame = '';

try {
  // Verify reload recovery for an active online game.
  await pageB.goto(base, { waitUntil: 'networkidle' });
  await pageA.goto(base, { waitUntil: 'networkidle' });
  await pageA.getByRole('button', { name: 'Online Match' }).click();
  await pageB.getByRole('button', { name: 'Online Match' }).click();
  await pageA.getByRole('button', { name: 'All', exact: true }).click();
  await pageA.waitForSelector('.player-row');
  const opponentName = whiteIsA ? 'browserblack' : 'browserwhite';
  const opponentRow = pageA.locator('.player-row').filter({ hasText: opponentName }).first();
  await opponentRow.locator('.challenge-button').click();
  await pageB.waitForSelector('.challenge-toast');
  await pageB.getByRole('button', { name: 'Accept' }).click();
  await pageA.waitForFunction(() =>
    document.querySelector('.control-panel')?.textContent?.includes('vs'),
  );
  await pageA.reload({ waitUntil: 'networkidle' });
  await pageA.waitForFunction(
    () => document.querySelector('.control-panel')?.textContent?.includes('Rated game'),
    15000,
  );
  resumedOnlineGame = await pageA.locator('.control-panel').textContent();
  reloadRecoveryWorked = resumedOnlineGame.includes('Rated game');
  await pageB.getByRole('button', { name: 'Resign' }).click();
  await pageA.waitForFunction(
    () => document.querySelector('.result-summary'),
    10000,
  );
} catch (error) {
  errors.push(`reload recovery: ${error.message}`);
}

console.log(
  JSON.stringify(
    {
      whitePage: whiteIsA ? 'A' : 'B',
      leaderboardRows: rows.map((row) => row.replace(/\s+/g, ' ').trim()),
      profileHasResult:
        historyText.includes('browserwhite') || historyText.includes('browserblack'),
      resumedOnlineGame: resumedOnlineGame.includes('Rated game'),
      reloadRecoveryWorked,
      errors,
    },
    null,
    2,
  ),
);

await browser.close();
if (errors.length) process.exitCode = 1;
