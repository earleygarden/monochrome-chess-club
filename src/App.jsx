import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import {
  Bot,
  Check,
  Clock3,
  Crown,
  Flag,
  Handshake,
  History,
  LogIn,
  LogOut,
  Monitor,
  Pencil,
  Play,
  RotateCcw,
  Trophy,
  UserRound,
  Users,
  Wifi,
} from 'lucide-react';
import { DIFFICULTIES, DIFFICULTY_LIST, StockfishEngine } from './engine';
import {
  capturedPieces,
  formatClock,
  gameStatus,
  materialBalance,
  resultLabel,
} from './chessLocal';
import { useOnline } from './useOnline';
import {
  DEFAULT_TIME_CONTROL,
  TIME_PRESETS,
  formatTimeControlLabel,
  normalizeTimeControl,
} from '../shared/timeControls.js';
import { Board } from './components/Board';
import { AccountDialog } from './components/AccountDialog';
import { Leaderboard } from './components/Leaderboard';
import { OnlinePanel } from './components/OnlinePanel';
import { Profile } from './components/Profile';

const DEFAULT_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const PIECE_NAMES = {
  p: 'Pawn',
  n: 'Knight',
  b: 'Bishop',
  r: 'Rook',
  q: 'Queen',
  k: 'King',
};

function safeDifficultyId(id) {
  return DIFFICULTIES[id] ? id : 'casual';
}

function difficultyClass(currentId, candidateId) {
  return currentId === candidateId ? 'active' : '';
}

function chessFromMoves(moves = [], fallbackFen = DEFAULT_FEN) {
  if (!moves.length) return new Chess(fallbackFen);
  const chess = new Chess();
  for (const move of moves) {
    chess.move({
      from: move.from,
      to: move.to,
      promotion: move.promotion || 'q',
    });
  }
  return chess;
}

function serializeMoves(chess) {
  return chess.history({ verbose: true }).map((item) => ({
    from: item.from,
    to: item.to,
    san: item.san,
    color: item.color,
    captured: item.captured,
    promotion: item.promotion,
  }));
}

function pieceName(symbol) {
  const prefix = symbol === symbol.toUpperCase() ? 'White' : 'Black';
  return `${prefix} ${PIECE_NAMES[symbol.toLowerCase()]}`;
}

function useDifficultyPersisted() {
  const [difficulty, setDifficulty] = useState(() => {
    const saved = localStorage.getItem('monochrome_chess_difficulty');
    return DIFFICULTIES[saved] ? saved : 'casual';
  });
  useEffect(() => {
    localStorage.setItem('monochrome_chess_difficulty', difficulty);
  }, [difficulty]);
  return [difficulty, setDifficulty];
}

function EditableClock({
  ms,
  disabled,
  onCommitSeconds,
  label = 'Edit clock minutes',
  compactLabel = false,
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');

  const beginEdit = () => {
    if (disabled) return;
    setDraft(String(Math.max(1, Math.round(ms / 60000))));
    setEditing(true);
  };

  const commit = () => {
    const value = Number(draft);
    if (Number.isFinite(value) && value > 0) {
      onCommitSeconds(Math.max(1, Math.min(120, Math.round(value))));
    }
    setEditing(false);
  };

  if (editing) {
    return (
      <input
        className="clock-edit-input"
        type="number"
        min="1"
        max="120"
        step="1"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commit();
          if (event.key === 'Escape') setEditing(false);
        }}
        autoFocus
        aria-label="Clock minutes"
      />
    );
  }

  return (
    <button
      type="button"
      className="clock-pill editable-clock"
      onClick={beginEdit}
      disabled={disabled}
      title={disabled ? undefined : 'Click to type a new time in minutes'}
      aria-label={label}
    >
      <Clock3 size={13} />
      <span>{formatClock(ms)}</span>
      {!disabled && !compactLabel ? <Pencil size={11} /> : null}
    </button>
  );
}

export default function App() {
  const [view, setView] = useState('play');
  const [mode, setMode] = useState('ai');
  const [difficulty, setDifficulty] = useDifficultyPersisted();
  const [playerColor, setPlayerColor] = useState('white');
  const [orientation, setOrientation] = useState('white');
  const [timeControl, setTimeControl] = useState(() => normalizeTimeControl(DEFAULT_TIME_CONTROL));
  const [aiGame, setAiGame] = useState(null);
  const [aiThinking, setAiThinking] = useState(false);
  const [engineStatus, setEngineStatus] = useState('idle');
  const [accountOpen, setAccountOpen] = useState(false);
  const [accountInitialMode, setAccountInitialMode] = useState('login');
  const [toast, setToast] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const engineRef = useRef(null);
  const toastTimer = useRef(null);
  const boardRef = useRef(null);
  const pendingAiDifficultyRef = useRef(null);

  const showToast = useCallback((message) => {
    if (!message) return;
    window.clearTimeout(toastTimer.current);
    const text =
      {
        matched: 'Match found. The game has started.',
        declined: 'Your opponent declined the invite.',
        expired: 'The invite expired.',
      }[message] || message;
    setToast({ text, id: Date.now() });
    toastTimer.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  const handleOnlineFinished = useCallback(() => {
    setRefreshKey((value) => value + 1);
  }, []);

  const handleResumeOnlineGame = useCallback(() => {
    setMode('online');
  }, []);

  const online = useOnline({
    onToast: showToast,
    onOnlineGameFinished: handleOnlineFinished,
    onResumeGame: handleResumeOnlineGame,
  });

  const onlineGame = online.onlineGame;
  const currentDifficulty = safeDifficultyId(difficulty);
  const difficultyConfig = DIFFICULTIES[currentDifficulty];

  const requestAiMove = useCallback(
    async (gameSnapshot, level = currentDifficulty) => {
      if (!engineRef.current || !gameSnapshot || gameSnapshot.finished) return;
      pendingAiDifficultyRef.current = level;
      const fenForSearch = chessFromMoves(
        gameSnapshot.moves,
        gameSnapshot.fen,
      ).fen();
      setAiThinking(true);
      try {
        const chess = chessFromMoves(gameSnapshot.moves, gameSnapshot.fen);
        if (chess.turn() === (gameSnapshot.playerColor === 'white' ? 'w' : 'b')) {
          setAiThinking(false);
          return;
        }
        const best = await engineRef.current.findBestMove(fenForSearch, level);
        setAiGame((current) => {
          if (!current || current.id !== gameSnapshot.id || current.finished) return current;
          const live = chessFromMoves(current.moves, current.fen);
          if (live.turn() === (current.playerColor === 'white' ? 'w' : 'b')) return current;
          try {
            const aiSide = live.turn() === 'w' ? 'white' : 'black';
            const move = live.move({
              from: best.from,
              to: best.to,
              promotion: best.promotion || 'q',
            });
            const status = gameStatus(live);
            const clock = { ...current.clock };
            clock[aiSide] = Math.max(
              0,
              clock[aiSide] - Math.max(0, Date.now() - (current.lastTick || Date.now())),
            );
            clock[aiSide] += current.timeControl.increment * 1000;
            return {
              ...current,
              fen: live.fen(),
              moves: serializeMoves(live),
              clock,
              lastTick: Date.now(),
              running: !status.over,
              finished: status.over,
              result: status.over ? status.result : null,
              termination: status.over ? status.termination : null,
              label: status.over
                ? resultLabel(status.result, status.termination)
                : current.label,
              lastMove: { from: move.from, to: move.to },
            };
          } catch {
            return current;
          }
        });
      } catch (error) {
        if (error.message !== 'Cancelled') {
          showToast(error.message || 'The computer could not make a move.');
        }
      } finally {
        setAiThinking(false);
      }
    },
    [currentDifficulty, showToast],
  );

  const openAccount = useCallback((initial = 'login') => {
    setAccountInitialMode(initial);
    setAccountOpen(true);
  }, []);

  const playAgainWithProgress = useCallback(
    async (nextDifficulty = currentDifficulty) => {
      engineRef.current?.cancel();
      setAiThinking(false);
      setEngineStatus('loading');
      try {
        if (!engineRef.current) engineRef.current = new StockfishEngine();
        await engineRef.current.ready;
        setEngineStatus('ready');
        const startedAt = Date.now();
        const tc = normalizeTimeControl(timeControl);
        const ms = tc.initial * 1000;
        const game = {
          id: `ai_${Date.now()}`,
          fen: new Chess().fen(),
          moves: [],
          playerColor,
          difficulty: nextDifficulty,
          timeControl: tc,
          clock: { white: ms, black: ms },
          running: true,
          finished: false,
          result: null,
          termination: null,
          label: 'Vs Computer',
          startedAt,
          lastTick: startedAt,
        };
        setAiGame(game);
        if (playerColor === 'black') {
          window.setTimeout(() => {
            setAiGame((current) => {
              if (!current || current.id !== game.id) return current;
              requestAiMove(current, nextDifficulty);
              return current;
            });
          }, 220);
        }
      } catch {
        setEngineStatus('error');
        showToast('Could not load the chess engine. Refresh and try again.');
      }
    },
    [currentDifficulty, playerColor, showToast, timeControl, requestAiMove],
  );

  const setColorAndView = useCallback((nextColor) => {
    setPlayerColor(nextColor);
    setOrientation(nextColor);
  }, []);

  const setClockMinutes = useCallback(
    (minutes, keepIncrement = true) => {
      const seconds = Math.max(30, Math.min(7200, Math.round(minutes * 60)));
      const increment = keepIncrement
        ? timeControl.increment
        : seconds === DEFAULT_TIME_CONTROL.initial
          ? DEFAULT_TIME_CONTROL.increment
          : 0;
      const next = normalizeTimeControl({
        initial: seconds,
        increment,
      });
      setTimeControl(next);
      if (aiGame && !aiGame.finished) {
        const ms = next.initial * 1000;
        setAiGame((current) => ({
          ...current,
          clock: { white: ms, black: ms },
          timeControl: next,
          lastTick: Date.now(),
        }));
      }
    },
    [aiGame, timeControl.increment],
  );

  const changeDifficultyMidGame = useCallback(
    (nextLevel) => {
      setDifficulty(nextLevel);
      if (aiGame && !aiGame.finished) {
        setAiGame((current) => ({ ...current, difficulty: nextLevel }));
      }
      engineRef.current?.cancel();
      setAiThinking(false);
      if (aiGame && !aiGame.finished) {
        window.setTimeout(() => {
          setAiGame((current) => {
            if (!current || current.finished) return current;
            const chess = chessFromMoves(current.moves, current.fen);
            if (chess.turn() !== (current.playerColor === 'white' ? 'w' : 'b')) {
              requestAiMove(current, nextLevel);
            }
            return current;
          });
        }, 90);
      }
      showToast(`Computer difficulty set to ${DIFFICULTIES[nextLevel].label} · ${DIFFICULTIES[nextLevel].eloLabel}`);
    },
    [aiGame, requestAiMove, setDifficulty, showToast],
  );

  useEffect(() => {
    engineRef.current = new StockfishEngine();
    setEngineStatus('loading');
    engineRef.current.ready
      .then(() => setEngineStatus('ready'))
      .catch(() => setEngineStatus('error'));
    return () => {
      engineRef.current?.destroy();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (mode !== 'ai' || !aiGame?.running || aiGame.finished) return undefined;
    const timer = window.setInterval(() => {
      setAiGame((current) => {
        if (!current?.running || current.finished || !current.startedAt) return current;
        const live = chessFromMoves(current.moves, current.fen);
        const now = Date.now();
        const elapsed = now - (current.lastTick || now);
        const side = live.turn() === 'w' ? 'white' : 'black';
        const nextClock = {
          ...current.clock,
          [side]: Math.max(0, current.clock[side] - elapsed),
        };
        if (nextClock[side] <= 0) {
          const result = side === 'white' ? '0-1' : '1-0';
          return {
            ...current,
            clock: nextClock,
            finished: true,
            running: false,
            result,
            termination: 'timeout',
            label: resultLabel(result, 'timeout'),
            lastTick: now,
          };
        }
        return { ...current, clock: nextClock, lastTick: now };
      });
    }, 250);
    return () => window.clearInterval(timer);
  }, [aiGame?.running, aiGame?.finished, mode]);

  const aiChess = useMemo(
    () => chessFromMoves(aiGame?.moves, aiGame?.fen || DEFAULT_FEN),
    [aiGame?.fen, aiGame?.moves],
  );
  const aiStatus = useMemo(() => gameStatus(aiChess), [aiChess]);
  const aiLegalMoves = useMemo(() => aiChess.moves({ verbose: true }), [aiChess]);
  const aiLastMove = useMemo(() => {
    const history = aiChess.history({ verbose: true });
    return history.length ? history[history.length - 1] : null;
  }, [aiChess]);

  const onlineChess = useMemo(
    () => new Chess(onlineGame?.fen || DEFAULT_FEN),
    [onlineGame?.fen],
  );
  const onlineStatus = useMemo(() => gameStatus(onlineChess), [onlineChess]);
  const onlineLegalMoves = useMemo(
    () => onlineChess.moves({ verbose: true }),
    [onlineChess],
  );
  const onlineLastMove = onlineGame?.moves?.length
    ? onlineGame.moves[onlineGame.moves.length - 1]
    : null;

  const currentChess = mode === 'online' ? onlineChess : aiChess;
  const currentMoves = mode === 'online' ? onlineGame?.moves || [] : aiGame?.moves || [];
  const lastMove = mode === 'online' ? onlineLastMove : aiLastMove;
  const captured = capturedPieces(currentMoves);

  const checkSquare = useMemo(() => {
    if (!currentChess.inCheck()) return null;
    const turn = currentChess.turn();
    for (const row of currentChess.board()) {
      for (const square of row) {
        if (square && square.type === 'k' && square.color === turn) return square.square;
      }
    }
    return null;
  }, [currentChess]);

  const myOnlineColor =
    onlineGame && online.user
      ? onlineGame.white.id === online.user.id
        ? 'white'
        : 'black'
      : null;
  const myOnlineTurn =
    onlineGame &&
    onlineGame.turn === (myOnlineColor === 'white' ? 'w' : 'b') &&
    !onlineGame.finished;

  const interactive =
    mode === 'ai'
      ? Boolean(aiGame && !aiGame.finished && !aiThinking && aiGame.startedAt)
      : Boolean(onlineGame && !onlineGame.finished && myOnlineTurn);
  const boardOrientation =
    mode === 'online' && onlineGame ? myOnlineColor || 'white' : orientation;
  const movableColor =
    mode === 'ai'
      ? aiGame?.playerColor === 'black'
        ? 'b'
        : 'w'
      : myOnlineColor === 'black'
        ? 'b'
        : 'w';
  const aiClockActive =
    aiGame?.running && !aiThinking && aiGame.startedAt && !aiGame.finished;
  const onlineClockEditable = mode === 'online' && !onlineGame;

  const handleBoardMove = useCallback(
    (move) => {
      if (mode === 'online') {
        online.sendMove(move);
        return;
      }
      if (!aiGame || aiGame.finished) return;
      const chess = chessFromMoves(aiGame.moves, aiGame.fen);
      try {
        const played = chess.move({
          from: move.from,
          to: move.to,
          promotion: move.promotion || 'q',
        });
        const now = Date.now();
        const status = gameStatus(chess);
        const side = played.color === 'w' ? 'white' : 'black';
        setAiGame((current) => {
          if (!current || current.id !== aiGame.id) return current;
          const newClock = { ...current.clock };
          if (current.running && current.lastTick) {
            newClock[side] = Math.max(0, newClock[side] - (now - current.lastTick));
          }
          newClock[side] += current.timeControl.increment * 1000;
          return {
            ...current,
            fen: chess.fen(),
            moves: serializeMoves(chess),
            clock: newClock,
            startedAt: current.startedAt || now,
            running: !status.over,
            lastTick: now,
            finished: status.over,
            result: status.over ? status.result : null,
            termination: status.over ? status.termination : null,
            label: status.over
              ? resultLabel(status.result, status.termination)
              : current.label,
            lastMove: { from: played.from, to: played.to },
          };
        });
        if (!status.over) {
          window.setTimeout(() => {
            setAiGame((current) => {
              if (!current || current.id !== aiGame.id) return current;
              requestAiMove({ ...current, fen: chess.fen() }, pendingAiDifficultyRef.current || current.difficulty);
              return current;
            });
          }, 80);
        }
      } catch {
        showToast('That move is not legal.');
      }
    },
    [aiGame, mode, online, requestAiMove, showToast],
  );

  const finishAiByResign = () => {
    if (!aiGame || aiGame.finished) return;
    const result = aiGame.playerColor === 'white' ? '0-1' : '1-0';
    setAiGame((current) => ({
      ...current,
      finished: true,
      running: false,
      result,
      termination: 'resignation',
      label: resultLabel(result, 'resignation'),
    }));
    engineRef.current?.cancel();
  };

  const offerAiDraw = () => {
    if (!aiGame || aiGame.finished) return;
    const material = materialBalance(aiGame.moves);
    const playerAdvantage = aiGame.playerColor === 'white' ? material : -material;
    if (playerAdvantage <= -200) {
      showToast('The computer declined the draw offer.');
      return;
    }
    setAiGame((current) => ({
      ...current,
      finished: true,
      running: false,
      result: '1/2-1/2',
      termination: 'agreement',
      label: 'Draw by agreement',
    }));
    engineRef.current?.cancel();
  };

  const startNewGame = () => {
    setOrientation(playerColor);
    if (mode === 'ai') playAgainWithProgress(currentDifficulty);
  };

  const downloadPgn = () => {
    if (!aiGame) return;
    const chess = chessFromMoves(aiGame.moves, aiGame.fen);
    const blob = new Blob([chess.pgn()], { type: 'application/x-chess-pgn' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `chess-${aiGame.id}.pgn`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const renderAIStatusText = () => {
    if (!aiGame) return 'Ready to play';
    if (aiGame.finished) return aiGame.label;
    if (aiThinking) return 'Computer is thinking...';
    return aiStatus.check ? 'Check' : aiGame.startedAt ? aiStatus.label : 'Your move';
  };

  const renderOnlineStatusText = () => {
    if (!onlineGame) return 'Waiting to start';
    if (onlineGame.finished) {
      if (onlineGame.result === '1/2-1/2') return resultLabel(onlineGame.result, onlineGame.termination);
      const won =
        (onlineGame.result === '1-0' && myOnlineColor === 'white') ||
        (onlineGame.result === '0-1' && myOnlineColor === 'black');
      const why =
        {
          checkmate: 'checkmate',
          resignation: 'resignation',
          timeout: 'timeout',
          disconnection: 'disconnection',
          abandonment: 'leaving the game',
        }[onlineGame.termination] || onlineGame.termination;
      return `${won ? 'You win' : 'You lose'} by ${why}`;
    }
    if (onlineStatus.check) return 'Check';
    return myOnlineTurn ? 'Your move' : 'Opponent is thinking';
  };

  const navItems = [
    { id: 'play', label: 'Play', icon: Play },
    { id: 'leaderboard', label: 'Leaderboard', icon: Trophy },
    { id: 'profile', label: 'Profile', icon: UserRound },
  ];

  return (
    <div className="app-shell">
      <header className="topbar">
        <button type="button" className="brand" onClick={() => setView('play')}>
          <span className="brand-mark" aria-hidden="true">
            <Crown size={18} strokeWidth={1.6} />
          </span>
          <span className="brand-copy">
            <strong>MONOCHROME</strong>
            <small>CHESS CLUB</small>
          </span>
        </button>

        <nav className="main-nav" aria-label="Main navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                type="button"
                key={item.id}
                className={view === item.id ? 'active' : ''}
                onClick={() => setView(item.id)}
              >
                <Icon size={15} strokeWidth={1.8} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="topbar-account">
          {online.user ? (
            <div className="account-chip">
              <span className="player-token small">
                {online.user.username.slice(0, 1).toUpperCase()}
              </span>
              <div>
                <strong>{online.user.username}</strong>
                <span>
                  G {online.user.rating} · Elo {online.user.eloRating ?? 1500}
                </span>
              </div>
              <button
                type="button"
                className="icon-button subtle"
                onClick={online.logout}
                aria-label="Sign out"
                title="Sign out"
              >
                <LogOut size={15} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="header-login-button"
              onClick={() => openAccount('login')}
            >
              <LogIn size={15} />
              <span>Sign in / Register</span>
            </button>
          )}
        </div>
      </header>

      <main className="main-content">
        {view === 'leaderboard' ? (
          <Leaderboard currentUserId={online.user?.id} refreshKey={refreshKey} />
        ) : null}
        {view === 'profile' ? (
          <Profile
            user={online.user}
            refreshKey={refreshKey}
            onRefresh={() => setRefreshKey((value) => value + 1)}
            onLogout={online.logout}
            onOpenAccount={openAccount}
          />
        ) : null}
        {view === 'play' ? (
          <div className="play-layout">
            <section className="board-section">
              <div className="board-toolbar">
                <div className="mode-switch" role="tablist">
                  <button
                    type="button"
                    className={mode === 'ai' ? 'active' : ''}
                    onClick={() => setMode('ai')}
                  >
                    <Bot size={16} strokeWidth={1.7} />
                    <span>Vs Computer</span>
                  </button>
                  <button
                    type="button"
                    className={mode === 'online' ? 'active' : ''}
                    onClick={() => setMode('online')}
                  >
                    <Users size={16} strokeWidth={1.7} />
                    <span>Online Match</span>
                  </button>
                </div>
                <div className="board-toolbar-actions">
                  <button
                    type="button"
                    className="icon-button"
                    onClick={() =>
                      setOrientation((value) => (value === 'white' ? 'black' : 'white'))
                    }
                    title={boardOrientation === 'white' ? 'Switch to Black view' : 'Switch to White view'}
                    aria-label="Flip board view"
                    disabled={(mode === 'online' && onlineGame) || (mode === 'ai' && aiGame?.startedAt && !aiGame.finished)}
                  >
                    <RotateCcw size={16} />
                  </button>
                  {mode === 'ai' && aiGame ? (
                    <button type="button" className="secondary-button compact" onClick={downloadPgn}>
                      <History size={15} />
                      <span>Export PGN</span>
                    </button>
                  ) : null}
                </div>
              </div>

              {mode === 'ai' ? (
                <div className="bot-ladder" role="group" aria-label="Bot difficulty and Elo">
                  <div className="ladder-head">
                    <span className="field-label">Bot Strength</span>
                    <span className="ladder-current">
                      {difficultyConfig.label} · {difficultyConfig.eloLabel}
                    </span>
                  </div>
                  <div className="ladder-grid">
                    {DIFFICULTY_LIST.map((level) => (
                      <button
                        type="button"
                        key={level.id}
                        className={difficultyClass(difficultyConfig.id, level.id)}
                        onClick={() => changeDifficultyMidGame(level.id)}
                        title={level.detail}
                        aria-pressed={difficultyConfig.id === level.id}
                      >
                        <strong>{level.label}</strong>
                        <span>{level.eloLabel}</span>
                      </button>
                    ))}
                  </div>
                  <p className="ladder-hint">
                    <Pencil size={12} />
                    <span>Click any level to change the bot at any time, even mid-game. {difficultyConfig.detail}</span>
                  </p>
                </div>
              ) : null}

              <div className="board-stage">
                {mode === 'ai' ? (
                  <div className="player-strip opponent" style={{ order: boardOrientation === 'white' ? 0 : 2 }}>
                    <div className="player-identity">
                      <span className="avatar-bot">
                        <Bot size={18} strokeWidth={1.6} />
                      </span>
                      <div>
                        <strong>Stockfish · {difficultyConfig.label}</strong>
                        <span>{difficultyConfig.eloLabel}</span>
                      </div>
                    </div>
                    <div className="captured-row">
                      {captured.b.map((piece, index) => (
                        <img key={`${piece}-${index}`} src={`/pieces/b${piece.toUpperCase()}.svg`} alt={pieceName(piece)} />
                      ))}
                    </div>
                    <EditableClock
                      ms={aiGame?.clock?.[aiGame.playerColor === 'white' ? 'black' : 'white'] ?? timeControl.initial * 1000}
                      disabled={Boolean(aiGame?.finished)}
                      onCommitSeconds={setClockMinutes}
                      label="Edit clock minutes"
                    />
                  </div>
                ) : onlineGame ? (
                  <div className="player-strip opponent" style={{ order: boardOrientation === 'white' ? 0 : 2 }}>
                    <div className="player-identity">
                      <span className="player-token">
                        {(myOnlineColor === 'white' ? onlineGame.black.username : onlineGame.white.username).slice(0, 1).toUpperCase()}
                      </span>
                      <div>
                        <strong>{myOnlineColor === 'white' ? onlineGame.black.username : onlineGame.white.username}</strong>
                        <span>
                          G {myOnlineColor === 'white' ? onlineGame.black.rating : onlineGame.white.rating}
                          {' · '}Elo {myOnlineColor === 'white' ? (onlineGame.black.eloRating ?? 1500) : (onlineGame.white.eloRating ?? 1500)}
                        </span>
                      </div>
                    </div>
                    <div className={`clock-pill ${!myOnlineTurn && onlineGame.running && !onlineGame.finished ? 'active' : ''}`}>
                      <Clock3 size={13} />
                      <span>
                        {formatClock(myOnlineColor === 'white' ? onlineGame.black.timeMs : onlineGame.white.timeMs)}
                      </span>
                    </div>
                  </div>
                ) : null}

                <Board
                  fen={mode === 'online' && onlineGame ? onlineGame.fen : aiGame?.fen || DEFAULT_FEN}
                  orientation={boardOrientation}
                  legalMoves={mode === 'online' && onlineGame ? onlineLegalMoves : aiLegalMoves}
                  lastMove={lastMove}
                  checkSquare={checkSquare}
                  interactive={interactive}
                  movableColor={movableColor}
                  onMove={handleBoardMove}
                  boardRef={boardRef}
                />

                {mode === 'ai' ? (
                  <div className="player-strip self" style={{ order: boardOrientation === 'white' ? 2 : 0 }}>
                    <div className="player-identity">
                      <span className="avatar-human">
                        <UserRound size={18} strokeWidth={1.6} />
                      </span>
                      <div>
                        <strong>You</strong>
                        <span>{aiGame?.playerColor === 'black' ? 'Black' : 'White'}</span>
                      </div>
                    </div>
                    <div className="captured-row">
                      {captured.w.map((piece, index) => (
                        <img key={`${piece}-${index}`} src={`/pieces/w${piece.toUpperCase()}.svg`} alt={pieceName(piece)} />
                      ))}
                    </div>
                    <EditableClock
                      ms={aiGame?.clock?.[aiGame.playerColor] ?? timeControl.initial * 1000}
                      disabled={Boolean(aiGame?.finished)}
                      onCommitSeconds={setClockMinutes}
                      label="Edit clock minutes"
                    />
                  </div>
                ) : onlineGame ? (
                  <div className="player-strip self" style={{ order: boardOrientation === 'white' ? 2 : 0 }}>
                    <div className="player-identity">
                      <span className="player-token">{online.user?.username?.slice(0, 1).toUpperCase()}</span>
                      <div>
                        <strong>{online.user?.username}</strong>
                        <span>G {online.user?.rating} · Elo {online.user?.eloRating ?? 1500}</span>
                      </div>
                    </div>
                    <div className={`clock-pill ${myOnlineTurn && onlineGame.running && !onlineGame.finished ? 'active' : ''}`}>
                      <Clock3 size={13} />
                      <span>{formatClock(myOnlineColor === 'white' ? onlineGame.white.timeMs : onlineGame.black.timeMs)}</span>
                    </div>
                  </div>
                ) : null}
              </div>

              <div className="board-footer">
                <div className="status-block">
                  {(mode === 'ai' && aiGame?.startedAt) || (mode === 'online' && onlineGame?.running) ? <span className="turn-dot" /> : null}
                  <strong>{mode === 'ai' ? renderAIStatusText() : renderOnlineStatusText()}</strong>
                  {mode === 'ai' && aiGame ? <span>Move {Math.floor(aiGame.moves.length / 2) + 1}</span> : null}
                </div>
                <div className="board-controls">
                  {mode === 'ai' ? (
                    <>
                      <button type="button" className="secondary-button" onClick={offerAiDraw} disabled={!aiGame || aiGame.finished}>
                        <Handshake size={15} />
                        <span>Offer draw</span>
                      </button>
                      <button type="button" className="danger-button" onClick={finishAiByResign} disabled={!aiGame || aiGame.finished}>
                        <Flag size={15} />
                        <span>Resign</span>
                      </button>
                      {aiGame ? (
                        <button type="button" className="primary-button" onClick={startNewGame}>
                          <RotateCcw size={15} />
                          <span>New game</span>
                        </button>
                      ) : null}
                    </>
                  ) : onlineGame ? (
                    <>
                      <button type="button" className="secondary-button" onClick={online.offerDraw} disabled={onlineGame.finished || onlineGame.moves.length < 4}>
                        <Handshake size={15} />
                        <span>Offer draw</span>
                      </button>
                      <button type="button" className="danger-button" onClick={online.resignGame} disabled={onlineGame.finished}>
                        <Flag size={15} />
                        <span>Resign</span>
                      </button>
                      {onlineGame.finished ? (
                        <button type="button" className="primary-button" onClick={online.leaveGame}>
                          Lobby
                        </button>
                      ) : null}
                    </>
                  ) : null}
                </div>
              </div>
            </section>

            <aside className="control-panel">
              {mode === 'ai' ? (
                <>
                  <div className="panel-heading">
                    <div>
                      <div className="eyebrow">Vs Computer</div>
                      <h2>{aiGame ? 'Current Match' : 'Start a Game'}</h2>
                    </div>
                    <span className={`engine-badge ${engineStatus}`}>
                      {engineStatus === 'ready' ? 'Engine ready' : engineStatus === 'loading' ? 'Loading' : engineStatus === 'error' ? 'Load failed' : 'Idle'}
                    </span>
                  </div>

                  <div className="setup-section">
                    <label className="field-label">Bot difficulty · always changeable</label>
                    <div className="difficulty-grid two-by-four">
                      {DIFFICULTY_LIST.map((level) => (
                        <button
                          type="button"
                          key={level.id}
                          className={difficultyClass(difficultyConfig.id, level.id)}
                          onClick={() => changeDifficultyMidGame(level.id)}
                        >
                          <strong>{level.label}</strong>
                          <span>{level.eloLabel}</span>
                        </button>
                      ))}
                    </div>
                    <p className="field-hint">
                      {difficultyConfig.label}: {difficultyConfig.detail}
                    </p>
                  </div>

                  <div className="setup-section">
                    <label className="field-label">Your side</label>
                    <div className="segmented color-select">
                      <button
                        type="button"
                        className={playerColor === 'white' ? 'active' : ''}
                        onClick={() => setColorAndView('white')}
                        disabled={Boolean(aiGame?.startedAt && !aiGame.finished)}
                      >
                        White
                      </button>
                      <button
                        type="button"
                        className={playerColor === 'black' ? 'active' : ''}
                        onClick={() => setColorAndView('black')}
                        disabled={Boolean(aiGame?.startedAt && !aiGame.finished)}
                      >
                        Black
                      </button>
                    </div>
                  </div>

                  <div className="setup-section">
                    <label className="field-label">Game length</label>
                    <div className="clock-setup-row">
                      <div className="editable-minutes">
                        <button
                          type="button"
                          className="minutes-input"
                          onClick={() => {
                            const current = Math.max(1, Math.round(timeControl.initial / 60));
                            const entered = window.prompt('Enter game length in minutes (1-120):', String(current));
                            if (entered != null) {
                              const value = Number(entered);
                              if (Number.isFinite(value) && value > 0) {
                                setClockMinutes(Math.max(1, Math.min(120, value)), false);
                              }
                            }
                          }}
                        >
                          <Clock3 size={15} />
                          <span>{formatTimeControlLabel(timeControl.initial, timeControl.increment)}</span>
                          <Pencil size={12} />
                        </button>
                        <span className="field-hint inline">Click to type minutes</span>
                      </div>
                    </div>
                    <div className="time-options compact">
                      {TIME_PRESETS.map((preset) => (
                        <button
                          type="button"
                          key={preset.id}
                          className={normalizeTimeControl(preset).initial === timeControl.initial && preset.increment === timeControl.increment ? 'active' : ''}
                          onClick={() => {
                            const next = normalizeTimeControl(preset);
                            setTimeControl(next);
                            if (aiGame && !aiGame.finished) {
                              const ms = next.initial * 1000;
                              setAiGame((current) => ({
                                ...current,
                                clock: { white: ms, black: ms },
                                timeControl: next,
                                lastTick: Date.now(),
                              }));
                            }
                          }}
                          disabled={Boolean(aiGame?.finished)}
                          title={preset.name}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    className="primary-button wide start-button"
                    onClick={startNewGame}
                    disabled={engineStatus !== 'ready'}
                  >
                    <Play size={17} fill="currentColor" />
                    <span>{aiGame ? 'Restart game' : 'Start game'}</span>
                  </button>

                  {aiGame?.moves?.length ? (
                    <div className="moves-panel">
                      <div className="moves-heading">
                        <span>Move history</span>
                        <span>{aiGame.moves.length} plies</span>
                      </div>
                      <div className="move-list">
                        {Array.from({ length: Math.ceil(aiGame.moves.length / 2) }).map((_, index) => (
                          <div className="move-row" key={index}>
                            <span className="move-number">{index + 1}.</span>
                            <span>{aiGame.moves[index * 2]?.san}</span>
                            <span>{aiGame.moves[index * 2 + 1]?.san || ''}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="setup-note">
                      <Monitor size={16} strokeWidth={1.5} />
                      <span>Stockfish runs locally in your browser. Click any clock to edit the remaining minutes.</span>
                    </div>
                  )}
                </>
              ) : onlineGame ? (
                <>
                  <div className="panel-heading">
                    <div>
                      <div className="eyebrow">Rated game · {onlineGame.label}</div>
                      <h2>{onlineGame.white.username} vs {onlineGame.black.username}</h2>
                    </div>
                    <span className="engine-badge ready">Glicko + Elo</span>
                  </div>
                  {onlineGame.finished ? (
                    <div className="result-summary">
                      <span className="result-kicker">Game over</span>
                      <strong>{renderOnlineStatusText()}</strong>
                      {onlineGame.ratingChanges ? (
                        <div className="rating-result-row">
                          <span>
                            Glicko {onlineGame.ratingChanges[myOnlineColor].before} → {onlineGame.ratingChanges[myOnlineColor].after} (
                            {onlineGame.ratingChanges[myOnlineColor].change >= 0 ? '+' : ''}{onlineGame.ratingChanges[myOnlineColor].change})
                          </span>
                          <span>
                            Elo {onlineGame.ratingChanges[myOnlineColor].eloBefore} → {onlineGame.ratingChanges[myOnlineColor].eloAfter} (
                            {onlineGame.ratingChanges[myOnlineColor].eloChange >= 0 ? '+' : ''}{onlineGame.ratingChanges[myOnlineColor].eloChange})
                          </span>
                        </div>
                      ) : null}
                      <button type="button" className="primary-button wide" onClick={online.leaveGame}>
                        Back to lobby
                      </button>
                    </div>
                  ) : (
                    <div className="setup-note online-note">
                      <Wifi size={16} strokeWidth={1.5} />
                      <span>You are {myOnlineColor === 'white' ? 'White' : 'Black'}. Every move is checked by the server and the active clock counts down.</span>
                    </div>
                  )}
                  {onlineGame.drawOffers?.[myOnlineColor === 'white' ? 'black' : 'white'] && !onlineGame.finished ? (
                    <div className="draw-offer">
                      <strong>Opponent offers a draw</strong>
                      <div>
                        <button type="button" className="primary-button compact" onClick={online.acceptDraw}>Accept</button>
                        <button type="button" className="secondary-button compact" onClick={online.declineDraw}>Decline</button>
                      </div>
                    </div>
                  ) : null}
                  {onlineGame.drawOffers?.[myOnlineColor] && !onlineGame.finished ? (
                    <div className="setup-note">
                      <Handshake size={16} strokeWidth={1.5} />
                      <span>Draw offer sent. Waiting for a reply.</span>
                    </div>
                  ) : null}
                  <div className="moves-panel">
                    <div className="moves-heading">
                      <span>Move history</span>
                      <span>{onlineGame.moves.length} plies</span>
                    </div>
                    <div className="move-list">
                      {Array.from({ length: Math.ceil(onlineGame.moves.length / 2) }).map((_, index) => (
                        <div className="move-row" key={index}>
                          <span className="move-number">{index + 1}.</span>
                          <span>{onlineGame.moves[index * 2]?.san}</span>
                          <span>{onlineGame.moves[index * 2 + 1]?.san || ''}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="panel-heading">
                    <div>
                      <div className="eyebrow">Rated play</div>
                      <h2>Play real people</h2>
                    </div>
                  </div>
                  <div className="online-clock-card">
                    <div>
                      <label className="field-label">Online game length</label>
                      <span className="field-hint inline">Defaults to 15 minutes. Click the clock to type a custom length.</span>
                    </div>
                    <EditableClock
                      ms={timeControl.initial * 1000}
                    onCommitSeconds={(minutes) => setClockMinutes(minutes, false)}
                      label="Edit online game length in minutes"
                    />
                  </div>
                  <OnlinePanel
                    user={online.user}
                    connected={online.connected}
                    players={online.players}
                    queue={online.queue}
                    queueCount={online.queueCount}
                    outgoingChallenge={online.outgoingChallenge}
                    timeControl={timeControl}
                    setTimeControl={setTimeControl}
                    onOpenAccount={openAccount}
                    onJoinQueue={online.joinQueue}
                    onLeaveQueue={online.leaveQueue}
                    onCreateChallenge={online.createChallenge}
                    onCancelChallenge={online.cancelChallenge}
                  />
                </>
              )}
            </aside>
          </div>
        ) : null}
      </main>

      {online.incomingChallenge ? (
        <div className="challenge-toast" role="alert">
          <div>
            <span className="eyebrow">Game invite</span>
            <strong>
              {online.incomingChallenge.from.username} invited you to play {online.incomingChallenge.timeControl.label}
            </strong>
          </div>
          <div className="challenge-toast-actions">
            <button type="button" className="secondary-button compact" onClick={() => online.declineChallenge(online.incomingChallenge.id)}>
              Decline
            </button>
            <button type="button" className="primary-button compact" onClick={() => online.acceptChallenge(online.incomingChallenge.id)}>
              <Check size={15} />
              <span>Accept</span>
            </button>
          </div>
        </div>
      ) : null}

      {toast ? (
        <div className="toast" key={toast.id} role="status">
          {toast.text}
        </div>
      ) : null}

      <AccountDialog
        open={accountOpen}
        initialMode={accountInitialMode}
        onClose={() => setAccountOpen(false)}
        onLogin={online.login}
        onRegister={online.register}
      />
    </div>
  );
}
