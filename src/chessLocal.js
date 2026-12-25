import { Chess } from 'chess.js';

export const PIECE_VALUES = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

export function resultLabel(result, termination) {
  const reason = {
    checkmate: 'checkmate',
    resignation: 'resignation',
    timeout: 'timeout',
    agreement: 'draw agreement',
    stalemate: 'stalemate',
    repetition: 'threefold repetition',
    insufficient_material: 'insufficient material',
    fifty_move: 'fifty-move rule',
    disconnection: 'disconnection',
    abandonment: 'left the game',
  }[termination] || termination;
  if (result === '1/2-1/2') return `Draw by ${reason}`;
  return `${result === '1-0' ? 'White wins' : 'Black wins'} by ${reason}`;
}

export function formatClock(ms) {
  const safe = Math.max(0, ms);
  if (safe < 10000) {
    const seconds = Math.floor(safe / 1000);
    const tenths = Math.floor((safe % 1000) / 100);
    return `${seconds}.${tenths}`;
  }
  const totalSeconds = Math.ceil(safe / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function gameStatus(chess) {
  if (chess.isCheckmate()) {
    return {
      over: true,
      result: chess.turn() === 'w' ? '0-1' : '1-0',
      termination: 'checkmate',
      label: chess.turn() === 'w' ? 'Black wins by checkmate' : 'White wins by checkmate',
    };
  }
  if (chess.isStalemate()) {
    return { over: true, result: '1/2-1/2', termination: 'stalemate', label: 'Draw by stalemate' };
  }
  if (chess.isThreefoldRepetition()) {
    return {
      over: true,
      result: '1/2-1/2',
      termination: 'repetition',
      label: 'Draw by threefold repetition',
    };
  }
  if (chess.isInsufficientMaterial()) {
    return {
      over: true,
      result: '1/2-1/2',
      termination: 'insufficient_material',
      label: 'Draw by insufficient material',
    };
  }
  if (chess.isDrawByFiftyMoves()) {
    return {
      over: true,
      result: '1/2-1/2',
      termination: 'fifty_move',
      label: 'Draw by fifty-move rule',
    };
  }
  return {
    over: false,
    check: chess.inCheck(),
    label: chess.turn() === 'w' ? 'White to move' : 'Black to move',
  };
}

export function capturedPieces(history) {
  const captured = { w: [], b: [] };
  for (const move of history) {
    if (move.captured) {
      // A white capture removes a black piece, and vice versa.
      captured[move.color === 'w' ? 'b' : 'w'].push(move.captured);
    }
  }
  return captured;
}

export function materialBalance(history) {
  const captured = capturedPieces(history);
  const value = (list) =>
    list.reduce((sum, piece) => sum + (PIECE_VALUES[piece] || 0), 0);
  return value(captured.b) - value(captured.w);
}

export function pgnResult(pgn, fallback) {
  const lines = String(pgn || '').trim().split(/\s+/);
  const last = lines[lines.length - 1];
  if (['1-0', '0-1', '1/2-1/2', '*'].includes(last)) return last;
  return fallback;
}
