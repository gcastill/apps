// ============================================================================
// Chess.com & Lichess API Fetchers, PGN Importer, Sample Data & Sync Engine
// ============================================================================

import { state, callbacks, savePersistedGames } from './state.js';
import { sleep, showToast, refreshIcons } from './utils.js';
import { SAMPLE_PGNS } from './analyzer.js';
import { parsePgnTimeStats, parseLichessTimeStats } from './time-stats.js';

async function fetchWithRetry(url, options = {}, maxRetries = 3) {
  let lastRes = null;
  const fetchOpts = { cache: 'no-store', ...options };
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const res = await fetch(url, fetchOpts);
    lastRes = res;
    if (res.status !== 429 && res.status < 500) {
      return res;
    }
    if (attempt < maxRetries) {
      await sleep(600 * Math.pow(2, attempt));
    }
  }
  return lastRes;
}

function countMovesFromPgn(pgn) {
  if (!pgn || typeof pgn !== 'string') return null;
  const body = pgn.replace(/\[[^\]]*\]/g, ' ').replace(/\{[^}]*\}/g, ' ');
  const matches = body.match(/\b(\d+)\.(?!\.)/g);
  if (!matches || matches.length === 0) return null;
  const last = parseInt(matches[matches.length - 1], 10);
  return Number.isFinite(last) && last > 0 ? last : null;
}

function parseOpeningFromChessCom(game) {
  let eco = '';
  let name = '';
  if (game.pgn) {
    const ecoMatch = game.pgn.match(/\[ECO\s+"([^"]+)"\]/);
    if (ecoMatch) eco = ecoMatch[1];
    const urlMatch = game.pgn.match(/\[ECOUrl\s+"([^"]+)"\]/);
    if (urlMatch) {
      const slug = urlMatch[1].split('/openings/')[1] || '';
      if (slug) {
        name = decodeURIComponent(slug)
          .replace(/-/g, ' ')
          .replace(/\b\d+\.\.\.?\s*[a-zA-Z0-9+#=]+/g, '')
          .replace(/\s+/g, ' ')
          .trim();
      }
    }
  }
  if (!name && game.eco && typeof game.eco === 'string' && game.eco.includes('/openings/')) {
    const slug = game.eco.split('/openings/')[1] || '';
    name = decodeURIComponent(slug).replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
  }
  return { eco: eco || '—', openingName: name || 'Unclassified Opening' };
}

function mapChessComOutcome(myRes, oppRes) {
  const drawSet = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient']);
  if (myRes === 'win') {
    let term = 'other';
    if (oppRes === 'checkmated') term = 'checkmate';
    else if (oppRes === 'resigned') term = 'resignation';
    else if (oppRes === 'timeout') term = 'timeout';
    else if (oppRes === 'abandoned') term = 'abandoned';
    return { result: 'win', termination: term };
  }
  if (drawSet.has(myRes)) {
    return { result: 'draw', termination: 'draw' };
  }
  let term = 'other';
  if (myRes === 'checkmated') term = 'checkmate';
  else if (myRes === 'resigned') term = 'resignation';
  else if (myRes === 'timeout') term = 'timeout';
  else if (myRes === 'abandoned') term = 'abandoned';
  return { result: 'loss', termination: term };
}

function archiveUrlToYm(url) {
  const m = String(url).match(/\/(\d{4})\/(\d{2})$/);
  return m ? Number(m[1]) * 100 + Number(m[2]) : 0;
}

async function fetchChessComAccount(acc, monthsCount, sinceMs = null) {
  const slug = encodeURIComponent(acc.username.trim().toLowerCase());
  const statsRes = await fetchWithRetry(`https://api.chess.com/pub/player/${slug}/stats`);
  if (statsRes.status === 404) {
    throw new Error(`Account "${acc.username}" not found on Chess.com`);
  }
  if (!statsRes.ok) {
    throw new Error(`Chess.com API error (${statsRes.status})`);
  }
  const statsJson = await statsRes.json();

  const archivesRes = await fetchWithRetry(`https://api.chess.com/pub/player/${slug}/games/archives`);
  if (!archivesRes.ok) {
    throw new Error(`Could not fetch game archives (${archivesRes.status})`);
  }
  const archivesJson = await archivesRes.json();
  const archiveUrls = Array.isArray(archivesJson.archives) ? archivesJson.archives : [];

  let recentUrls;
  if (sinceMs) {
    const d = new Date(Math.max(0, sinceMs - 86400000));
    const minYm = d.getUTCFullYear() * 100 + (d.getUTCMonth() + 1);
    recentUrls = archiveUrls.filter((u) => archiveUrlToYm(u) >= minYm).reverse();
    if (recentUrls.length === 0 && archiveUrls.length > 0) {
      recentUrls = [archiveUrls[archiveUrls.length - 1]];
    }
  } else {
    recentUrls = monthsCount > 0 ? archiveUrls.slice(-monthsCount).reverse() : [...archiveUrls].reverse();
  }

  const nowD = new Date();
  const localMonthSuffix = `/${nowD.getFullYear()}/${String(nowD.getMonth() + 1).padStart(2, '0')}`;
  const utcMonthSuffix = `/${nowD.getUTCFullYear()}/${String(nowD.getUTCMonth() + 1).padStart(2, '0')}`;
  const parsedGames = [];
  let skippedMonths = 0;

  for (let i = 0; i < recentUrls.length; i++) {
    const archiveUrl = recentUrls[i];
    const isCurrentMonth = i === 0 || archiveUrl.endsWith(localMonthSuffix) || archiveUrl.endsWith(utcMonthSuffix);
    acc.syncProgress = `${i + 1}/${recentUrls.length} mo`;
    callbacks.renderAccountsGrid();

    let list = null;
    if (!isCurrentMonth && state.archiveCache.has(archiveUrl)) {
      list = state.archiveCache.get(archiveUrl);
    } else {
      if (i > 0) await sleep(220);
      const monthRes = await fetchWithRetry(archiveUrl);
      if (!monthRes.ok) {
        skippedMonths++;
        continue;
      }
      const monthJson = await monthRes.json();
      list = Array.isArray(monthJson.games) ? monthJson.games : [];
      if (!isCurrentMonth) {
        state.archiveCache.set(archiveUrl, list);
      }
    }

    for (const g of list) {
      if (g.rules && g.rules !== 'chess') continue;
      if (!g.white || !g.black) continue;
      const endMs = (g.end_time || 0) * 1000;
      if (sinceMs && endMs < sinceMs) continue;
      const isWhite = (g.white.username || '').toLowerCase() === acc.username.toLowerCase();
      const me = isWhite ? g.white : g.black;
      const opp = isWhite ? g.black : g.white;
      const { result, termination } = mapChessComOutcome(me.result, opp.result);
      const { eco, openingName } = parseOpeningFromChessCom(g);
      const tc = ['rapid', 'blitz', 'bullet', 'daily'].includes(g.time_class) ? g.time_class : 'rapid';
      const moveCount = countMovesFromPgn(g.pgn);
      const rawAcc = g.accuracies ? (isWhite ? g.accuracies.white : g.accuracies.black) : null;
      const myAccuracy = rawAcc !== undefined && rawAcc !== null && Number.isFinite(Number(rawAcc)) ? Number(rawAcc) : null;
      const myColor = isWhite ? 'white' : 'black';
      const timeStats = parsePgnTimeStats(g.pgn, g.time_control || tc, myColor, tc);

      parsedGames.push({
        id: `cc_${g.uuid || g.url || g.end_time + '_' + parsedGames.length}`,
        accountId: acc.id,
        platform: 'chesscom',
        username: acc.username,
        url: g.url || `https://www.chess.com/member/${acc.username}`,
        endTime: (g.end_time || 0) * 1000,
        timeClass: tc,
        timeControl: g.time_control || tc,
        rated: Boolean(g.rated),
        color: myColor,
        myRating: Number(me.rating) || null,
        oppName: opp.username || 'Opponent',
        oppRating: Number(opp.rating) || null,
        result,
        termination,
        eco,
        openingName,
        moves: moveCount,
        myAccuracy,
        timeStats,
        pgn: g.pgn || ''
      });
    }
  }

  const summaryStats = {
    rapid: statsJson.chess_rapid?.last?.rating || null,
    rapidBest: statsJson.chess_rapid?.best?.rating || null,
    blitz: statsJson.chess_blitz?.last?.rating || null,
    bullet: statsJson.chess_bullet?.last?.rating || null,
    daily: statsJson.chess_daily?.last?.rating || null,
    puzzle: statsJson.tactics?.highest?.rating || null,
    puzzleRush: statsJson.puzzle_rush?.best?.score || null
  };

  acc.skippedMonths = skippedMonths;
  return { stats: summaryStats, games: parsedGames };
}

function mapLichessTermination(status, result) {
  if (result === 'draw') return 'draw';
  if (status === 'mate') return 'checkmate';
  if (status === 'resign') return 'resignation';
  if (status === 'outoftime' || status === 'timeout') return 'timeout';
  if (status === 'abandoned') return 'abandoned';
  return 'other';
}

async function fetchLichessAccount(acc, monthsCount, sinceMs = null) {
  const slug = encodeURIComponent(acc.username.trim());
  const userRes = await fetchWithRetry(`https://lichess.org/api/user/${slug}`, {
    headers: { Accept: 'application/json' }
  });
  if (userRes.status === 404) {
    throw new Error(`Account "${acc.username}" not found on Lichess`);
  }
  if (!userRes.ok) {
    throw new Error(`Lichess API error (${userRes.status})`);
  }
  const userJson = await userRes.json();

  const effectiveSince = sinceMs
    ? Math.max(0, sinceMs)
    : monthsCount > 0
      ? Date.now() - monthsCount * 31 * 24 * 60 * 60 * 1000
      : null;
  const sinceParam = effectiveSince ? `since=${effectiveSince}&` : '';
  const maxParam = sinceMs ? 'max=500&' : monthsCount > 0 ? `max=${Math.min(1500, monthsCount * 250)}&` : 'max=5000&';
  const gamesUrl = `https://lichess.org/api/games/user/${slug}?${sinceParam}${maxParam}opening=true&pgnInJson=false&clocks=true&evals=false`;
  acc.syncProgress = sinceMs
    ? `since ${new Date(sinceMs).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
    : monthsCount > 0
      ? `${monthsCount} mo`
      : 'all time';
  callbacks.renderAccountsGrid();

  const gamesRes = await fetchWithRetry(gamesUrl, {
    headers: { Accept: 'application/x-ndjson' }
  });
  if (!gamesRes.ok) {
    throw new Error(`Could not fetch Lichess games (${gamesRes.status})`);
  }

  const rawText = await gamesRes.text();
  const lines = rawText.split('\n').map((l) => l.trim()).filter(Boolean);
  const parsedGames = [];

  for (const line of lines) {
    let g;
    try {
      g = JSON.parse(line);
    } catch (e) {
      continue;
    }
    if (g.variant && g.variant !== 'standard') continue;
    if (g.status === 'aborted' || g.status === 'noStart') continue;
    const whiteId = (g.players?.white?.user?.id || g.players?.white?.user?.name || '').toLowerCase();
    const blackId = (g.players?.black?.user?.id || g.players?.black?.user?.name || '').toLowerCase();
    const targetUser = acc.username.toLowerCase();
    const isWhite = whiteId === targetUser || (blackId !== targetUser && Boolean(g.players?.white?.user));
    const me = isWhite ? g.players?.white : g.players?.black;
    const opp = isWhite ? g.players?.black : g.players?.white;
    const myColor = isWhite ? 'white' : 'black';

    let result = 'draw';
    if (g.winner) {
      result = g.winner === myColor ? 'win' : 'loss';
    }
    const termination = mapLichessTermination(g.status, result);
    let tc = g.speed || 'rapid';
    if (tc === 'correspondence') tc = 'daily';
    if (tc === 'classical' || tc === 'ultraBullet') tc = tc === 'ultraBullet' ? 'bullet' : 'rapid';

    const clockStr = g.clock ? `${Math.round((g.clock.initial || 0) / 60)}+${g.clock.increment || 0}` : tc;
    const timeStats = parseLichessTimeStats(g, myColor, tc);
    parsedGames.push({
      id: `li_${g.id}`,
      accountId: acc.id,
      platform: 'lichess',
      username: acc.username,
      url: `https://lichess.org/${g.id}`,
      endTime: g.lastMoveAt || g.createdAt || Date.now(),
      timeClass: tc,
      timeControl: clockStr,
      rated: Boolean(g.rated),
      color: myColor,
      myRating: Number(me?.rating) || null,
      ratingDiff:
        me?.ratingDiff !== undefined && me?.ratingDiff !== null && Number.isFinite(Number(me.ratingDiff))
          ? Number(me.ratingDiff)
          : null,
      oppName: opp?.user?.name || (opp?.aiLevel ? `Stockfish Lv.${opp.aiLevel}` : 'Anonymous'),
      oppRating: Number(opp?.rating) || null,
      result,
      termination,
      eco: g.opening?.eco || '—',
      openingName: g.opening?.name || 'Unclassified Opening',
      moves: typeof g.moves === 'string' && g.moves.trim() ? Math.ceil(g.moves.trim().split(/\s+/).length / 2) : null,
      myAccuracy: null,
      timeStats,
      pgn: typeof g.moves === 'string' ? g.moves : ''
    });
  }

  const perfs = userJson.perfs || {};
  const summaryStats = {
    rapid: perfs.rapid?.rating || null,
    rapidBest: null,
    blitz: perfs.blitz?.rating || null,
    bullet: perfs.bullet?.rating || null,
    daily: perfs.correspondence?.rating || null,
    puzzle: perfs.puzzle?.rating || null,
    puzzleRush: null
  };

  return { stats: summaryStats, games: parsedGames };
}

export function parsePgnText(text, fileName) {
  const blocks = text.split(/\n\s*\n(?=\[Event)/g).map((b) => b.trim()).filter(Boolean);
  const knownUsers = new Set(state.accounts.map((a) => a.username.toLowerCase()));
  const games = [];

  blocks.forEach((block, idx) => {
    const getTag = (tag) => {
      const m = block.match(new RegExp(`\\[${tag}\\s+"([^"]*)"\\]`));
      return m ? m[1] : '';
    };
    const white = getTag('White') || 'White';
    const black = getTag('Black') || 'Black';
    const resStr = getTag('Result');
    if (!resStr || resStr === '*') return;

    const isWhite = knownUsers.has(white.toLowerCase()) || !knownUsers.has(black.toLowerCase());
    const myColor = isWhite ? 'white' : 'black';
    let result = 'draw';
    if (resStr === '1-0') result = isWhite ? 'win' : 'loss';
    else if (resStr === '0-1') result = isWhite ? 'loss' : 'win';

    const dateStr = (getTag('UTCDate') || getTag('Date') || '').replace(/\./g, '-');
    const timeStr = getTag('UTCTime') || '12:00:00';
    const parsedTs = Date.parse(`${dateStr}T${timeStr}Z`);
    const endTime = Number.isFinite(parsedTs) ? parsedTs : Date.now() - idx * 3600000;

    const termRaw = getTag('Termination').toLowerCase();
    let termination = result === 'draw' ? 'draw' : 'other';
    if (termRaw.includes('checkmate') || termRaw.includes('mate')) termination = 'checkmate';
    else if (termRaw.includes('resign')) termination = 'resignation';
    else if (termRaw.includes('time')) termination = 'timeout';

    const site = getTag('Site');
    const platform = site.includes('lichess') ? 'lichess' : 'chesscom';
    const tcRaw = getTag('TimeControl') || '600';
    const baseSec = parseInt(tcRaw.split('+')[0], 10) || 600;
    let timeClass = 'rapid';
    if (baseSec < 180) timeClass = 'bullet';
    else if (baseSec < 480) timeClass = 'blitz';
    else if (baseSec >= 86400) timeClass = 'daily';

    games.push({
      id: `pgn_${fileName}_${idx}_${endTime}`,
      accountId: 'pgn:imported',
      platform,
      username: isWhite ? white : black,
      url: site.startsWith('http') ? site : '',
      endTime,
      timeClass,
      timeControl: tcRaw,
      rated: true,
      color: myColor,
      myRating: parseInt(getTag(isWhite ? 'WhiteElo' : 'BlackElo'), 10) || null,
      oppName: isWhite ? black : white,
      oppRating: parseInt(getTag(isWhite ? 'BlackElo' : 'WhiteElo'), 10) || null,
      result,
      termination,
      eco: getTag('ECO') || '—',
      openingName: getTag('Opening') || 'Imported Opening',
      moves: countMovesFromPgn(block),
      myAccuracy: null,
      timeStats: parsePgnTimeStats(block, tcRaw, myColor, timeClass),
      pgn: block
    });
  });
  return games;
}

export function buildSampleData() {
  const now = Date.now();
  const day = 86400000;
  const openingsWhite = [
    { eco: 'D00', name: 'Jobava London System' },
    { eco: 'C50', name: 'Italian Game: Giuoco Pianissimo' },
    { eco: 'C51', name: 'Italian Game: Evans Gambit' },
    { eco: 'D02', name: 'Queen Pawn Game: London System' },
    { eco: 'A40', name: 'Englund Gambit Declined' }
  ];
  const openingsBlack = [
    { eco: 'B07', name: 'Pirc Defense' },
    { eco: 'E60', name: "King's Indian Defense" },
    { eco: 'D05', name: 'Colle System Counter' },
    { eco: 'C20', name: "King's Pawn Game" },
    { eco: 'B01', name: 'Scandinavian Defense' }
  ];
  const termsWin = ['checkmate', 'resignation', 'resignation', 'timeout'];
  const termsLoss = ['resignation', 'checkmate', 'timeout', 'timeout'];

  const games = [];
  let seed = 42;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  const profiles = [
    { accId: 'chesscom:twistedmixes', platform: 'chesscom', user: 'twistedmixes', base: 720, count: 140, spanDays: 820 },
    { accId: 'chesscom:twistednites', platform: 'chesscom', user: 'TwistedNites', base: 690, count: 72, spanDays: 420 },
    { accId: 'lichess:twistedmixes', platform: 'lichess', user: 'twistedmixes', base: 1120, count: 96, spanDays: 780 }
  ];

  profiles.forEach((p) => {
    let rating = p.base;
    for (let i = 0; i < p.count; i++) {
      const daysAgo = Math.round(((p.count - i) / p.count) * p.spanDays);
      const hourChoice = rand() < 0.42 ? 5 + Math.floor(rand() * 2) : 10 + Math.floor(rand() * 12);
      const ts = now - daysAgo * day - (24 - hourChoice) * 3600000 + Math.floor(rand() * 2400000);
      const color = i % 2 === 0 ? 'white' : 'black';
      const r = rand();
      const winThreshold = hourChoice <= 7 ? 0.62 : 0.5;
      const result = r < winThreshold ? 'win' : r < winThreshold + 0.08 ? 'draw' : 'loss';
      const delta = result === 'win' ? Math.round(7 + rand() * 4) : result === 'loss' ? -Math.round(6 + rand() * 4) : 0;
      rating += delta;
      const opList = color === 'white' ? openingsWhite : openingsBlack;
      const op = opList[Math.floor(rand() * opList.length)];
      const tc = rand() < 0.78 ? 'rapid' : rand() < 0.92 ? 'blitz' : 'bullet';
      const term =
        result === 'draw'
          ? 'draw'
          : result === 'win'
            ? termsWin[Math.floor(rand() * termsWin.length)]
            : termsLoss[Math.floor(rand() * termsLoss.length)];

      const moveCount = 15 + Math.floor(rand() * 48);
      const basePool = tc === 'rapid' ? 600 : tc === 'blitz' ? 180 : 60;
      const myThinkSec = Math.round(basePool * (0.28 + rand() * 0.45));
      const oppWaitSec = Math.round(basePool * (0.25 + rand() * 0.48));
      const opM = Math.min(10, moveCount);
      const midM = Math.max(0, Math.min(20, moveCount - 10));
      const endM = Math.max(0, moveCount - 30);
      const myOpS = Math.round(myThinkSec * 0.18);
      const myMidS = Math.round(myThinkSec * (endM > 0 ? 0.56 : 0.82));
      const myEndS = Math.max(0, myThinkSec - myOpS - myMidS);
      const oppOpS = Math.round(oppWaitSec * 0.20);
      const oppMidS = Math.round(oppWaitSec * (endM > 0 ? 0.54 : 0.80));
      const oppEndS = Math.max(0, oppWaitSec - oppOpS - oppMidS);

      games.push({
        id: `sample_${p.accId}_${i}`,
        accountId: p.accId,
        platform: p.platform,
        username: p.user,
        url: p.platform === 'lichess' ? `https://lichess.org/@/${p.user}` : `https://www.chess.com/member/${p.user}`,
        endTime: ts,
        timeClass: tc,
        timeControl: tc === 'rapid' ? '600' : tc === 'blitz' ? '180+2' : '60',
        rated: rand() > 0.1,
        color,
        myRating: rating,
        ratingDiff: delta,
        oppName: `Player_${100 + Math.floor(rand() * 899)}`,
        oppRating: rating + Math.round((rand() - 0.5) * 70),
        result,
        termination: term,
        eco: op.eco,
        openingName: op.name,
        moves: moveCount,
        myAccuracy: p.platform === 'chesscom' && rand() < 0.65 ? Math.round((66 + rand() * 24) * 10) / 10 : null,
        timeStats: {
          source: 'clocks',
          myThinkSec,
          oppWaitSec,
          totalSec: myThinkSec + oppWaitSec,
          myMoves: moveCount,
          oppMoves: moveCount,
          phases: {
            mySec: [myOpS, myMidS, myEndS],
            myMoves: [opM, midM, endM],
            oppSec: [oppOpS, oppMidS, oppEndS],
            oppMoves: [opM, midM, endM]
          }
        },
        pgn: SAMPLE_PGNS[i % SAMPLE_PGNS.length].pgn
      });
    }
  });

  return games.sort((a, b) => b.endTime - a.endTime);
}

export function updateSyncButtonUI(isSyncing) {
  const icon = document.getElementById('sync-icon');
  const label = document.getElementById('sync-btn-label');
  const btn = document.getElementById('sync-all-btn');
  if (!btn) return;
  btn.disabled = isSyncing;
  if (label) label.textContent = isSyncing ? 'Syncing...' : 'Sync Live';
  if (icon) icon.classList.toggle('animate-spin', isSyncing);
}

export function showStatusBanner(kind, message, actions = []) {
  const banner = document.getElementById('status-banner');
  const text = document.getElementById('status-banner-text');
  const actionsEl = document.getElementById('status-banner-actions');
  if (!banner || !text || !actionsEl) return;

  const styles = {
    warning: 'border-amber-500/35 bg-amber-950/35 text-amber-200',
    error: 'border-rose-500/35 bg-rose-950/35 text-rose-200',
    info: 'border-sky-500/35 bg-sky-950/35 text-sky-200'
  };
  banner.className = `rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm ${styles[kind] || styles.info}`;
  text.textContent = message;
  actionsEl.innerHTML = '';
  actions.forEach((act) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = act.label;
    b.className = act.primary
      ? 'px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition cursor-pointer'
      : 'px-3 py-1.5 rounded-lg text-xs font-medium border border-current/30 hover:bg-white/10 transition cursor-pointer';
    b.addEventListener('click', act.onClick);
    actionsEl.appendChild(b);
  });
  banner.classList.remove('hidden');
  refreshIcons();
}

export function hideStatusBanner() {
  const banner = document.getElementById('status-banner');
  if (banner) banner.classList.add('hidden');
}

export function enableSampleMode() {
  state.isSampleMode = true;
  if (state.sampleGames.length === 0) {
    state.sampleGames = buildSampleData();
  }
  state.accounts.forEach((acc) => {
    const count = state.sampleGames.filter((g) => g.accountId === acc.id).length;
    if (count > 0) {
      const latest = state.sampleGames.find((g) => g.accountId === acc.id);
      acc.stats = acc.stats || { rapid: latest?.myRating || null, blitz: null, bullet: null, puzzle: null };
      acc.gamesCount = count;
    }
  });
  showStatusBanner(
    'warning',
    'Viewing Sample Preview Data — switch back to Live Sync anytime to fetch your real Chess.com and Lichess history.',
    [{ label: 'Switch to Live Sync', primary: true, onClick: () => syncAllAccounts() }]
  );
  callbacks.renderAll();
  showToast('Sample preview loaded', 'info');
}

export async function syncAllAccounts(options = {}) {
  const forceFull = Boolean(options && options.forceFull);
  if (state.syncing) return;
  state.syncing = true;
  state.isSampleMode = false;
  updateSyncButtonUI(true);
  hideStatusBanner();

  const syncStartedAt = Date.now();
  const enabledAccounts = state.accounts.filter((a) => a.enabled);
  if (enabledAccounts.length === 0) {
    state.syncing = false;
    updateSyncButtonUI(false);
    callbacks.renderAll();
    return;
  }
  enabledAccounts.forEach((a) => {
    a.status = 'loading';
    a.syncProgress = '';
    a.errorMsg = '';
  });
  callbacks.renderAccountsGrid();

  const gameMap = new Map();
  if (!forceFull) {
    state.liveGames.forEach((g) => gameMap.set(g.id, g));
  } else {
    state.archiveCache.clear();
    const enabledIds = new Set(enabledAccounts.map((a) => a.id));
    state.liveGames.forEach((g) => {
      if (!enabledIds.has(g.accountId)) gameMap.set(g.id, g);
    });
  }

  let successCount = 0;
  let failCount = 0;
  let addedCount = 0;
  let usedIncremental = false;
  let earliestSinceMs = null;

  for (const acc of enabledAccounts) {
    const prevWindow = acc.syncedMonthsWindow;
    const rawMonths = state.settings.monthsToFetch;
    // Always fetch at least 12 months so the 12M Activity Heatmap has full coverage
    // even when the History view selector is set to 3m or 6m.
    const reqWindow = rawMonths === 0 ? 0 : Math.max(12, rawMonths);
    const windowCovered =
      prevWindow === 0 || (reqWindow > 0 && prevWindow !== null && prevWindow !== undefined && reqWindow <= prevWindow);
    const canDelta = !forceFull && Boolean(acc.lastSyncedMs) && windowCovered;
    // Always re-scan at least the last 24 hours on every sync so delayed Chess.com/Lichess
    // archive games (and newly calculated accuracies) are never missed.
    const SYNC_LOOKBACK_MS = 24 * 60 * 60 * 1000;
    const sinceMs = canDelta
      ? Math.max(0, Math.min(acc.lastSyncedMs, syncStartedAt) - SYNC_LOOKBACK_MS)
      : null;

    if (canDelta) {
      usedIncremental = true;
      if (!earliestSinceMs || sinceMs < earliestSinceMs) earliestSinceMs = sinceMs;
    }

    try {
      const res =
        acc.platform === 'chesscom'
          ? await fetchChessComAccount(acc, reqWindow, sinceMs)
          : await fetchLichessAccount(acc, reqWindow, sinceMs);

      if (!canDelta) {
        for (const [gid, gobj] of gameMap.entries()) {
          if (gobj.accountId === acc.id) gameMap.delete(gid);
        }
      }

      res.games.forEach((g) => {
        if (!gameMap.has(g.id)) addedCount++;
        gameMap.set(g.id, g);
      });

      acc.stats = res.stats;
      acc.lastSyncedMs = syncStartedAt;
      acc.syncedMonthsWindow = canDelta ? prevWindow : reqWindow;
      acc.gamesCount = Array.from(gameMap.values()).filter((g) => g.accountId === acc.id).length;
      acc.status = 'live';
      acc.errorMsg = '';
      successCount++;
    } catch (err) {
      acc.status = 'error';
      acc.errorMsg = err?.message || 'Unable to reach platform API';
      failCount++;
    }
    callbacks.renderAccountsGrid();
  }

  state.liveGames = Array.from(gameMap.values()).sort((a, b) => b.endTime - a.endTime);
  if (forceFull) state.wdlZoomRange = null;
  if (successCount > 0) {
    state.lastSyncedAt = syncStartedAt;
    await savePersistedGames();
  }
  state.syncing = false;
  updateSyncButtonUI(false);

  if (successCount > 0 && failCount === 0) {
    if (usedIncremental && earliestSinceMs) {
      const sinceStr = new Date(earliestSinceMs).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      showToast(
        addedCount > 0
          ? `Synced ${addedCount} new game${addedCount === 1 ? '' : 's'} since ${sinceStr}`
          : `Up to date — 0 new games since ${sinceStr}`,
        'success'
      );
    } else {
      showToast(`Synced ${state.liveGames.length} games across ${successCount} accounts`, 'success');
    }
  } else if (successCount > 0 && failCount > 0) {
    showStatusBanner(
      'warning',
      `Synced ${successCount} account(s), but ${failCount} could not be reached. Check account cards below for details.`,
      [{ label: 'Retry Failed', onClick: () => syncAllAccounts() }]
    );
  } else if (enabledAccounts.length > 0 && failCount === enabledAccounts.length) {
    showStatusBanner(
      'error',
      'Could not reach the Chess.com or Lichess public APIs right now (network may be restricted or offline). You can retry live sync, import a .pgn file, or preview the dashboard with sample data.',
      [
        { label: 'Retry Live Sync', onClick: () => syncAllAccounts() },
        { label: 'Load Sample Preview', primary: true, onClick: enableSampleMode }
      ]
    );
  }

  callbacks.renderAll();
}
