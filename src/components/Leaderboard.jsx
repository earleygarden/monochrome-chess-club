import { useEffect, useState } from 'react';
import { RefreshCw, Trophy } from 'lucide-react';
import { api } from '../api';

export function Leaderboard({ currentUserId, refreshKey }) {
  const [players, setPlayers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await api.leaderboard();
      setPlayers(data.players || []);
    } catch (err) {
      setError(err.message || 'Could not load the leaderboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [refreshKey]);

  return (
    <section className="leaderboard-view" aria-label="Glicko and Elo leaderboard">
      <header className="view-header">
        <div>
          <div className="eyebrow">GLICKO-2 + ELO LADDER</div>
          <h1>Player Leaderboard</h1>
          <p>Both Glicko-2 and Elo update after every rated online game.</p>
        </div>
        <button type="button" className="secondary-button" onClick={load}>
          <RefreshCw size={15} />
          <span>Refresh</span>
        </button>
      </header>

      <div className="rating-explainer">
        <div>
          <strong>Glicko</strong>
          <span>Primary rating with rating deviation. Starts at 1500.</span>
        </div>
        <div>
          <strong>RD</strong>
          <span>Rating deviation. Lower means a more established rating.</span>
        </div>
        <div>
          <strong>Elo</strong>
          <span>Independent chess Elo using a K-factor based on games played.</span>
        </div>
      </div>

      <div className="table-shell">
        {loading ? (
          <div className="empty-state compact">Loading the ladder...</div>
        ) : error ? (
          <div className="empty-state compact error-text">{error}</div>
        ) : players.length === 0 ? (
          <div className="empty-state compact">
            <Trophy size={22} strokeWidth={1.5} />
            <span>No players yet. Register and finish an online game to appear here.</span>
          </div>
        ) : (
          <table className="leaderboard-table">
            <thead>
              <tr>
                <th>Rank</th>
                <th>Player</th>
                <th>Glicko</th>
                <th>Elo</th>
                <th>RD</th>
                <th>W / D / L</th>
                <th>Games</th>
              </tr>
            </thead>
            <tbody>
              {players.map((player) => (
                <tr
                  key={player.id}
                  className={player.id === currentUserId ? 'is-me' : ''}
                >
                  <td>
                    <span className={`rank-badge rank-${player.rank}`}>
                      {String(player.rank).padStart(2, '0')}
                    </span>
                  </td>
                  <td className="player-cell">
                    <span className="player-token">
                      {player.username.slice(0, 1).toUpperCase()}
                    </span>
                    <strong>{player.username}</strong>
                    {player.id === currentUserId ? (
                      <span className="you-tag">You</span>
                    ) : null}
                  </td>
                  <td className="rating-cell">{player.rating}</td>
                  <td className="elo-cell">{player.eloRating ?? 1500}</td>
                  <td className="rd-cell">± {player.rd}</td>
                  <td>
                    {player.wins} / {player.draws} / {player.losses}
                  </td>
                  <td>{player.gamesPlayed}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
