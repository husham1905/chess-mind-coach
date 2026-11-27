// Thin UCI wrapper around the Stockfish WASM worker.
// Requests run one at a time. A new request interrupts a running
// `interruptible` search (used for live analysis), which keeps the UI snappy.

export const MATE = 100000;

/** Score as a single number from White's point of view (mates are huge). */
export function scoreValue(s) {
  if (!s) return 0;
  if (s.mate != null) return s.mate > 0 ? MATE - s.mate * 100 : -MATE - s.mate * 100;
  return s.cp;
}

/** Win probability (0-100) for White, the lichess-style logistic curve. */
export function winPct(s) {
  if (s.mate != null) return s.mate > 0 ? 100 : 0;
  const cp = Math.max(-1500, Math.min(1500, s.cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

export function formatScore(s) {
  if (!s) return '…';
  if (s.mate != null) return (s.mate > 0 ? '+' : '-') + 'M' + Math.abs(s.mate);
  const v = s.cp / 100;
  return (v > 0 ? '+' : '') + v.toFixed(1);
}

export class Engine {
  constructor(path) {
    this.worker = new Worker(path);
    this.queue = [];
    this.current = null;
    this.cache = new Map();
    this.options = {};
    this.worker.onmessage = (e) => this._onLine(String(e.data));
    this.worker.onerror = (e) => console.error('Engine error', e);
    this._send('uci');
    this._send('setoption name Hash value 32');
    this._send('isready');
  }

  _send(cmd) {
    this.worker.postMessage(cmd);
  }

  _setOption(name, value) {
    if (this.options[name] === value) return;
    this.options[name] = value;
    this._send(`setoption name ${name} value ${value}`);
  }

  /**
   * Analyse a FEN.
   * opts: depth, movetime, multipv, skill (0-20), interruptible, onInfo(result)
   * Resolves to { fen, bestmove, lines:[{score:{cp|mate} (White POV), pv:[uci], depth}], depth, complete }
   * or null if it was superseded before starting.
   */
  analyze(fen, opts = {}) {
    const o = { depth: 14, multipv: 1, skill: 20, interruptible: false, ...o_(opts) };
    const key = `${fen}|${o.depth}|${o.multipv}|${o.skill}|${o.movetime || ''}`;
    if (o.skill === 20 && !o.movetime && this.cache.has(key)) return Promise.resolve(this.cache.get(key));
    return new Promise((resolve) => {
      const req = { fen, opts: o, key, resolve, lines: [], depth: 0 };
      const cur = this.current;
      if (o.interruptible) {
        // Live analysis: replace any older live request nobody will look at.
        this.queue = this.queue.filter((r) => {
          if (r.opts.interruptible) {
            r.resolve(null);
            return false;
          }
          return true;
        });
        this.queue.push(req);
        if (cur && cur.opts.interruptible && !cur.stopping) {
          cur.stopping = true;
          this._send('stop');
        }
      } else {
        // Priority work (coach, hints): jump ahead of live analysis and
        // pause a running live search, which is resumed afterwards.
        const i = this.queue.findIndex((r) => r.opts.interruptible);
        if (i < 0) this.queue.push(req);
        else this.queue.splice(i, 0, req);
        if (cur && cur.opts.interruptible && !cur.stopping) {
          cur.stopping = true;
          cur.requeue = true;
          this._send('stop');
        }
      }
      this._pump();
    });
  }

  _pump() {
    if (this.current || !this.queue.length) return;
    const r = (this.current = this.queue.shift());
    this.whiteToMove = r.fen.split(' ')[1] === 'w';
    this._setOption('MultiPV', r.opts.multipv);
    this._setOption('Skill Level', r.opts.skill);
    this._send(`position fen ${r.fen}`);
    this._send(r.opts.movetime ? `go movetime ${r.opts.movetime}` : `go depth ${r.opts.depth}`);
  }

  _onLine(line) {
    const r = this.current;
    if (!r) return;
    if (line.startsWith('info') && line.includes(' pv ')) {
      if (line.includes('lowerbound') || line.includes('upperbound')) return;
      const t = line.split(' ');
      const get = (k) => t[t.indexOf(k) + 1];
      const depth = Number(get('depth'));
      const idx = (t.includes('multipv') ? Number(get('multipv')) : 1) - 1;
      const si = t.indexOf('score');
      let score;
      if (t[si + 1] === 'cp') score = { cp: Number(t[si + 2]) };
      else score = { mate: Number(t[si + 2]) };
      if (!this.whiteToMove) {
        if (score.cp != null) score.cp = -score.cp;
        else score.mate = -score.mate;
      }
      const pv = t.slice(t.indexOf('pv') + 1);
      r.lines[idx] = { score, pv, depth };
      if (idx === 0) r.depth = depth;
      if (r.opts.onInfo && !r.stopping) r.opts.onInfo(this._result(r, false));
    } else if (line.startsWith('bestmove')) {
      if (r.requeue) {
        this.current = null;
        Object.assign(r, { lines: [], depth: 0, stopping: false, requeue: false });
        if (this.queue.some((q) => q.opts.interruptible)) r.resolve(null);
        else this.queue.push(r);
        this._pump();
        return;
      }
      const best = line.split(' ')[1];
      const complete = !r.stopping;
      const res = { ...this._result(r, complete), bestmove: best === '(none)' ? null : best };
      if (complete && r.opts.skill === 20 && !r.opts.movetime) this.cache.set(r.key, res);
      this.current = null;
      r.resolve(res);
      this._pump();
    }
  }

  _result(r, complete) {
    return { fen: r.fen, lines: r.lines.filter(Boolean).map((l) => ({ ...l })), depth: r.depth, complete };
  }
}

function o_(x) {
  return Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined));
}
