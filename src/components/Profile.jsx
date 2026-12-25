import { useEffect, useState } from 'react';
import { LogOut, RefreshCw } from 'lucide-react';
import { api } from '../api';
import { resultLabel } from '../chessLocal';

export function Profile({ user, onLogout, onOpenAccount, refreshKey, onRefresh }) {
  const [profile, setProfile] = useState(user);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const data = await api.me();
      setProfile(data.user);
    } catch {
      setProfile(user);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user) load();
  }, [refreshKey, user?.id]);

  if (!user) {
    return (
      <section className="profile-view">
        <div className="profile-gate">
          <div className="eyebrow">Player profile</div>
          <h1>Sign in to view your ratings and game history</h1>
          <p>
            Your Glicko rating, Elo rating, RD, and recent games are stored on the server.
          </p>
          <button
            type="button"
            className="primary-button"
            onClick={() => onOpenAccount('login')}
          >
            Sign in / Register
          </button>
        </div>
      </section>
    );
  }

  const shown = profile || user;
  const totalDecided = shown.wins + shown.losses + shown.draws;
  const winRate = totalDecided
    ? Math.round((shown.wins / totalDecided) * 100)
    : 0;

  return (
    <section className="profile-view" aria-label="Player profile">
      <header className="view-header">
        <div>
          <div className="eyebrow">Player profile</div>
          <h1>{shown.username}</h1>
          <p>Ratings update after every rated online game.</p>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="secondary-button"
            onClick={load}
            disabled={loading}
          >
            <RefreshCw size={15} />
            <span>Sync</span>
          </button>
          <button type="button" className="secondary-button" onClick={onLogout}>
            <LogOut size={15} />
            <span>Sign out</span>
          </button>
        </div>
      </header>

      <div className="profile-grid">
        <article className="stat-block featured">
          <div className="stat-label">Glicko Rating</div>
          <div className="stat-value">{shown.rating}</div>
          <div className="stat-note">RD ± {shown.rd}</div>
        </article>
        <article className="stat-block gold">
          <div className="stat-label">Elo Rating</div>
          <div className="stat-value">{shown.eloRating ?? 1500}</div>
          <div className="stat-note">Independent Elo scale</div>
        </article>
        <article className="stat-block">
          <div className="stat-label">Games played</div>
          <div className="stat-value">{shown.gamesPlayed}</div>
          <div className="stat-note">Rated online games</div>
        </article>
        <article className="stat-block">
          <div className="stat-label">Wins / Draws / Losses</div>
          <div className="stat-value small">
            {shown.wins} / {shown.draws} / {shown.losses}
          </div>
          <div className="stat-note">Win rate {winRate}%</div>
        </article>
      </div>

      <div className="history-section">
        <div className="section-title-row">
          <h2>Recent games</h2>
          <span onClick={onRefresh} className="subtle-note">
            Latest 20 games
          </span>
        </div>
        {shown.recentGames?.length ? (
          <div className="history-list">
            {shown.recentGames.map((game) => (
              <div className="history-row" key={game.id}>
                <span className={`outcome-mark outcome-${game.outcome}`}>
                  {game.outcome === 'win'
                    ? 'W'
                    : game.outcome === 'loss'
                      ? 'L'
                      : 'D'}
                </span>
                <div className="history-opponent">
                  <strong>vs {game.opponent}</strong>
                  <span>
                    {game.color === 'white' ? 'White' : 'Black'} ·{' '}
                    {resultLabel(
                      game.outcome === 'win'
                        ? game.color === 'white'
                          ? '1-0'
                          : '0-1'
                        : game.outcome === 'loss'
                          ? game.color === 'white'
                            ? '0-1'
                            : '1-0'
                          : '1/2-1/2',
                      game.termination,
                    )}
                  </span>
                </div>
                <div className="history-rating">
                  {game.ratingAfter != null || game.eloAfter != null ? (
                    <>
                      <strong>
                        G{' '}
                        {game.ratingAfter != null
                          ? `${game.ratingAfter - game.ratingBefore > 0 ? '+' : ''}${game.ratingAfter - game.ratingBefore}`
                          : '—'}
                        {' · '}E{' '}
                        {game.eloAfter != null
                          ? `${game.eloAfter - game.eloBefore > 0 ? '+' : ''}${game.eloAfter - game.eloBefore}`
                          : '—'}
                      </strong>
                      <span>
                        {game.ratingBefore} → {game.ratingAfter}
                        {game.eloAfter != null
                          ? ` · Elo ${game.eloBefore} → ${game.eloAfter}`
                          : ''}
                      </span>
                    </>
                  ) : (
                    <span>Unrated</span>
                  )}
                </div>
                <span className="history-date">
                  {new Date(game.finishedAt).toLocaleDateString('zh-CN', {
                    month: '2-digit',
                    day: '2-digit',
                  })}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty-state">
            No completed online games yet. Sign in and choose Online Match from Play.
          </div>
        )}
      </div>
    </section>
  );
}
