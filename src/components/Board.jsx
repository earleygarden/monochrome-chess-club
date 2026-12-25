import { useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { Crown } from 'lucide-react';

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];
const PROMOTIONS = ['q', 'r', 'b', 'n'];
const PIECE_NAMES = {
  q: 'Queen',
  r: 'Rook',
  b: 'Bishop',
  n: 'Knight',
};

function pieceCode(piece) {
  return `${piece.color}${piece.type.toUpperCase()}`;
}

function boardFromFen(fen) {
  const chess = new Chess(fen);
  const map = new Map();
  for (const row of chess.board()) {
    for (const square of row) {
      if (square) map.set(square.square, square);
    }
  }
  return map;
}

export function Board({
  fen,
  orientation = 'white',
  legalMoves = [],
  lastMove = null,
  interactive = false,
  movableColor = null,
  checkSquare = null,
  onMove,
  boardRef,
}) {
  const [selected, setSelected] = useState(null);
  const [promotion, setPromotion] = useState(null);
  const localRef = useRef(null);
  const pieces = useMemo(() => boardFromFen(fen), [fen]);

  useEffect(() => {
    setSelected(null);
    setPromotion(null);
  }, [fen]);

  const legalBySquare = useMemo(() => {
    const map = new Map();
    for (const move of legalMoves) {
      if (!map.has(move.from)) map.set(move.from, []);
      map.get(move.from).push(move);
    }
    return map;
  }, [legalMoves]);

  const targets = selected ? legalBySquare.get(selected) || [] : [];
  const targetMap = new Map(targets.map((move) => [move.to, move]));
  const squareData = [];
  const files = orientation === 'white' ? FILES : [...FILES].reverse();
  const ranks = orientation === 'white' ? RANKS : [...RANKS].reverse();

  for (const rank of ranks) {
    for (const file of files) {
      squareData.push(`${file}${rank}`);
    }
  }

  const chooseSquare = (square, piece) => {
    if (!interactive) return;
    if (selected && targetMap.has(square)) {
      const candidates = targets.filter((move) => move.to === square);
      if (
        candidates.length > 1 &&
        candidates.some((move) => move.promotion)
      ) {
        setPromotion({ from: selected, to: square });
        return;
      }
      onMove({
        from: selected,
        to: square,
        promotion: candidates[0]?.promotion,
      });
      setSelected(null);
      return;
    }
    if (piece && piece.color === movableColor) {
      setSelected(square === selected ? null : square);
      return;
    }
    setSelected(null);
  };

  const completePromotion = (promotionPiece) => {
    if (!promotion) return;
    onMove({ ...promotion, promotion: promotionPiece });
    setPromotion(null);
    setSelected(null);
  };

  const setRefs = (node) => {
    localRef.current = node;
    if (boardRef) boardRef.current = node;
  };

  return (
    <div
      className={`board-frame orientation-${orientation}`}
      ref={setRefs}
      aria-label="Chess board"
    >
      <div className="chess-board">
        {squareData.map((square, index) => {
          const fileIndex = FILES.indexOf(square[0]);
          const rankIndex = Number(square[1]);
          const dark = (fileIndex + rankIndex) % 2 === 0;
          const piece = pieces.get(square);
          const target = targetMap.get(square);
          const isSelected = selected === square;
          const isLastFrom = lastMove?.from === square;
          const isLastTo = lastMove?.to === square;
          const isCheck = checkSquare === square;
          const showFile =
            (orientation === 'white' && rankIndex === 1) ||
            (orientation === 'black' && rankIndex === 8);
          const showRank =
            (orientation === 'white' && square[0] === 'a') ||
            (orientation === 'black' && square[0] === 'h');
          const displayFile = square[0];
          const displayRank = square[1];

          return (
            <button
              type="button"
              key={square}
              className={[
                'square',
                dark ? 'dark' : 'light',
                isSelected ? 'selected' : '',
                isLastFrom ? 'last-from' : '',
                isLastTo ? 'last-to' : '',
                isCheck ? 'in-check' : '',
                target ? 'target' : '',
                interactive ? 'interactive' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              data-square={square}
              aria-label={`${square}${piece ? ` ${piece.color === 'w' ? 'White' : 'Black'} ${piece.type}` : ''}`}
              onClick={() => chooseSquare(square, piece)}
            >
              {(showFile || showRank) && (
                <span className="coords" aria-hidden="true">
                  {showRank && <span className="rank-label">{displayRank}</span>}
                  {showFile && <span className="file-label">{displayFile}</span>}
                </span>
              )}
              {isLastFrom || isLastTo ? <span className="last-marker" /> : null}
              {target && !piece ? <span className="move-dot" /> : null}
              {target && piece ? <span className="capture-ring" /> : null}
              {piece ? (
                <img
                  className="piece"
                  src={`/pieces/${pieceCode(piece)}.svg`}
                  alt=""
                  draggable="false"
                />
              ) : null}
            </button>
          );
        })}
      </div>

      {promotion ? (
        <div className="promotion-backdrop" role="presentation">
          <div
            className="promotion-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Choose a promotion piece"
          >
            <div className="promotion-heading">
              <Crown size={15} strokeWidth={1.7} />
              <span>Promote pawn</span>
            </div>
            <div className="promotion-options">
              {PROMOTIONS.map((type) => (
                <button
                  type="button"
                  key={type}
                  className="promotion-option"
                  onClick={() => completePromotion(type)}
                  aria-label={PIECE_NAMES[type]}
                >
                  <img
                    src={`/pieces/${movableColor}${type.toUpperCase()}.svg`}
                    alt={PIECE_NAMES[type]}
                  />
                </button>
              ))}
            </div>
            <button
              type="button"
              className="text-button"
              onClick={() => setPromotion(null)}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
