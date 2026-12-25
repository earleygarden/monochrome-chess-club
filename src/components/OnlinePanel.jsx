import { useMemo, useState } from 'react';
import {
  Clock3,
  Crown,
  LogIn,
  Swords,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { TIME_PRESETS, isSameTimeControl } from '../../shared/timeControls.js';

const TIME_OPTIONS = TIME_PRESETS;

export function OnlinePanel({
  user,
  connected,
  players,
  queue,
  queueCount,
  outgoingChallenge,
  timeControl,
  setTimeControl,
  onOpenAccount,
  onJoinQueue,
  onLeaveQueue,
  onCreateChallenge,
  onCancelChallenge,
}) {
  const [filter, setFilter] = useState('online');
  const [search, setSearch] = useState('');

  const visiblePlayers = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return players
      .filter((player) => player.id !== user?.id)
      .filter((player) => (filter === 'online' ? player.online : true))
      .filter((player) => {
        if (!needle) return true;
        return (
          player.username.toLowerCase().includes(needle) ||
          String(player.rating).includes(needle)
        );
      });
  }, [filter, players, search, user?.id]);

  if (!user) {
    return (
      <div className="online-locked">
        <div className="panel-icon">
          <Users size={23} strokeWidth={1.5} />
        </div>
        <h3>Sign in to play real people</h3>
        <p>
          Online games include live clocks, disconnect grace time, draw offers, resignations, and rated Glicko and Elo updates.
        </p>
        <button
          type="button"
          className="primary-button wide"
          onClick={() => onOpenAccount('login')}
        >
          <LogIn size={16} />
          <span>Sign in / Register</span>
        </button>
      </div>
    );
  }

  if (queue) {
    return (
      <div className="queue-state">
        <div className="queue-radar" aria-hidden="true">
          <span />
          <Swords size={24} strokeWidth={1.4} />
        </div>
        <div className="eyebrow">Searching for an opponent</div>
        <h3>{queue.timeControl.label}</h3>
        <p>
          {queueCount} {queueCount === 1 ? 'player is' : 'players are'} waiting in the lobby. Colors are assigned randomly at match start.
        </p>
        <div className="queue-actions">
          <button
            type="button"
            className="secondary-button wide"
            onClick={onLeaveQueue}
          >
            Cancel search
          </button>
        </div>
      </div>
    );
  }

  if (outgoingChallenge) {
    return (
      <div className="queue-state">
        <div className="panel-icon">
          <Clock3 size={23} strokeWidth={1.5} />
        </div>
        <div className="eyebrow">Waiting for a reply</div>
        <h3>{outgoingChallenge.to.username}</h3>
        <p>
          Sent {outgoingChallenge.timeControl.label} to {outgoingChallenge.to.username}. The invite expires in 30 seconds.
        </p>
        <button
          type="button"
          className="secondary-button wide"
          onClick={() => onCancelChallenge(outgoingChallenge.id)}
        >
          <X size={15} />
          <span>Cancel invite</span>
        </button>
      </div>
    );
  }

  const onlineCount = players.filter((player) => player.online).length;

  return (
    <div className="online-panel">
      <div className="lobby-status-row">
        <span className={`connection-pill ${connected ? 'is-online' : ''}`}>
          {connected ? <Wifi size={13} /> : <WifiOff size={13} />}
          {connected ? 'Live lobby connected' : 'Reconnecting to lobby'}
        </span>
        <span className="lobby-count">{onlineCount} online</span>
      </div>

      <div className="field-group">
        <label className="field-label">Game time control</label>
        <div className="time-options">
          {TIME_OPTIONS.map((option) => (
            <button
              type="button"
              key={option.id}
              className={isSameTimeControl(timeControl, option) ? 'active' : ''}
              onClick={() => setTimeControl(option)}
              title={option.name}
            >
              <strong>{option.label}</strong>
              <span>{option.name.split(' ')[0]} {option.name.split(' ')[1]}</span>
            </button>
          ))}
        </div>
      </div>

      <button
        type="button"
        className="primary-button wide match-button"
        onClick={() => onJoinQueue(timeControl)}
        disabled={!connected}
      >
        <Swords size={17} />
        <span>Find a match</span>
      </button>

      <div className="lobby-divider">
        <span>or invite a player</span>
      </div>

      <div className="player-tools">
        <div className="mini-segmented">
          <button
            type="button"
            className={filter === 'online' ? 'active' : ''}
            onClick={() => setFilter('online')}
          >
            Online
          </button>
          <button
            type="button"
            className={filter === 'all' ? 'active' : ''}
            onClick={() => setFilter('all')}
          >
            All
          </button>
        </div>
        <input
          className="search-input"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search player or rating"
          aria-label="Search players"
        />
      </div>

      <div className="player-list">
        {visiblePlayers.length ? (
          visiblePlayers.slice(0, 12).map((player) => (
            <div className="player-row" key={player.id}>
              <span className="presence-dot" data-online={player.online} />
              <span className="player-token small">
                {player.username.slice(0, 1).toUpperCase()}
              </span>
              <div className="player-meta">
                <strong>{player.username}</strong>
                <span>
                  G {player.rating} · Elo {player.eloRating ?? 1500} · RD {player.rd}
                </span>
              </div>
              <button
                type="button"
                className="challenge-button"
                disabled={!player.online || !connected}
                onClick={() => onCreateChallenge(player.id, timeControl)}
              >
                {player.online ? 'Invite' : 'Offline'}
              </button>
            </div>
          ))
        ) : (
          <div className="empty-player-list">
            {filter === 'online'
              ? 'No other players are online right now. Start matchmaking and wait for someone to join.'
              : 'No players match your search.'}
          </div>
        )}
      </div>
    </div>
  );
}
