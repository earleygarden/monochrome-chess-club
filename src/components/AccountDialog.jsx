import { useEffect, useState } from 'react';
import { ArrowRight, Lock, UserRound, X } from 'lucide-react';
import { api } from '../api';

export function AccountDialog({ open, initialMode, onClose, onLogin, onRegister }) {
  const [mode, setMode] = useState(initialMode || 'login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setMode(initialMode || 'login');
    setPassword('');
    setConfirm('');
    setError('');
    setLoading(false);
  }, [initialMode, open]);

  if (!open) return null;

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    if (mode === 'register' && password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      if (mode === 'login') await onLogin(username.trim(), password);
      else await onRegister(username.trim(), password);
      setUsername('');
      setPassword('');
      setConfirm('');
      onClose();
    } catch (err) {
      setError(err.message || 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <section
        className="account-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={mode === 'login' ? 'Sign in' : 'Create account'}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          className="icon-button dialog-close"
          onClick={onClose}
          aria-label="Close"
        >
          <X size={17} />
        </button>
        <div className="dialog-kicker">Player account</div>
        <h2>{mode === 'login' ? 'Welcome back' : 'Create your chess profile'}</h2>
        <p className="dialog-copy">
          {mode === 'login'
            ? 'Sign in for timed online games with Glicko and Elo ratings.'
            : 'New players start at 1500 Glicko, 1500 Elo, and RD 350.'}
        </p>
        <div className="segmented account-tabs" role="tablist">
          <button
            type="button"
            className={mode === 'login' ? 'active' : ''}
            onClick={() => {
              setMode('login');
              setError('');
            }}
          >
            Sign in
          </button>
          <button
            type="button"
            className={mode === 'register' ? 'active' : ''}
            onClick={() => {
              setMode('register');
              setError('');
            }}
          >
            Register
          </button>
        </div>
        <form onSubmit={submit} className="account-form">
          <label>
            <span>Username</span>
            <div className="input-shell">
              <UserRound size={16} />
              <input
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                autoComplete="username"
                placeholder="2-16 letters, numbers, _ or -"
                minLength={2}
                maxLength={16}
                required
                autoFocus
              />
            </div>
          </label>
          <label>
            <span>Password</span>
            <div className="input-shell">
              <Lock size={16} />
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                placeholder="At least 6 characters"
                minLength={6}
                maxLength={72}
                required
              />
            </div>
          </label>
          {mode === 'register' ? (
            <label>
              <span>Confirm password</span>
              <div className="input-shell">
                <Lock size={16} />
                <input
                  type="password"
                  value={confirm}
                  onChange={(event) => setConfirm(event.target.value)}
                  autoComplete="new-password"
                  placeholder="Enter password again"
                  minLength={6}
                  maxLength={72}
                  required
                />
              </div>
            </label>
          ) : null}
          {error ? <div className="form-error">{error}</div> : null}
          <button type="submit" className="primary-button wide" disabled={loading}>
            <span>
              {loading
                ? 'Please wait'
                : mode === 'login'
                  ? 'Sign in'
                  : 'Create account'}
            </span>
            <ArrowRight size={17} />
          </button>
        </form>
      </section>
    </div>
  );
}
