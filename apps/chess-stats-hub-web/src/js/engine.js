// ============================================================================
// Client-Side Stockfish UCI Web Worker Engine (MultiPV=3, Zero-Backend)
// ============================================================================

const STOCKFISH_CDNS = [
  'https://cdnjs.cloudflare.com/ajax/libs/stockfish.js/10.0.2/stockfish.js',
  'https://cdn.jsdelivr.net/npm/stockfish.js@10.0.2/stockfish.js'
];

export class StockfishEngine {
  constructor() {
    this.worker = null;
    this.workerBlobUrl = null;
    this.ready = false;
    this.loading = false;
    this.failed = false;
    this.currentFen = null;
    this.currentTurn = 'w';
    this.lines = new Map();
    this.onUpdate = null;
    this.onStatus = null;
    this.pendingSearch = null;
    this.debounceTimer = null;
  }

  init() {
    if (this.worker || this.loading) return;
    this.loading = true;
    this.failed = false;
    this._emitStatus('loading', 'Loading Stockfish…');
    this._tryLoadCdn(0);
  }

  _tryLoadCdn(index) {
    if (index >= STOCKFISH_CDNS.length) {
      this.loading = false;
      this.failed = true;
      this._emitStatus('error', 'Engine unavailable offline');
      return;
    }

    const url = STOCKFISH_CDNS[index];
    const bootstrap = `
      try {
        importScripts('${url}');
      } catch (err) {
        self.postMessage('__SF_LOAD_ERROR__:' + (err && err.message ? err.message : String(err)));
      }
    `;

    try {
      const blob = new Blob([bootstrap], { type: 'application/javascript' });
      const blobUrl = URL.createObjectURL(blob);
      const worker = new Worker(blobUrl);

      let settled = false;
      const failAndRetry = () => {
        if (settled) return;
        settled = true;
        try { worker.terminate(); } catch (e) {}
        URL.revokeObjectURL(blobUrl);
        this.worker = null;
        this.workerBlobUrl = null;
        this._tryLoadCdn(index + 1);
      };

      const timeout = setTimeout(() => {
        if (!settled && !this.ready) failAndRetry();
      }, 9000);

      worker.onerror = () => {
        clearTimeout(timeout);
        failAndRetry();
      };

      worker.onmessage = (evt) => {
        const line = typeof evt.data === 'string' ? evt.data.trim() : '';
        if (!line) return;
        if (line.startsWith('__SF_LOAD_ERROR__')) {
          clearTimeout(timeout);
          failAndRetry();
          return;
        }
        if (line === 'uciok') {
          settled = true;
          clearTimeout(timeout);
          worker.postMessage('setoption name MultiPV value 3');
          worker.postMessage('isready');
          return;
        }
        if (line === 'readyok') {
          this.loading = false;
          this.ready = true;
          this._emitStatus('ready', 'Stockfish ready');
          if (this.pendingSearch) {
            const { fen, depth } = this.pendingSearch;
            this.pendingSearch = null;
            this._runSearch(fen, depth);
          }
          return;
        }
        this._handleInfoLine(line);
      };

      this.worker = worker;
      this.workerBlobUrl = blobUrl;
      worker.postMessage('uci');
    } catch (err) {
      this._tryLoadCdn(index + 1);
    }
  }

  evaluate(fen, depth = 15) {
    if (!fen) return;
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      if (!this.worker && !this.loading && !this.failed) {
        this.pendingSearch = { fen, depth };
        this.init();
        return;
      }
      if (!this.ready) {
        this.pendingSearch = { fen, depth };
        return;
      }
      this._runSearch(fen, depth);
    }, 90);
  }

  stop() {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.pendingSearch = null;
    if (this.worker && this.ready) {
      this.worker.postMessage('stop');
    }
  }

  destroy() {
    this.stop();
    if (this.worker) {
      try { this.worker.terminate(); } catch (e) {}
      this.worker = null;
    }
    if (this.workerBlobUrl) {
      URL.revokeObjectURL(this.workerBlobUrl);
      this.workerBlobUrl = null;
    }
    this.ready = false;
    this.loading = false;
  }

  _runSearch(fen, depth) {
    if (!this.worker || !this.ready) return;
    this.currentFen = fen;
    const fenParts = fen.split(' ');
    this.currentTurn = fenParts[1] === 'b' ? 'b' : 'w';
    this.lines.clear();
    this.worker.postMessage('stop');
    this.worker.postMessage(`position fen ${fen}`);
    this.worker.postMessage(`go depth ${depth}`);
    this._emitStatus('thinking', 'Analyzing…');
  }

  _handleInfoLine(line) {
    if (line.startsWith('bestmove')) {
      this._emitStatus('ready', 'Analysis complete');
      return;
    }
    if (!line.startsWith('info ') || !line.includes(' pv ') || !line.includes(' score ')) return;

    const depthMatch = line.match(/\bdepth\s+(\d+)/);
    const multipvMatch = line.match(/\bmultipv\s+(\d+)/);
    const scoreMatch = line.match(/\bscore\s+(cp|mate)\s+(-?\d+)/);
    const pvMatch = line.match(/\bpv\s+(.+)$/);
    if (!scoreMatch || !pvMatch) return;

    const depth = depthMatch ? parseInt(depthMatch[1], 10) : 0;
    const multipv = multipvMatch ? parseInt(multipvMatch[1], 10) : 1;
    const scoreType = scoreMatch[1];
    const rawVal = parseInt(scoreMatch[2], 10);
    // Normalize score to White's perspective (+ = White better, - = Black better)
    const sign = this.currentTurn === 'b' ? -1 : 1;
    const whiteVal = rawVal * sign;
    const pvMoves = pvMatch[1].trim().split(/\s+/);

    this.lines.set(multipv, {
      multipv,
      depth,
      scoreType,
      scoreCp: scoreType === 'cp' ? whiteVal : null,
      mate: scoreType === 'mate' ? whiteVal : null,
      pv: pvMoves,
      bestMoveUci: pvMoves[0] || null
    });

    const sortedLines = Array.from(this.lines.values()).sort((a, b) => a.multipv - b.multipv);
    const top = sortedLines[0];
    if (!top) return;

    if (typeof this.onUpdate === 'function') {
      this.onUpdate({
        fen: this.currentFen,
        depth: top.depth,
        scoreType: top.scoreType,
        scoreCp: top.scoreCp,
        mate: top.mate,
        bestMoveUci: top.bestMoveUci,
        lines: sortedLines
      });
    }
  }

  _emitStatus(kind, text) {
    if (typeof this.onStatus === 'function') {
      this.onStatus(kind, text);
    }
  }
}

export function formatEvalScore(scoreCp, mate) {
  if (mate !== null && mate !== undefined) {
    return `${mate > 0 ? '+' : '-'}M${Math.abs(mate)}`;
  }
  if (scoreCp === null || scoreCp === undefined) return '0.0';
  const pawns = scoreCp / 100;
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(1)}`;
}

// Convert centipawns / mate into White's visual percentage for the eval bar (5% to 95%)
export function evalToWhitePercent(scoreCp, mate) {
  if (mate !== null && mate !== undefined) {
    return mate > 0 ? 100 : 0;
  }
  if (scoreCp === null || scoreCp === undefined) return 50;
  // Smooth logistic curve similar to Lichess
  const winProb = 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * scoreCp)) - 1);
  return Math.max(4, Math.min(96, winProb));
}

function createSinglePvWorker(cdnIndex = 0) {
  return new Promise((resolve, reject) => {
    if (cdnIndex >= STOCKFISH_CDNS.length) {
      reject(new Error('Stockfish engine unavailable'));
      return;
    }
    const url = STOCKFISH_CDNS[cdnIndex];
    const bootstrap = `
      try {
        importScripts('${url}');
      } catch (err) {
        self.postMessage('__SF_LOAD_ERROR__:' + (err && err.message ? err.message : String(err)));
      }
    `;
    let worker = null;
    let blobUrl = null;
    let settled = false;

    const cleanupAndRetry = () => {
      if (settled) return;
      settled = true;
      try { worker?.terminate(); } catch {}
      if (blobUrl) URL.revokeObjectURL(blobUrl);
      createSinglePvWorker(cdnIndex + 1).then(resolve, reject);
    };

    try {
      const blob = new Blob([bootstrap], { type: 'application/javascript' });
      blobUrl = URL.createObjectURL(blob);
      worker = new Worker(blobUrl);

      const timer = setTimeout(() => {
        if (!settled) cleanupAndRetry();
      }, 9000);

      worker.onerror = () => {
        clearTimeout(timer);
        cleanupAndRetry();
      };

      worker.onmessage = (evt) => {
        const line = typeof evt.data === 'string' ? evt.data.trim() : '';
        if (!line) return;
        if (line.startsWith('__SF_LOAD_ERROR__')) {
          clearTimeout(timer);
          cleanupAndRetry();
          return;
        }
        if (line === 'uciok') {
          worker.postMessage('setoption name MultiPV value 1');
          worker.postMessage('isready');
          return;
        }
        if (line === 'readyok') {
          settled = true;
          clearTimeout(timer);
          resolve({ worker, blobUrl });
        }
      };

      worker.postMessage('uci');
    } catch {
      cleanupAndRetry();
    }
  });
}

function evalSingleFenOnWorker(worker, fen, depth) {
  return new Promise((resolve) => {
    const turn = fen.split(' ')[1] === 'b' ? 'b' : 'w';
    const sign = turn === 'b' ? -1 : 1;
    let latest = { scoreCp: 0, mate: null, bestMoveUci: null, pv: [] };

    const timer = setTimeout(() => {
      worker.postMessage('stop');
      resolve(latest);
    }, 4500);

    worker.onmessage = (evt) => {
      const line = typeof evt.data === 'string' ? evt.data.trim() : '';
      if (!line) return;
      if (line.startsWith('info ') && line.includes(' score ') && line.includes(' pv ')) {
        const scoreMatch = line.match(/\bscore\s+(cp|mate)\s+(-?\d+)/);
        const pvMatch = line.match(/\bpv\s+(.+)$/);
        if (scoreMatch && pvMatch) {
          const scoreType = scoreMatch[1];
          const whiteVal = parseInt(scoreMatch[2], 10) * sign;
          const pv = pvMatch[1].trim().split(/\s+/);
          latest = {
            scoreCp: scoreType === 'cp' ? whiteVal : null,
            mate: scoreType === 'mate' ? whiteVal : null,
            bestMoveUci: pv[0] || null,
            pv
          };
        }
      } else if (line.startsWith('bestmove')) {
        clearTimeout(timer);
        const bm = line.split(/\s+/)[1];
        if (!latest.bestMoveUci && bm && bm !== '(none)') {
          latest.bestMoveUci = bm;
        }
        resolve(latest);
      }
    };

    worker.postMessage(`position fen ${fen}`);
    worker.postMessage(`go depth ${depth}`);
  });
}

/**
 * Fast client-side Stockfish scan over a game's FEN positions (MultiPV=1).
 * Returns an array of evaluations aligned 1:1 with `fens`, or null if unavailable.
 */
export async function scanGameWithStockfish(fens, { depth = 10, onProgress } = {}) {
  if (!Array.isArray(fens) || fens.length === 0) return null;
  let handle = null;
  try {
    handle = await createSinglePvWorker(0);
    const results = [];
    for (let i = 0; i < fens.length; i++) {
      const ev = await evalSingleFenOnWorker(handle.worker, fens[i], depth);
      results.push(ev);
      if (typeof onProgress === 'function') {
        onProgress(i + 1, fens.length);
      }
    }
    return results;
  } catch {
    return null;
  } finally {
    if (handle) {
      try { handle.worker.terminate(); } catch {}
      if (handle.blobUrl) URL.revokeObjectURL(handle.blobUrl);
    }
  }
}
