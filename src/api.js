const TOKEN_KEY = 'monochrome_chess_token';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export async function apiRequest(path, options = {}) {
  const token = getToken();
  const headers = { ...(options.headers || {}) };
  if (options.body) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(path, {
    ...options,
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    throw new Error(data?.error || 'Request failed. Please try again.');
  }
  return data;
}

export const api = {
  register: (username, password) =>
    apiRequest('/api/auth/register', {
      method: 'POST',
      body: { username, password },
    }),
  login: (username, password) =>
    apiRequest('/api/auth/login', {
      method: 'POST',
      body: { username, password },
    }),
  logout: () => apiRequest('/api/auth/logout', { method: 'POST' }),
  me: () => apiRequest('/api/me'),
  leaderboard: () => apiRequest('/api/leaderboard'),
  players: () => apiRequest('/api/players'),
};
