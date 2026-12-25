import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_RATING,
  INITIAL_RD,
  INITIAL_VOLATILITY,
  updateGlicko,
} from '../server/glicko.js';
import { INITIAL_ELO, updateElo, expectedEloScore } from '../server/elo.js';

test('initial Glicko-2 rating matches the standard scale', () => {
  const updated = updateGlicko(
    {
      rating: INITIAL_RATING,
      rd: INITIAL_RD,
      volatility: INITIAL_VOLATILITY,
    },
    [{ opponentRating: 1500, opponentRd: 350, score: 1 }],
  );
  assert.ok(updated.rating > 1500);
  assert.ok(updated.rating < 1700);
  assert.ok(updated.rd < 350);
  assert.ok(updated.volatility > 0);
});

test('winning against a stronger opponent gains more than against a weaker one', () => {
  const base = {
    rating: 1600,
    rd: 80,
    volatility: 0.06,
  };
  const vsStrong = updateGlicko(base, [
    { opponentRating: 1900, opponentRd: 80, score: 1 },
  ]);
  const vsWeak = updateGlicko(base, [
    { opponentRating: 1300, opponentRd: 80, score: 1 },
  ]);
  assert.ok(vsStrong.rating > vsWeak.rating);
});

test('draw and loss do not inflate rating', () => {
  const base = { rating: 1650, rd: 90, volatility: 0.06 };
  const draw = updateGlicko(base, [
    { opponentRating: 1650, opponentRd: 90, score: 0.5 },
  ]);
  const loss = updateGlicko(base, [
    { opponentRating: 1650, opponentRd: 90, score: 0 },
  ]);
  assert.ok(draw.rating <= 1650);
  assert.ok(loss.rating < draw.rating);
});

test('rating deviation shrinks after a rated result', () => {
  const updated = updateGlicko(
    { rating: 1500, rd: 350, volatility: 0.06 },
    [{ opponentRating: 1500, opponentRd: 350, score: 0.5 }],
  );
  assert.ok(updated.rd < 350);
});

test('Elo starts at 1500 and rewards stronger wins appropriately', () => {
  assert.equal(INITIAL_ELO, 1500);
  const winVsEqual = updateElo(
    { eloRating: 1500, gamesPlayed: 0 },
    1500,
    1,
  );
  const winVsStronger = updateElo(
    { eloRating: 1500, gamesPlayed: 0 },
    1900,
    1,
  );
  assert.ok(winVsEqual > 1500);
  assert.ok(winVsStronger > winVsEqual);
  assert.ok(expectedEloScore(1800, 1600) > 0.5);
  assert.equal(
    updateElo({ eloRating: 1500, gamesPlayed: 12 }, 1500, 0.5),
    1500,
  );
});
