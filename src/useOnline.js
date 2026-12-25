import { useCallback, useEffect, useRef, useState } from 'react';
import { api, getToken, setToken } from './api';

export function useOnline({ onToast, onOnlineGameFinished, onResumeGame }) {
  const [token, setTokenState] = useState(() => getToken());
  const [user, setUser] = useState(null);
  const [connected, setConnected] = useState(false);
  const [onlineGame, setOnlineGame] = useState(null);
  const [queue, setQueue] = useState(null);
  const [queueCount, setQueueCount] = useState(0);
  const [players, setPlayers] = useState([]);
  const [incomingChallenge, setIncomingChallenge] = useState(null);
  const [outgoingChallenge, setOutgoingChallenge] = useState(null);
  const wsRef = useRef(null);
  const finishedRef = useRef(null);

  const refreshPlayers = useCallback(async () => {
    try {
      const data = await api.players();
      setPlayers(data.players || []);
    } catch {
      // Presence refresh is best-effort.
    }
  }, []);

  const refreshUser = useCallback(async () => {
    if (!getToken()) {
      setUser(null);
      return null;
    }
    try {
      const data = await api.me();
      setUser(data.user);
      return data.user;
    } catch {
      setToken(null);
      setTokenState(null);
      setUser(null);
      return null;
    }
  }, []);

  useEffect(() => {
    refreshPlayers();
    if (token) refreshUser();
  }, [refreshPlayers, refreshUser, token]);

  useEffect(() => {
    if (!token) return undefined;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
    wsRef.current = ws;
    let reconnectTimer = null;

    const connectAuth = () => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'auth', token }));
      }
    };

    ws.addEventListener('open', () => {
      setConnected(true);
      connectAuth();
    });
    ws.addEventListener('close', () => {
      setConnected(false);
      reconnectTimer = window.setTimeout(() => {
        if (getToken()) setTokenState(getToken());
      }, 2500);
    });
    ws.addEventListener('message', (event) => {
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      switch (message.type) {
        case 'auth:ok':
          setUser((prev) => ({ ...prev, ...message.user }));
          if (message.game) {
            setOnlineGame(message.game);
            onResumeGame?.();
          }
          break;
        case 'auth:invalid':
          setToken(null);
          setTokenState(null);
          setUser(null);
          ws.close();
          break;
        case 'queue:waiting':
          setQueue({ timeControl: message.timeControl });
          break;
        case 'queue:count':
          setQueueCount(message.count);
          break;
        case 'queue:left':
          setQueue(null);
          setQueueCount(0);
          break;
        case 'queue:matched':
          setOnlineGame(message.game);
          setQueue(null);
          setQueueCount(0);
          setIncomingChallenge(null);
          setOutgoingChallenge(null);
          onResumeGame?.();
          onToast?.('matched');
          break;
        case 'game:update': {
          setOnlineGame(message.game);
          if (
            message.game.finished &&
            finishedRef.current !== message.game.id
          ) {
            finishedRef.current = message.game.id;
            refreshUser();
            refreshPlayers();
            onOnlineGameFinished?.(message.game);
          }
          break;
        }
        case 'game:none':
          setOnlineGame(null);
          break;
        case 'presence:update':
          refreshPlayers();
          break;
        case 'challenge:incoming':
          setIncomingChallenge(message.challenge);
          break;
        case 'challenge:sent':
          setOutgoingChallenge(message.challenge);
          break;
        case 'challenge:closed':
          setIncomingChallenge((current) =>
            current?.id === message.challengeId ? null : current,
          );
          setOutgoingChallenge((current) =>
            current?.id === message.challengeId ? null : current,
          );
          if (message.reason === 'declined') onToast?.('declined');
          if (message.reason === 'expired') onToast?.('expired');
          break;
        case 'error':
          onToast?.(message.message);
          break;
        default:
          break;
      }
    });

    return () => {
      window.clearTimeout(reconnectTimer);
      ws.close();
      if (wsRef.current === ws) wsRef.current = null;
    };
  }, [
    onOnlineGameFinished,
    onResumeGame,
    onToast,
    refreshPlayers,
    refreshUser,
    token,
  ]);

  const send = useCallback((payload) => {
    const ws = wsRef.current;
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
      return true;
    }
    onToast?.('Connection is not ready yet.');
    return false;
  }, [onToast]);

  const authenticate = useCallback(async (result) => {
    setToken(result.token);
    setTokenState(result.token);
    setUser(result.user);
    try {
      const data = await api.me();
      setUser(data.user);
    } catch {
      setUser(result.user);
    }
  }, []);

  const login = useCallback(
    async (username, password) => {
      const result = await api.login(username, password);
      await authenticate(result);
    },
    [authenticate],
  );

  const register = useCallback(
    async (username, password) => {
      const result = await api.register(username, password);
      await authenticate(result);
    },
    [authenticate],
  );

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // The local session still needs to be cleared.
    }
    setToken(null);
    setTokenState(null);
    setUser(null);
    setOnlineGame(null);
    setQueue(null);
    setPlayers([]);
    wsRef.current?.close();
  }, []);

  const joinQueue = useCallback(
    (timeControl) => {
      setQueueCount(0);
      send({ type: 'queue:join', timeControl });
    },
    [send],
  );
  const leaveQueue = useCallback(
    () => send({ type: 'queue:leave' }),
    [send],
  );
  const createChallenge = useCallback(
    (targetId, timeControl) =>
      send({ type: 'challenge:create', targetId, timeControl }),
    [send],
  );
  const acceptChallenge = useCallback(
    (challengeId) => {
      if (send({ type: 'challenge:accept', challengeId })) {
        setIncomingChallenge(null);
      }
    },
    [send],
  );
  const declineChallenge = useCallback(
    (challengeId) => {
      send({ type: 'challenge:decline', challengeId });
      setIncomingChallenge(null);
    },
    [send],
  );
  const cancelChallenge = useCallback(
    (challengeId) => {
      send({ type: 'challenge:cancel', challengeId });
      setOutgoingChallenge(null);
    },
    [send],
  );
  const sendMove = useCallback(
    (move) => send({ type: 'game:move', ...move }),
    [send],
  );
  const resignGame = useCallback(
    () => send({ type: 'game:resign' }),
    [send],
  );
  const offerDraw = useCallback(
    () => send({ type: 'game:draw:offer' }),
    [send],
  );
  const acceptDraw = useCallback(
    () => send({ type: 'game:draw:accept' }),
    [send],
  );
  const declineDraw = useCallback(
    () => send({ type: 'game:draw:decline' }),
    [send],
  );
  const leaveGame = useCallback(() => {
    send({ type: 'game:leave' });
    setOnlineGame(null);
    finishedRef.current = null;
    refreshPlayers();
    refreshUser();
  }, [refreshPlayers, refreshUser, send]);
  const clearOnlineGame = useCallback(() => {
    setOnlineGame(null);
    finishedRef.current = null;
  }, []);

  return {
    token,
    user,
    connected,
    onlineGame,
    queue,
    queueCount,
    players,
    incomingChallenge,
    outgoingChallenge,
    login,
    register,
    logout,
    joinQueue,
    leaveQueue,
    createChallenge,
    acceptChallenge,
    declineChallenge,
    cancelChallenge,
    sendMove,
    resignGame,
    offerDraw,
    acceptDraw,
    declineDraw,
    leaveGame,
    clearOnlineGame,
    refreshUser,
    refreshPlayers,
  };
}
