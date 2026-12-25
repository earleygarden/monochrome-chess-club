export const DIFFICULTIES = {
  starter: {
    id: 'starter',
    label: 'Starter',
    elo: 500,
    eloLabel: '500 Elo',
    detail: 'Very forgiving. Good for learning how pieces move.',
    skill: 0,
    depth: 1,
    movetime: 140,
  },
  beginner: {
    id: 'beginner',
    label: 'Beginner',
    elo: 800,
    eloLabel: '800 Elo',
    detail: 'Plays basic moves and misses many tactical chances.',
    skill: 2,
    depth: 1,
    movetime: 220,
  },
  casual: {
    id: 'casual',
    label: 'Casual',
    elo: 1100,
    eloLabel: '1100 Elo',
    detail: 'Spots simple captures and one-move threats.',
    skill: 5,
    depth: 2,
    movetime: 380,
  },
  club: {
    id: 'club',
    label: 'Club',
    elo: 1400,
    eloLabel: '1400 Elo',
    detail: 'Solid club-level tactics with short calculations.',
    skill: 9,
    depth: 4,
    movetime: 650,
  },
  intermediate: {
    id: 'intermediate',
    label: 'Intermediate',
    elo: 1700,
    eloLabel: '1700 Elo',
    detail: 'Strong tactics and reliable positional play.',
    skill: 13,
    depth: 6,
    movetime: 900,
  },
  advanced: {
    id: 'advanced',
    label: 'Advanced',
    elo: 2000,
    eloLabel: '2000 Elo',
    detail: 'Deep calculation with few obvious mistakes.',
    skill: 16,
    depth: 8,
    movetime: 1200,
  },
  expert: {
    id: 'expert',
    label: 'Expert',
    elo: 2300,
    eloLabel: '2300 Elo',
    detail: 'Very strong engine play for experienced players.',
    skill: 19,
    depth: 10,
    movetime: 1600,
  },
  master: {
    id: 'master',
    label: 'Master',
    elo: 2600,
    eloLabel: '2600 Elo',
    detail: 'Maximum engine strength. Expect precise punishment.',
    skill: 20,
    depth: 12,
    movetime: 2200,
  },
};

export const DIFFICULTY_LIST = Object.values(DIFFICULTIES).sort(
  (a, b) => a.elo - b.elo,
);

export class StockfishEngine {
  constructor() {
    this.worker = new Worker('/engine/stockfish.wasm.js');
    this.ready = new Promise((resolve, reject) => {
      this.readyResolve = resolve;
      this.readyReject = reject;
      this.readyTimer = window.setTimeout(
        () => reject(new Error('Engine startup timed out.')),
        12000,
      );
    });
    this.pending = null;
    this.readyState = false;
    this.initialized = false;
    this.commandQueue = [];
    this.loadingReady = false;

    this.worker.addEventListener('message', (event) => {
      const line = String(event.data || '').trim();
      this.handleLine(line);
    });
    this.worker.addEventListener('error', () => {
      if (!this.readyState) this.readyReject(new Error('Engine failed to load.'));
      if (this.pending) {
        window.clearTimeout(this.pending.timeout);
        this.pending.reject(new Error('Engine failed while running.'));
        this.pending = null;
      }
    });

    this.post('uci');
  }

  post(command) {
    if (!this.initialized) {
      this.commandQueue.push(command);
      this.flush();
      return;
    }
    this.worker.postMessage(command);
  }

  flush() {
    if (this.initialized || this.loadingReady || this.commandQueue.length === 0) {
      return;
    }
    const command = this.commandQueue.shift();
    this.worker.postMessage(command);
    if (command === 'uci') {
      this.loadingReady = true;
    }
  }

  handleLine(line) {
    if (window.__CHESS_ENGINE_DEBUG__) console.log('SF:', line);
    if (line === 'uciok') {
      this.loadingReady = false;
      this.initialized = true;
      this.post('isready');
      this.flush();
      return;
    }
    if (line === 'readyok' && !this.readyState) {
      this.readyState = true;
      window.clearTimeout(this.readyTimer);
      this.readyResolve();
      this.flush();
      return;
    }
    if (line.startsWith('bestmove') && this.pending) {
      const pending = this.pending;
      this.pending = null;
      window.clearTimeout(pending.timeout);
      const best = line.split(/\s+/)[1];
      if (!best || best === '(none)') {
        pending.reject(new Error('No legal move returned.'));
        return;
      }
      pending.resolve({
        from: best.slice(0, 2),
        to: best.slice(2, 4),
        promotion: best[4] || 'q',
      });
    }
  }

  async findBestMove(fen, difficulty) {
    await this.ready;
    if (this.pending) this.cancel();
    const config = DIFFICULTIES[difficulty] || DIFFICULTIES.casual;
    return new Promise((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        if (this.pending) {
          this.post('stop');
          this.pending = null;
          reject(new Error('Engine response timed out.'));
        }
      }, Math.max(6500, config.movetime * 4));
      this.pending = { resolve, reject, timeout };
      this.post(`setoption name Skill Level value ${config.skill}`);
      this.post(`position fen ${fen}`);
      this.post(`go depth ${config.depth} movetime ${config.movetime}`);
    });
  }

  cancel() {
    if (!this.pending) return;
    window.clearTimeout(this.pending.timeout);
    const pending = this.pending;
    this.pending = null;
    this.post('stop');
    pending.reject(new Error('Cancelled'));
  }

  destroy() {
    this.cancel();
    this.worker.terminate();
  }
}
