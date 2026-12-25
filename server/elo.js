export const INITIAL_ELO = 1500;

export function expectedEloScore(rating, opponentRating) {
  return 1 / (1 + 10 ** ((opponentRating - rating) / 400));
}

export function eloKFactor(gamesPlayed = 0) {
  if (gamesPlayed < 10) return 40;
  if (gamesPlayed < 30) return 32;
  return 24;
}

export function updateElo(player, opponentRating, score) {
  const rating = player.eloRating ?? INITIAL_ELO;
  const expected = expectedEloScore(rating, opponentRating);
  const k = eloKFactor(player.gamesPlayed ?? 0);
  return Math.round(rating + k * (score - expected));
}
