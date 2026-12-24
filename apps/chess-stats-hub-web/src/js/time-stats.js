// ============================================================================
// Game Clock & Time-Spent Analytics (Thinking vs. Waiting + Phase Pacing)
// ============================================================================

export function parseClockTokenToSec(str) {
  if (!str || typeof str !== 'string') return null;
  const parts = str.trim().split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return null;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 1) return parts[0];
  return null;
}

export function parseTimeControlSec(tcRaw) {
  if (!tcRaw || typeof tcRaw !== 'string') return { initialSec: null, incSec: 0, isDaily: false };
  const s = tcRaw.trim();
  if (s.includes('/') || s === '-' || s.toLowerCase() === 'daily') {
    return { initialSec: null, incSec: 0, isDaily: true };
  }
  const m = s.match(/^(\d+)(?:\+(\d+))?$/);
  if (!m) return { initialSec: null, incSec: 0, isDaily: false };
  const initialSec = parseInt(m[1], 10);
  const incSec = m[2] ? parseInt(m[2], 10) : 0;
  if (!Number.isFinite(initialSec) || initialSec <= 0) return { initialSec: null, incSec: 0, isDaily: false };
  if (initialSec >= 86400) return { initialSec, incSec, isDaily: true };
  return { initialSec, incSec, isDaily: false };
}

export function extractTimeStatsFromClocks(clocksSec, initialSec, incSec, myColor) {
  if (!Array.isArray(clocksSec) || clocksSec.length < 2 || !initialSec || initialSec <= 0) {
    return null;
  }

  let prevW = initialSec;
  let prevB = initialSec;
  let myThinkSec = 0;
  let oppWaitSec = 0;
  let myMoves = 0;
  let oppMoves = 0;

  const myPhaseSec = [0, 0, 0];
  const myPhaseMoves = [0, 0, 0];
  const oppPhaseSec = [0, 0, 0];
  const oppPhaseMoves = [0, 0, 0];
  const maxSaneMoveSec = initialSec + incSec * 2 + 120;

  for (let i = 0; i < clocksSec.length; i++) {
    const curr = clocksSec[i];
    if (curr === null || !Number.isFinite(curr) || curr < 0) continue;

    const isWhitePly = i % 2 === 0;
    const moveNum = Math.floor(i / 2) + 1;
    const phaseIdx = moveNum <= 10 ? 0 : moveNum <= 30 ? 1 : 2;
    const prev = isWhitePly ? prevW : prevB;

    let spent;
    if (i < 2) {
      // On move 1, some platforms add increment after the move while others don't start clock until move 1
      spent = curr > initialSec ? Math.max(0, initialSec + incSec - curr) : Math.max(0, initialSec - curr);
    } else {
      spent = Math.max(0, prev + incSec - curr);
    }

    if (spent > maxSaneMoveSec) spent = 0;

    if (isWhitePly) prevW = curr;
    else prevB = curr;

    const isMine = myColor === 'white' ? isWhitePly : !isWhitePly;
    if (isMine) {
      myThinkSec += spent;
      myMoves++;
      myPhaseSec[phaseIdx] += spent;
      myPhaseMoves[phaseIdx]++;
    } else {
      oppWaitSec += spent;
      oppMoves++;
      oppPhaseSec[phaseIdx] += spent;
      oppPhaseMoves[phaseIdx]++;
    }
  }

  const totalSec = myThinkSec + oppWaitSec;
  if (totalSec <= 0 && myMoves === 0) return null;

  return {
    source: 'clocks',
    myThinkSec: Math.round(myThinkSec * 10) / 10,
    oppWaitSec: Math.round(oppWaitSec * 10) / 10,
    totalSec: Math.round(totalSec * 10) / 10,
    myMoves,
    oppMoves,
    phases: {
      mySec: myPhaseSec.map((v) => Math.round(v * 10) / 10),
      myMoves: myPhaseMoves,
      oppSec: oppPhaseSec.map((v) => Math.round(v * 10) / 10),
      oppMoves: oppPhaseMoves
    }
  };
}

function parsePgnWallClockSec(pgn) {
  if (!pgn || typeof pgn !== 'string') return null;
  const getTag = (tag) => {
    const m = pgn.match(new RegExp(`\\[${tag}\\s+"([^"]+)"\\]`));
    return m ? m[1] : '';
  };
  const startDate = (getTag('UTCDate') || getTag('Date')).replace(/\./g, '-');
  const startTime = getTag('StartTime') || getTag('UTCTime');
  const endDate = (getTag('EndDate') || startDate).replace(/\./g, '-');
  const endTime = getTag('EndTime');
  if (!startDate || !startTime || !endDate || !endTime) return null;
  const sMs = Date.parse(`${startDate}T${startTime}Z`);
  const eMs = Date.parse(`${endDate}T${endTime}Z`);
  if (!Number.isFinite(sMs) || !Number.isFinite(eMs) || eMs < sMs) return null;
  const sec = (eMs - sMs) / 1000;
  return sec >= 0 && sec <= 14400 ? Math.round(sec) : null;
}

export function parsePgnTimeStats(pgn, timeControl, myColor, timeClass) {
  if (timeClass === 'daily' || !pgn || typeof pgn !== 'string') return null;

  const tcHeaderMatch = pgn.match(/\[TimeControl\s+"([^"]+)"\]/);
  const tcParsed = parseTimeControlSec(tcHeaderMatch ? tcHeaderMatch[1] : timeControl);
  if (tcParsed.isDaily) return null;

  const clocksSec = [];
  const clkRe = /\[%clk\s+([0-9:.]+)\]/g;
  let m;
  while ((m = clkRe.exec(pgn)) !== null) {
    const sec = parseClockTokenToSec(m[1]);
    if (sec !== null) clocksSec.push(sec);
  }

  if (clocksSec.length >= 2 && tcParsed.initialSec) {
    const stats = extractTimeStatsFromClocks(clocksSec, tcParsed.initialSec, tcParsed.incSec, myColor);
    if (stats) return stats;
  }

  const wallSec = parsePgnWallClockSec(pgn);
  if (wallSec !== null && wallSec > 0) {
    return {
      source: 'wallclock',
      myThinkSec: null,
      oppWaitSec: null,
      totalSec: wallSec,
      myMoves: 0,
      oppMoves: 0,
      phases: null
    };
  }
  return null;
}

export function parseLichessTimeStats(g, myColor, timeClass) {
  if (timeClass === 'daily' || !g) return null;

  if (Array.isArray(g.clocks) && g.clocks.length >= 2 && g.clock && g.clock.initial > 0) {
    const clocksSec = g.clocks.map((cs) => Number(cs) / 100);
    const stats = extractTimeStatsFromClocks(clocksSec, Number(g.clock.initial), Number(g.clock.increment) || 0, myColor);
    if (stats) return stats;
  }

  if (g.createdAt && g.lastMoveAt && g.lastMoveAt >= g.createdAt) {
    const sec = Math.round((g.lastMoveAt - g.createdAt) / 1000);
    if (sec > 0 && sec <= 14400) {
      return {
        source: 'wallclock',
        myThinkSec: null,
        oppWaitSec: null,
        totalSec: sec,
        myMoves: 0,
        oppMoves: 0,
        phases: null
      };
    }
  }
  return null;
}

// Lazily computes & caches timeStats for older already-synced Chess.com/PGN games
export function getGameTimeStats(game) {
  if (!game || game.timeClass === 'daily') return null;
  if (game.timeStats !== undefined) return game.timeStats;
  const computed = parsePgnTimeStats(game.pgn, game.timeControl, game.color, game.timeClass);
  game.timeStats = computed;
  return computed;
}

export function getGameStartTimeMs(game) {
  if (!game || !Number.isFinite(game.endTime)) return 0;
  const ts = getGameTimeStats(game);
  if (ts && Number.isFinite(ts.totalSec) && ts.totalSec > 0) {
    return game.endTime - ts.totalSec * 1000;
  }
  return game.endTime;
}

export function getBreakBetweenGamesMs(prevGame, currGame) {
  if (!prevGame || !currGame) return Infinity;
  const currStart = getGameStartTimeMs(currGame);
  return Math.max(0, currStart - prevGame.endTime);
}

export function formatDuration(totalSec) {
  if (!Number.isFinite(totalSec) || totalSec <= 0) return '0s';
  const s = Math.round(totalSec);
  const hours = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hours > 0) return `${hours}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

export function formatMoveSeconds(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return '—';
  if (sec >= 60) {
    const m = Math.floor(sec / 60);
    const s = Math.round(sec % 60);
    return `${m}m ${s}s`;
  }
  return `${sec.toFixed(1)}s`;
}
