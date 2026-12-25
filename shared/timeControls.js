export const TIME_PRESETS = [
  { id: 'blitz3', label: '3+2', name: '3 min blitz', initial: 180, increment: 2 },
  { id: 'rapid5', label: '5+3', name: '5 min rapid', initial: 300, increment: 3 },
  { id: 'rapid10', label: '10+5', name: '10 min rapid', initial: 600, increment: 5 },
  { id: 'rapid15', label: '15 min', name: '15 min classical', initial: 900, increment: 0 },
];

export const DEFAULT_TIME_CONTROL = TIME_PRESETS[3];

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function formatTimeControlLabel(initialSeconds, incrementSeconds = 0) {
  const total = Math.max(1, Math.round(initialSeconds));
  const increment = Math.max(0, Math.round(incrementSeconds));
  if (increment > 0) {
    if (total % 60 === 0) return `${total / 60}+${increment}`;
    const minutes = Math.floor(total / 60);
    const seconds = total % 60;
    return `${minutes}:${String(seconds).padStart(2, '0')}+${increment}`;
  }
  if (total % 60 === 0) return `${total / 60} min`;
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return minutes
    ? `${minutes}:${String(seconds).padStart(2, '0')}`
    : `${seconds} sec`;
}

export function normalizeTimeControl(input) {
  if (typeof input === 'string') {
    const preset = TIME_PRESETS.find((item) => item.id === input);
    if (preset) return { ...preset };
  }
  if (input && typeof input === 'object') {
    const rawInitial =
      input.initial ?? input.initialSeconds ?? Number(input.minutes) * 60;
    const rawIncrement = input.increment ?? input.incrementSeconds ?? 0;
    const initial = Number(rawInitial);
    const increment = Number(rawIncrement);
    if (Number.isFinite(initial) && initial > 0) {
      const seconds = clamp(Math.round(initial), 30, 7200);
      const incrementSeconds = clamp(
        Number.isFinite(increment) ? Math.round(increment) : 0,
        0,
        120,
      );
      const matchingPreset = TIME_PRESETS.find(
        (item) =>
          item.initial === seconds && item.increment === incrementSeconds,
      );
      if (matchingPreset) return { ...matchingPreset };
      const label = formatTimeControlLabel(seconds, incrementSeconds);
      return {
        id: `custom_${seconds}_${incrementSeconds}`,
        label,
        name: `${label} custom`,
        initial: seconds,
        increment: incrementSeconds,
      };
    }
  }
  return { ...DEFAULT_TIME_CONTROL };
}

export function isSameTimeControl(left, right) {
  const a = normalizeTimeControl(left);
  const b = normalizeTimeControl(right);
  return a.initial === b.initial && a.increment === b.increment;
}
