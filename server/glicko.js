export const INITIAL_RATING = 1500;
export const INITIAL_RD = 350;
export const INITIAL_VOLATILITY = 0.06;
export const TAU = 0.5;

const SCALE = 173.7178;
const BASE_RATING = 1500;

function g(phi) {
  return 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI));
}

function expectedScore(mu, muj, phij) {
  return 1 / (1 + Math.exp(-g(phij) * (mu - muj)));
}

function solveVolatility(phi, delta, v, a) {
  const deltaSquared = delta * delta;
  const alpha = Math.log(deltaSquared);

  const f = (x) => {
    const ex = Math.exp(x);
    const d2 = phi * phi + v + ex;
    return (
      (ex * (deltaSquared - d2)) / (2 * d2 * d2) -
      (x - a) / (TAU * TAU)
    );
  };

  let A = a;
  let B;

  if (deltaSquared > phi * phi + v) {
    B = Math.log(deltaSquared - phi * phi - v);
  } else {
    let k = 1;
    while (f(a - k * TAU) < 0) k += 1;
    B = a - k * TAU;
  }

  let fA = f(A);
  let fB = f(B);

  while (Math.abs(B - A) > 0.000001) {
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);
    if (fC * fB <= 0) {
      A = B;
      fA = fB;
    } else {
      fA /= 2;
    }
    B = C;
    fB = fC;
  }

  return Math.exp(A / 2);
}

export function updateGlicko(player, results, ratingPeriodDays = 1) {
  if (!results.length) return { ...player };

  const mu = (player.rating - BASE_RATING) / SCALE;
  let phi = player.rd / SCALE;
  const sigma = player.volatility ?? INITIAL_VOLATILITY;

  // Inflate uncertainty modestly for inactive calendar days before a new result.
  if (ratingPeriodDays > 1) {
    const periods = Math.min(30, Math.floor(ratingPeriodDays));
    phi = Math.sqrt(phi * phi + periods * sigma * sigma);
  }

  let v = 0;
  let deltaSum = 0;

  for (const result of results) {
    const opponentPhi = result.opponentRd / SCALE;
    const opponentMu = (result.opponentRating - BASE_RATING) / SCALE;
    const gj = g(opponentPhi);
    const e = expectedScore(mu, opponentMu, opponentPhi);
    v += gj * gj * e * (1 - e);
    deltaSum += gj * (result.score - e);
  }

  v = 1 / v;
  const delta = v * deltaSum;
  const newSigma = solveVolatility(phi, delta, v, Math.log(sigma * sigma));

  const phiStar = Math.sqrt(phi * phi + newSigma * newSigma);
  const newPhi = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const newMu = mu + newPhi * newPhi * deltaSum;
  const newRating = BASE_RATING + SCALE * newMu;
  const newRd = Math.min(INITIAL_RD, SCALE * newPhi);

  return {
    rating: Math.round(newRating),
    rd: Math.round(newRd),
    volatility: Number(newSigma.toFixed(6)),
  };
}

export function ratingDelta(player, results) {
  if (!results.length) return 0;
  return updateGlicko(player, results).rating - Math.round(player.rating);
}
