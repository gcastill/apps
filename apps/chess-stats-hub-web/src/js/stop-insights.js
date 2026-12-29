// ============================================================================
// Stop-Rule, Tilt vs. Fatigue Detection & Historical Session Audit Engine
// ============================================================================

import { state } from './state.js';
import {
  buildEloDeltaMap,
  escapeHtml,
  formatDateShort,
  getActiveSourceGames,
  pct,
  refreshIcons
} from './utils.js';
import {
  formatDuration,
  formatMoveSeconds,
  getBreakBetweenGamesMs,
  getGameStartTimeMs,
  getGameTimeStats
} from './time-stats.js';
import { openDrilldown } from './drilldown.js';

export const SESSION_GAP_MS = 45 * 60 * 1000;

function calcExpectedScore(myRating, oppRating) {
  if (!Number.isFinite(myRating) || !Number.isFinite(oppRating) || myRating <= 0 || oppRating <= 0) {
    return null;
  }
  return 1 / (1 + Math.pow(10, (oppRating - myRating) / 400));
}

function summarizeAnnotatedGames(items) {
  const n = items.length;
  if (n === 0) {
    return {
      n: 0,
      w: 0,
      d: 0,
      l: 0,
      winPct: 0,
      scorePct: 0,
      avgPoe: null,
      netElo: 0,
      avgElo: 0,
      avgSecPerMove: null,
      avgAccuracy: null,
      timeoutLossPct: 0,
      quickLossPct: 0,
      games: []
    };
  }

  let w = 0;
  let d = 0;
  let l = 0;
  let poeSum = 0;
  let poeCount = 0;
  let netElo = 0;
  let thinkSec = 0;
  let myMoves = 0;
  let accSum = 0;
  let accCount = 0;
  let timeoutLosses = 0;
  let quickLosses = 0;

  for (const item of items) {
    const g = item.game;
    if (g.result === 'win') w++;
    else if (g.result === 'draw') d++;
    else l++;

    if (item.poe !== null) {
      poeSum += item.poe;
      poeCount++;
    }
    netElo += item.eloDelta;
    if (item.thinkSec > 0 && item.myMoves > 0) {
      thinkSec += item.thinkSec;
      myMoves += item.myMoves;
    }
    if (typeof g.myAccuracy === 'number') {
      accSum += g.myAccuracy;
      accCount++;
    }
    if (item.isTimeoutLoss) timeoutLosses++;
    if (item.isQuickLoss) quickLosses++;
  }

  return {
    n,
    w,
    d,
    l,
    winPct: pct(w, n),
    scorePct: pct(w + d * 0.5, n),
    avgPoe: poeCount > 0 ? Math.round((poeSum / poeCount) * 1000) / 10 : null, // percentage points (-100..+100)
    netElo: Math.round(netElo),
    avgElo: Math.round((netElo / n) * 10) / 10,
    avgSecPerMove: myMoves > 0 ? Math.round((thinkSec / myMoves) * 10) / 10 : null,
    avgAccuracy: accCount > 0 ? Math.round((accSum / accCount) * 10) / 10 : null,
    timeoutLossPct: pct(timeoutLosses, n),
    quickLossPct: pct(quickLosses, n),
    games: items.map((x) => x.game)
  };
}

export function buildAnnotatedSessions(games, deltaMap, gapMs = SESSION_GAP_MS) {
  const liveChrono = [...games]
    .filter((g) => g && g.endTime && g.timeClass !== 'daily')
    .sort((a, b) => a.endTime - b.endTime);

  const sessions = [];
  const allItems = [];
  let curSession = null;
  let prevGame = null;
  let lossStreak = 0;

  for (const g of liveChrono) {
    const startMs = getGameStartTimeMs(g) || g.endTime;
    const ts = getGameTimeStats(g);
    const breakMs = prevGame ? getBreakBetweenGamesMs(prevGame, g) : null;
    const isNewSession = !curSession || breakMs === null || breakMs > gapMs;

    if (isNewSession) {
      curSession = {
        id: `sess_${g.endTime}_${sessions.length}`,
        startMs,
        endMs: g.endTime,
        items: [],
        w: 0,
        d: 0,
        l: 0,
        netElo: 0,
        totalPlaySec: 0,
        timeClasses: new Set()
      };
      sessions.push(curSession);
      lossStreak = 0;
    }

    const gameIndex = curSession.items.length + 1;
    const elapsedMinBefore = Math.max(0, (startMs - curSession.startMs) / 60000);
    const actualScore = g.result === 'win' ? 1 : g.result === 'draw' ? 0.5 : 0;
    const expectedScore = calcExpectedScore(g.myRating, g.oppRating);
    const poe = expectedScore !== null ? actualScore - expectedScore : null;
    const eloDelta = deltaMap ? deltaMap.get(g.id) || 0 : 0;
    const thinkSec = ts && ts.source === 'clocks' && ts.myThinkSec > 0 ? ts.myThinkSec : 0;
    const myMoves = ts && ts.source === 'clocks' && ts.myMoves > 0 ? ts.myMoves : 0;

    const item = {
      game: g,
      sessionId: curSession.id,
      gameIndex,
      breakBeforeMs: isNewSession ? null : breakMs,
      elapsedMinBefore,
      prevLossStreak: lossStreak,
      prevResult: isNewSession ? null : prevGame?.result || null,
      actualScore,
      expectedScore,
      poe,
      eloDelta,
      thinkSec,
      myMoves,
      mySecPerMove: thinkSec > 0 && myMoves > 0 ? thinkSec / myMoves : null,
      totalSec: ts?.totalSec || 0,
      isTimeoutLoss: g.result === 'loss' && g.termination === 'timeout',
      isQuickLoss: g.result === 'loss' && typeof g.moves === 'number' && g.moves > 0 && g.moves <= 22,
      hour: new Date(g.endTime).getHours()
    };

    curSession.items.push(item);
    curSession.endMs = Math.max(curSession.endMs, g.endTime);
    if (g.result === 'win') curSession.w++;
    else if (g.result === 'draw') curSession.d++;
    else curSession.l++;
    curSession.netElo += eloDelta;
    curSession.totalPlaySec += item.totalSec;
    curSession.timeClasses.add(g.timeClass);

    allItems.push(item);

    if (g.result === 'loss') lossStreak++;
    else lossStreak = 0;
    prevGame = g;
  }

  return { sessions, allItems };
}

function simulateStopRule(sessions, predicate) {
  const avoided = [];
  let sessionsTriggered = 0;

  for (const sess of sessions) {
    let triggered = false;
    for (const item of sess.items) {
      if (!triggered && predicate(item, sess)) {
        triggered = true;
        sessionsTriggered++;
      }
      if (triggered) {
        avoided.push(item);
      }
    }
  }

  const summary = summarizeAnnotatedGames(avoided);
  return {
    sessionsTriggered,
    gamesAvoided: summary.n,
    w: summary.w,
    d: summary.d,
    l: summary.l,
    winPct: summary.winPct,
    avgPoe: summary.avgPoe,
    eloSaved: -summary.netElo,
    avoidedGames: summary.games
  };
}

export function analyzeStopInsights(games, deltaMap = null) {
  const effectiveDeltaMap = deltaMap || buildEloDeltaMap(getActiveSourceGames());
  const { sessions, allItems } = buildAnnotatedSessions(games, effectiveDeltaMap);
  const baseline = summarizeAnnotatedGames(allItems);

  // 1. Stop-Loss Cliff (by consecutive losses before this game in same session)
  const lossStreakBuckets = [
    { key: '0', label: 'Fresh / After Win', test: (x) => x.prevLossStreak === 0 },
    { key: '1', label: 'After 1 Loss', test: (x) => x.prevLossStreak === 1 },
    { key: '2', label: 'After 2 Losses', test: (x) => x.prevLossStreak === 2 },
    { key: '3+', label: 'After 3+ Losses', test: (x) => x.prevLossStreak >= 3 }
  ].map((b) => ({
    ...b,
    ...summarizeAnnotatedGames(allItems.filter(b.test))
  }));

  // 2. Session Length Fatigue Cliff (by game # in session)
  const gameIndexBuckets = [
    { idx: 1, label: 'Game 1', test: (x) => x.gameIndex === 1 },
    { idx: 2, label: 'Game 2', test: (x) => x.gameIndex === 2 },
    { idx: 3, label: 'Game 3', test: (x) => x.gameIndex === 3 },
    { idx: 4, label: 'Game 4', test: (x) => x.gameIndex === 4 },
    { idx: 5, label: 'Game 5', test: (x) => x.gameIndex === 5 },
    { idx: 6, label: 'Game 6+', test: (x) => x.gameIndex >= 6 }
  ].map((b) => ({
    ...b,
    ...summarizeAnnotatedGames(allItems.filter(b.test))
  }));

  // 3. Session Elapsed Time Fatigue Cliff
  const elapsedBuckets = [
    { minStart: 0, label: '0–20 min', test: (x) => x.elapsedMinBefore < 20 },
    { minStart: 20, label: '20–45 min', test: (x) => x.elapsedMinBefore >= 20 && x.elapsedMinBefore < 45 },
    { minStart: 45, label: '45–75 min', test: (x) => x.elapsedMinBefore >= 45 && x.elapsedMinBefore < 75 },
    { minStart: 75, label: '75+ min', test: (x) => x.elapsedMinBefore >= 75 }
  ].map((b) => ({
    ...b,
    ...summarizeAnnotatedGames(allItems.filter(b.test))
  }));

  // 4. Rage-Queueing Check (break duration after a loss in same session)
  const afterLossAll = allItems.filter((x) => x.prevResult === 'loss' && x.breakBeforeMs !== null);
  const requeueBuckets = [
    { key: 'instant', label: 'Instant (<2m)', test: (x) => x.breakBeforeMs < 2 * 60000 },
    { key: 'short', label: 'Short (2–10m)', test: (x) => x.breakBeforeMs >= 2 * 60000 && x.breakBeforeMs < 10 * 60000 },
    { key: 'cooldown', label: 'Reset (10–45m)', test: (x) => x.breakBeforeMs >= 10 * 60000 }
  ].map((b) => ({
    ...b,
    ...summarizeAnnotatedGames(afterLossAll.filter(b.test))
  }));

  // 5. Late-Night / Time-of-Day Cliff
  const todBuckets = [
    { key: 'early', label: 'Early (4–8a)', test: (x) => x.hour >= 4 && x.hour < 8 },
    { key: 'morning', label: 'Morning (8a–12p)', test: (x) => x.hour >= 8 && x.hour < 12 },
    { key: 'afternoon', label: 'Afternoon (12–5p)', test: (x) => x.hour >= 12 && x.hour < 17 },
    { key: 'evening', label: 'Evening (5–9p)', test: (x) => x.hour >= 17 && x.hour < 21 },
    { key: 'late', label: 'Late (9p–4a)', test: (x) => x.hour >= 21 || x.hour < 4 }
  ].map((b) => ({
    ...b,
    ...summarizeAnnotatedGames(allItems.filter(b.test))
  }));

  // Determine personal thresholds
  const baseWin = baseline.winPct;
  const isUnderperforming = (b, minN = 4) => {
    if (!b || b.n < minN) return false;
    const poeBad = b.avgPoe !== null && b.avgPoe <= -5;
    const eloBad = b.avgElo <= -1.2;
    const winBad = b.winPct <= baseWin - 7;
    return poeBad || eloBad || winBad;
  };

  // Stop-loss rule: check after 2+ losses first, or after 1 loss if severe
  const after2Plus = summarizeAnnotatedGames(allItems.filter((x) => x.prevLossStreak >= 2));
  const after1 = lossStreakBuckets[1];
  let stopLossThreshold = null;
  let stopLossEvidence = null;
  if (isUnderperforming(after2Plus, 4)) {
    stopLossThreshold = 2;
    stopLossEvidence = after2Plus;
  } else if (isUnderperforming(after1, 6) && after1.avgElo <= -1.8) {
    stopLossThreshold = 1;
    stopLossEvidence = after1;
  }

  // Fatigue game-count cliff: first game index >= 3 where performance dips
  let fatigueGameCap = null;
  let fatigueGameEvidence = null;
  for (let i = 2; i < gameIndexBuckets.length; i++) {
    const b = gameIndexBuckets[i];
    if (isUnderperforming(b, 5)) {
      fatigueGameCap = b.idx - 1; // stop AFTER the previous game
      fatigueGameEvidence = summarizeAnnotatedGames(allItems.filter((x) => x.gameIndex >= b.idx));
      break;
    }
  }

  // Fatigue time cliff
  let fatigueTimeCapMin = null;
  let fatigueTimeEvidence = null;
  for (let i = 1; i < elapsedBuckets.length; i++) {
    const b = elapsedBuckets[i];
    if (isUnderperforming(b, 5)) {
      fatigueTimeCapMin = b.minStart;
      fatigueTimeEvidence = summarizeAnnotatedGames(allItems.filter((x) => x.elapsedMinBefore >= b.minStart));
      break;
    }
  }

  // Worst time-of-day curfew
  const qualifiedTod = todBuckets.filter((b) => b.n >= 6);
  let curfewSlot = null;
  if (qualifiedTod.length >= 2) {
    const worst = [...qualifiedTod].sort((a, b) => (a.avgPoe ?? a.winPct - 50) - (b.avgPoe ?? b.winPct - 50))[0];
    if (isUnderperforming(worst, 6)) {
      curfewSlot = worst;
    }
  }

  // 6. Tilt vs. Fatigue Signature Breakdown
  const earlySess = summarizeAnnotatedGames(allItems.filter((x) => x.gameIndex <= 2));
  const lateSess = summarizeAnnotatedGames(allItems.filter((x) => x.gameIndex >= 4 || x.elapsedMinBefore >= 45));
  const afterLossStats = summarizeAnnotatedGames(afterLossAll);
  const instantRequeue = requeueBuckets[0];

  const paceDropAfterLossPct =
    baseline.avgSecPerMove && afterLossStats.avgSecPerMove
      ? Math.round(((baseline.avgSecPerMove - afterLossStats.avgSecPerMove) / baseline.avgSecPerMove) * 100)
      : null; // positive = playing faster after a loss (tilt)
  const lateTimeoutDelta =
    lateSess.n >= 4 && earlySess.n >= 4
      ? Math.round((lateSess.timeoutLossPct - earlySess.timeoutLossPct) * 10) / 10
      : null;
  const quickLossAfterLossDelta =
    afterLossStats.n >= 4
      ? Math.round((afterLossStats.quickLossPct - baseline.quickLossPct) * 10) / 10
      : null;

  let tiltSeverity = 0;
  if (stopLossThreshold) tiltSeverity += 2;
  if (instantRequeue.n >= 4 && isUnderperforming(instantRequeue, 4)) tiltSeverity += 2;
  if (paceDropAfterLossPct !== null && paceDropAfterLossPct >= 10) tiltSeverity += 1;
  if (quickLossAfterLossDelta !== null && quickLossAfterLossDelta >= 6) tiltSeverity += 1;

  let fatigueSeverity = 0;
  if (fatigueGameCap) fatigueSeverity += 2;
  if (fatigueTimeCapMin) fatigueSeverity += 2;
  if (lateTimeoutDelta !== null && lateTimeoutDelta >= 5) fatigueSeverity += 1;
  if (curfewSlot && curfewSlot.key === 'late') fatigueSeverity += 1;

  let primaryLeak = 'balanced';
  if (allItems.length < 12) primaryLeak = 'insufficient';
  else if (tiltSeverity >= 3 && fatigueSeverity >= 3) primaryLeak = 'both';
  else if (tiltSeverity >= 2 && tiltSeverity >= fatigueSeverity) primaryLeak = 'tilt';
  else if (fatigueSeverity >= 2) primaryLeak = 'fatigue';

  // 7. "What If You Had Stopped?" Counterfactual Rules
  const effectiveStopLoss = stopLossThreshold || 2;
  const effectiveGameCap = fatigueGameCap || 4;
  const counterfactuals = [
    {
      id: 'stop_2_losses',
      title: `Stop after ${effectiveStopLoss} straight loss${effectiveStopLoss === 1 ? '' : 'es'}`,
      tag: 'Tilt Guard',
      ...simulateStopRule(sessions, (x) => x.prevLossStreak >= effectiveStopLoss)
    },
    {
      id: 'stop_game_cap',
      title: `Cap sessions at ${effectiveGameCap} games`,
      tag: 'Fatigue Guard',
      ...simulateStopRule(sessions, (x) => x.gameIndex > effectiveGameCap)
    },
    {
      id: 'no_instant_requeue',
      title: 'Take a 2+ min break after any loss',
      tag: 'Rage-Queue Guard',
      ...simulateStopRule(sessions, (x) => x.prevResult === 'loss' && x.breakBeforeMs !== null && x.breakBeforeMs < 2 * 60000)
    },
    {
      id: 'combined_rule',
      title: `Combined: ${effectiveStopLoss}-loss stop OR ${effectiveGameCap}-game cap`,
      tag: 'Best Combined',
      ...simulateStopRule(sessions, (x) => x.prevLossStreak >= effectiveStopLoss || x.gameIndex > effectiveGameCap)
    }
  ];

  // 8. Historical Session Audit (mark every session with stop-trigger status)
  const auditedSessions = sessions
    .map((sess) => {
      let triggerIdx = -1;
      let triggerReason = '';

      for (let i = 0; i < sess.items.length; i++) {
        const it = sess.items[i];
        const hitLoss = it.prevLossStreak >= effectiveStopLoss;
        const hitCap = fatigueGameCap !== null && it.gameIndex > fatigueGameCap;
        const hitTime = fatigueTimeCapMin !== null && it.elapsedMinBefore >= fatigueTimeCapMin;
        if (hitLoss || hitCap || hitTime) {
          triggerIdx = i;
          const reasons = [];
          if (hitLoss) reasons.push(`${effectiveStopLoss}-loss streak`);
          if (hitCap) reasons.push(`>${fatigueGameCap} games`);
          if (hitTime) reasons.push(`>${fatigueTimeCapMin}m elapsed`);
          triggerReason = reasons.join(' + ');
          break;
        }
      }

      const preItems = triggerIdx === -1 ? sess.items : sess.items.slice(0, triggerIdx);
      const postItems = triggerIdx === -1 ? [] : sess.items.slice(triggerIdx);
      const preStats = summarizeAnnotatedGames(preItems);
      const postStats = summarizeAnnotatedGames(postItems);
      const outcomeKind =
        postItems.length === 0
          ? 'stopped'
          : postStats.netElo > 0 || (postStats.netElo === 0 && postStats.w > postStats.l)
            ? 'rallied'
            : 'overplayed';

      return {
        ...sess,
        timeClassList: Array.from(sess.timeClasses),
        overplayedCount: postItems.length,
        outcomeKind,
        triggerReason,
        preStats,
        postStats,
        games: sess.items.map((x) => x.game),
        postGames: postItems.map((x) => x.game)
      };
    })
    .sort((a, b) => b.endMs - a.endMs);

  const triggeredSessions = auditedSessions.filter((s) => s.overplayedCount > 0);
  const costlySessions = triggeredSessions.filter((s) => s.outcomeKind === 'overplayed');
  const ralliedSessions = triggeredSessions.filter((s) => s.outcomeKind === 'rallied');
  const allOverplayedGames = triggeredSessions.flatMap((s) => s.postGames);
  const overplayedElo = triggeredSessions.reduce((sum, s) => sum + s.postStats.netElo, 0);

  return {
    totalLiveGames: allItems.length,
    totalSessions: sessions.length,
    baseline,
    lossStreakBuckets,
    gameIndexBuckets,
    elapsedBuckets,
    requeueBuckets,
    todBuckets,
    rules: {
      stopLossThreshold,
      stopLossEvidence,
      effectiveStopLoss,
      fatigueGameCap,
      fatigueGameEvidence,
      effectiveGameCap,
      fatigueTimeCapMin,
      fatigueTimeEvidence,
      curfewSlot
    },
    profile: {
      primaryLeak,
      tiltSeverity,
      fatigueSeverity,
      paceDropAfterLossPct,
      lateTimeoutDelta,
      quickLossAfterLossDelta
    },
    counterfactuals,
    auditedSessions,
    auditSummary: {
      overplayedSessionCount: triggeredSessions.length,
      costlySessionCount: costlySessions.length,
      ralliedSessionCount: ralliedSessions.length,
      overplayedGameCount: allOverplayedGames.length,
      overplayedElo,
      allOverplayedGames
    }
  };
}

// Evaluate a single day (live active session for Today, or post-mortem for any past day)
export function evaluateDayStopSignal(dayGames, historicalInsights, deltaMap, isToday) {
  const { sessions } = buildAnnotatedSessions(dayGames, deltaMap);
  if (sessions.length === 0) {
    return { mode: 'empty', status: 'idle', headline: 'No live games yet', details: [], sessions: [] };
  }

  const rules = historicalInsights?.rules || {
    effectiveStopLoss: 2,
    effectiveGameCap: 4,
    fatigueGameCap: null,
    fatigueTimeCapMin: null,
    curfewSlot: null
  };
  const baseline = historicalInsights?.baseline || null;
  const stopLossLimit = rules.effectiveStopLoss || 2;
  const gameCap = rules.fatigueGameCap || rules.effectiveGameCap || 4;
  const timeCap = rules.fatigueTimeCapMin || 60;

  // Check if Today has an active session (last game ended within 45 min)
  const latestSess = sessions[sessions.length - 1];
  const minsSinceLast = Math.max(0, (Date.now() - latestSess.endMs) / 60000);
  const isActiveNow = isToday && minsSinceLast <= 45;

  if (isActiveNow) {
    const items = latestSess.items;
    const gameCount = items.length;
    const elapsedMin = Math.round((latestSess.endMs - latestSess.startMs) / 60000);

    // Current trailing loss streak in active session
    let curLossStreak = 0;
    for (let i = items.length - 1; i >= 0; i--) {
      if (items[i].game.result === 'loss') curLossStreak++;
      else break;
    }

    // Current session pace vs baseline
    const sessSummary = summarizeAnnotatedGames(items);
    const paceFasterPct =
      baseline?.avgSecPerMove && sessSummary.avgSecPerMove
        ? Math.round(((baseline.avgSecPerMove - sessSummary.avgSecPerMove) / baseline.avgSecPerMove) * 100)
        : null;

    const redReasons = [];
    const amberReasons = [];

    if (curLossStreak >= stopLossLimit) {
      const ev = rules.stopLossEvidence;
      const evTxt = ev && ev.n >= 4 ? ` (historically ${ev.winPct}% win rate, ${ev.avgElo >= 0 ? '+' : ''}${ev.avgElo} Elo/game)` : '';
      redReasons.push(`On a ${curLossStreak}-game loss streak${evTxt}`);
    } else if (curLossStreak === 1 && stopLossLimit === 2) {
      amberReasons.push('Coming off a loss — wait 2–5 min before re-queueing to avoid tilt');
    }

    if (rules.fatigueGameCap && gameCount >= rules.fatigueGameCap) {
      redReasons.push(`Completed ${gameCount} games in this session (your fatigue cliff starts after game ${rules.fatigueGameCap})`);
    } else if (gameCount >= gameCap) {
      amberReasons.push(`Played ${gameCount} games in this session (${elapsedMin}m) — fatigue usually sets in soon`);
    }

    if (rules.fatigueTimeCapMin && elapsedMin >= rules.fatigueTimeCapMin) {
      redReasons.push(`Session at ${elapsedMin}m (past your ${rules.fatigueTimeCapMin}m sweet spot)`);
    }

    if (paceFasterPct !== null && paceFasterPct >= 18 && curLossStreak >= 1) {
      amberReasons.push(`Playing ${paceFasterPct}% faster than your normal pace — classic tilt sign`);
    }

    const curHour = new Date().getHours();
    if (rules.curfewSlot && rules.curfewSlot.key === 'late' && (curHour >= 21 || curHour < 4)) {
      amberReasons.push(`Late-night window (${rules.curfewSlot.winPct}% historical win rate)`);
    }

    let status = 'green';
    let headline = 'Sharp — Good to Keep Playing';
    let subline = `Active session: Game ${gameCount} (${latestSess.w}W–${latestSess.d}D–${latestSess.l}L · ${elapsedMin}m)`;

    if (redReasons.length > 0) {
      status = 'red';
      headline = 'Stop Signal — Wrap Up This Session';
      subline = `Active session (${gameCount} games, ${elapsedMin}m) crossed your personal stop threshold`;
    } else if (amberReasons.length > 0) {
      status = 'amber';
      headline = 'Caution — Take a Short Break';
      subline = `Active session (${gameCount} games, ${elapsedMin}m) showing early warning signs`;
    }

    return {
      mode: 'live',
      status,
      headline,
      subline,
      reasons: [...redReasons, ...amberReasons],
      sessionGames: items.map((x) => x.game),
      stopLossLimit,
      gameCap
    };
  }

  // Historical / Completed Day Post-Mortem
  let overplayedGames = [];
  let overplayedElo = 0;
  let overplayedSessionsCount = 0;
  let postWins = 0;
  let postDraws = 0;
  let postLosses = 0;
  const sessionNotes = [];
  const hasPersonalStopLoss = Boolean(rules.stopLossThreshold);

  sessions.forEach((sess, idx) => {
    let trigIdx = -1;
    let trigWhy = '';
    for (let i = 0; i < sess.items.length; i++) {
      const it = sess.items[i];
      const hitLoss = it.prevLossStreak >= stopLossLimit;
      const hitCap = rules.fatigueGameCap && it.gameIndex > rules.fatigueGameCap;
      if (hitLoss || hitCap) {
        trigIdx = i;
        trigWhy = hitLoss
          ? `${stopLossLimit}-loss streak`
          : `game ${rules.fatigueGameCap} cap`;
        break;
      }
    }

    if (trigIdx !== -1) {
      const post = sess.items.slice(trigIdx);
      const postSum = summarizeAnnotatedGames(post);
      overplayedSessionsCount++;
      overplayedGames = overplayedGames.concat(postSum.games);
      overplayedElo += postSum.netElo;
      postWins += postSum.w;
      postDraws += postSum.d;
      postLosses += postSum.l;
      const verb = postSum.netElo > 0 ? 'bounced back for' : 'played';
      sessionNotes.push(
        `Session ${idx + 1}: ${verb} ${post.length} game${post.length === 1 ? '' : 's'} after ${trigWhy} (${postSum.w}W–${postSum.d}D–${postSum.l}L${!state.settings.zenMode ? `, ${postSum.netElo >= 0 ? '+' : ''}${postSum.netElo} Elo` : ''})`
      );
    }
  });

  if (overplayedGames.length === 0) {
    return {
      mode: 'postmortem',
      status: 'green',
      headline: isToday ? 'Disciplined Day So Far' : 'Respected Your Stop Rules',
      subline: `${sessions.length} session${sessions.length === 1 ? '' : 's'} · 0 games played past a ${stopLossLimit}-loss streak${rules.fatigueGameCap ? ` or ${rules.fatigueGameCap}-game cap` : ''}`,
      reasons: [],
      overplayedGames: [],
      overplayedElo: 0
    };
  }

  const isCostly = overplayedElo < 0 || (overplayedElo === 0 && postLosses > postWins);
  const isBounceBack = overplayedElo > 0 || (overplayedElo === 0 && postWins > postLosses);

  if (isBounceBack) {
    const ruleContext = hasPersonalStopLoss
      ? `You played on after hitting your ${stopLossLimit}-loss check and turned it around`
      : `You shook off a ${stopLossLimit}-loss streak and finished strong`;
    return {
      mode: 'postmortem',
      status: 'green',
      outcomeKind: 'rallied',
      headline: `Strong Bounce-Back After Rough Patch`,
      subline: !state.settings.zenMode
        ? `${ruleContext}: ${postWins}W–${postDraws}D–${postLosses}L (+${overplayedElo} Elo) across ${overplayedGames.length} game${overplayedGames.length === 1 ? '' : 's'}`
        : `${ruleContext}: ${postWins}W–${postDraws}D–${postLosses}L across ${overplayedGames.length} game${overplayedGames.length === 1 ? '' : 's'}`,
      reasons: sessionNotes,
      overplayedGames,
      overplayedElo
    };
  }

  return {
    mode: 'postmortem',
    status: isCostly ? 'red' : 'amber',
    outcomeKind: 'overplayed',
    headline: isCostly
      ? `Tilt/Fatigue Cost You After Stop Trigger`
      : `Broke Even After Stop Trigger (${overplayedGames.length} Game${overplayedGames.length === 1 ? '' : 's'})`,
    subline: !state.settings.zenMode
      ? `${overplayedSessionsCount} of ${sessions.length} session${sessions.length === 1 ? '' : 's'} continued past stop trigger · ${overplayedElo >= 0 ? '+' : ''}${overplayedElo} Elo (${postWins}W–${postDraws}D–${postLosses}L)`
      : `${overplayedSessionsCount} of ${sessions.length} session${sessions.length === 1 ? '' : 's'} continued past stop trigger (${postWins}W–${postDraws}D–${postLosses}L)`,
    reasons: sessionNotes,
    overplayedGames,
    overplayedElo
  };
}

// ============================================================================
// UI Renderers: Time & Tilt Tab + Today Tab Banner
// ============================================================================

function formatSignedElo(val) {
  if (state.settings.zenMode) return 'Zen';
  if (!Number.isFinite(val)) return '—';
  const r = Math.round(val * 10) / 10;
  return `${r > 0 ? '+' : ''}${r}`;
}

function formatPoeBadge(poe) {
  if (poe === null || !Number.isFinite(poe)) return '';
  const sign = poe > 0 ? '+' : '';
  const cls = poe >= 3 ? 'text-emerald-300' : poe <= -3 ? 'text-rose-300' : 'text-slate-400';
  return `<span class="${cls} font-mono text-[10px]">${sign}${poe}% vs exp</span>`;
}

export function renderStopInsightsSection(games) {
  const root = document.getElementById('stop-insights-section');
  if (!root) return;

  const deltaMap = buildEloDeltaMap(getActiveSourceGames());
  const ins = analyzeStopInsights(games, deltaMap);
  state.chartRefsData.stopInsights = ins;

  if (ins.totalLiveGames < 6) {
    root.innerHTML = `
      <div class="glass-card rounded-2xl p-5 border border-slate-800 space-y-2">
        <div class="flex items-center gap-2">
          <i data-lucide="shield-alert" class="w-4 h-4 text-emerald-400"></i>
          <h3 class="text-sm sm:text-base font-bold text-white">When to Stop — Tilt &amp; Fatigue Insights</h3>
        </div>
        <p class="text-xs text-slate-400">
          Need at least 6 live games in the current filter window to detect your personal stop-loss and session fatigue cliffs. Try widening the Date Range filter above (e.g., Last 30 Days or Last 90 Days).
        </p>
      </div>
    `;
    refreshIcons();
    return;
  }

  const zen = Boolean(state.settings.zenMode);
  const { rules, profile, counterfactuals, auditedSessions, auditSummary, lossStreakBuckets, requeueBuckets } = ins;

  const leakBadges = {
    tilt: { label: 'Primary Leak: Tilt', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/35' },
    fatigue: { label: 'Primary Leak: Fatigue', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35' },
    both: { label: 'Tilt + Fatigue Detected', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/35' },
    balanced: { label: 'Well-Disciplined', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35' },
    insufficient: { label: 'Building Baseline', cls: 'bg-slate-800 text-slate-300 border-slate-700' }
  };
  const badge = leakBadges[profile.primaryLeak] || leakBadges.balanced;

  // Build 3 Personal Stop-Rule Summary Cards
  const stopLossCardVal = rules.stopLossThreshold
    ? `Stop after ${rules.stopLossThreshold} loss${rules.stopLossThreshold === 1 ? '' : 'es'}`
    : 'No sharp cliff';
  const stopLossCardSub = rules.stopLossEvidence
    ? `Next game: ${rules.stopLossEvidence.winPct}% win (${rules.stopLossEvidence.n}g)${!zen ? ` · ${formatSignedElo(rules.stopLossEvidence.avgElo)} Elo/g` : ''}`
    : `After 2 losses: ${lossStreakBuckets[2].n + lossStreakBuckets[3].n} games in window`;

  const fatigueCardVal = rules.fatigueGameCap
    ? `Cap at ${rules.fatigueGameCap} games`
    : rules.fatigueTimeCapMin
      ? `Cap at ${rules.fatigueTimeCapMin}m`
      : 'Stamina holds up';
  const fatigueCardSub = rules.fatigueGameEvidence
    ? `Game ${rules.fatigueGameCap + 1}+: ${rules.fatigueGameEvidence.winPct}% win (${rules.fatigueGameEvidence.n}g)${!zen ? ` · ${formatSignedElo(rules.fatigueGameEvidence.avgElo)} Elo/g` : ''}`
    : rules.fatigueTimeEvidence
      ? `After ${rules.fatigueTimeCapMin}m: ${rules.fatigueTimeEvidence.winPct}% win (${rules.fatigueTimeEvidence.n}g)`
      : `Across ${ins.totalSessions} sessions (${ins.totalLiveGames} live games)`;

  const instantBucket = requeueBuckets[0];
  const resetBucket = requeueBuckets[2];
  const requeueCardVal =
    instantBucket.n >= 4
      ? `${instantBucket.winPct}% win (<2m)`
      : 'Low rage-queueing';
  const requeueCardSub =
    instantBucket.n >= 4
      ? `${instantBucket.n} instant re-queues after loss${resetBucket.n >= 3 ? ` vs ${resetBucket.winPct}% after 10m+ break` : ''}`
      : `Only ${instantBucket.n} instant re-queue${instantBucket.n === 1 ? '' : 's'} after a loss`;

  // Loss Streak breakdown bars
  const lossStreakHtml = lossStreakBuckets
    .map((b, i) => {
      const barColor =
        b.n === 0
          ? 'bg-slate-700'
          : b.winPct >= 52
            ? 'bg-emerald-500'
            : b.winPct >= 44
              ? 'bg-sky-500'
              : 'bg-rose-500';
      return `
        <button type="button" data-stop-streak-idx="${i}" class="w-full text-left rounded-lg bg-board-950/70 hover:bg-slate-800/80 border border-slate-800/90 px-3 py-2 transition cursor-pointer">
          <div class="flex items-center justify-between gap-2 text-xs">
            <span class="font-medium text-slate-200">${escapeHtml(b.label)} <span class="text-slate-500">(${b.n})</span></span>
            <div class="flex items-center gap-2">
              ${formatPoeBadge(b.avgPoe)}
              ${!zen && b.n > 0 ? `<span class="font-mono text-[11px] ${b.netElo >= 0 ? 'text-emerald-400' : 'text-rose-400'}">${formatSignedElo(b.netElo)} Elo</span>` : ''}
              <span class="font-bold ${b.n === 0 ? 'text-slate-500' : b.winPct >= 50 ? 'text-emerald-300' : 'text-rose-300'} w-11 text-right">${b.n ? `${b.winPct}%` : '—'}</span>
            </div>
          </div>
          <div class="mt-1.5 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
            <div class="${barColor} h-full rounded-full" style="width:${b.n ? b.winPct : 0}%"></div>
          </div>
        </button>
      `;
    })
    .join('');

  // Re-queue speed after a loss breakdown
  const requeueHtml = requeueBuckets
    .map((b, i) => {
      const barColor =
        b.n === 0
          ? 'bg-slate-700'
          : b.winPct >= 52
            ? 'bg-emerald-500'
            : b.winPct >= 44
              ? 'bg-amber-400'
              : 'bg-rose-500';
      return `
        <button type="button" data-stop-requeue-idx="${i}" class="w-full text-left rounded-lg bg-board-950/70 hover:bg-slate-800/80 border border-slate-800/90 px-3 py-2 transition cursor-pointer">
          <div class="flex items-center justify-between gap-2 text-xs">
            <span class="font-medium text-slate-200">${escapeHtml(b.label)} <span class="text-slate-500">(${b.n})</span></span>
            <div class="flex items-center gap-2">
              ${formatPoeBadge(b.avgPoe)}
              ${!zen && b.n > 0 ? `<span class="font-mono text-[11px] ${b.netElo >= 0 ? 'text-emerald-400' : 'text-rose-400'}">${formatSignedElo(b.netElo)} Elo</span>` : ''}
              <span class="font-bold ${b.n === 0 ? 'text-slate-500' : b.winPct >= 50 ? 'text-emerald-300' : 'text-rose-300'} w-11 text-right">${b.n ? `${b.winPct}%` : '—'}</span>
            </div>
          </div>
          <div class="mt-1.5 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
            <div class="${barColor} h-full rounded-full" style="width:${b.n ? b.winPct : 0}%"></div>
          </div>
        </button>
      `;
    })
    .join('');

  // Tilt vs Fatigue diagnostic pills
  const diagNotes = [];
  if (profile.paceDropAfterLossPct !== null && Math.abs(profile.paceDropAfterLossPct) >= 5) {
    diagNotes.push(
      profile.paceDropAfterLossPct > 0
        ? `You play <strong class="text-rose-300">${profile.paceDropAfterLossPct}% faster</strong> per move right after a loss (tilt rush).`
        : `You slow down <strong class="text-sky-300">${Math.abs(profile.paceDropAfterLossPct)}%</strong> after a loss (deliberate reset).`
    );
  }
  if (profile.quickLossAfterLossDelta !== null && profile.quickLossAfterLossDelta >= 4) {
    diagNotes.push(`Quick losses (&le;22 moves) jump <strong class="text-rose-300">+${profile.quickLossAfterLossDelta}%</strong> after a loss.`);
  }
  if (profile.lateTimeoutDelta !== null && profile.lateTimeoutDelta >= 3) {
    diagNotes.push(`Timeout losses rise <strong class="text-amber-300">+${profile.lateTimeoutDelta}%</strong> in Game 4+ / 45m+ sessions (fatigue).`);
  }
  if (rules.curfewSlot) {
    diagNotes.push(`Weakest clock window: <strong class="text-amber-300">${escapeHtml(rules.curfewSlot.label)}</strong> (${rules.curfewSlot.winPct}% win across ${rules.curfewSlot.n} games).`);
  }

  // Counterfactual "What If You Had Stopped?" Cards
  const cfHtml = counterfactuals
    .map((cf, i) => {
      const savedPositive = cf.eloSaved > 0;
      const eloCls = savedPositive ? 'text-emerald-400' : cf.eloSaved < 0 ? 'text-rose-400' : 'text-slate-400';
      const eloLabel = zen
        ? `${cf.gamesAvoided} games skipped`
        : cf.gamesAvoided === 0
          ? '0 games triggered'
          : `${cf.eloSaved > 0 ? '+' : ''}${cf.eloSaved} Elo`;
      return `
        <button type="button" data-stop-cf-idx="${i}" class="rounded-xl bg-board-950/75 hover:bg-slate-800/80 border border-slate-800 hover:border-slate-600 p-3 text-left transition cursor-pointer flex flex-col justify-between gap-2">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">${escapeHtml(cf.tag)}</span>
            <span class="text-[10px] text-slate-500">${cf.sessionsTriggered} sess</span>
          </div>
          <div class="text-xs font-semibold text-white leading-snug">${escapeHtml(cf.title)}</div>
          <div class="pt-1 border-t border-slate-800/80 flex items-baseline justify-between gap-2">
            <span class="text-base font-bold ${eloCls}">${eloLabel}</span>
            <span class="text-[11px] text-slate-400">${cf.gamesAvoided ? `${cf.w}W–${cf.d}D–${cf.l}L (${cf.winPct}%)` : 'Never hit'}</span>
          </div>
        </button>
      `;
    })
    .join('');

  // Historical Sessions Audit Table (most recent 15 sessions in filter window)
  const shownSessions = auditedSessions.slice(0, 15);
  const sessRowsHtml = shownSessions
    .map((s, idx) => {
      const dt = new Date(s.startMs);
      const dateTxt = `${formatDateShort(s.startMs)} · ${dt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
      const durMin = Math.max(1, Math.round((s.endMs - s.startMs) / 60000));
      const statusPill =
        s.overplayedCount === 0
          ? '<span class="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">Stopped on time</span>'
          : s.outcomeKind === 'rallied'
            ? `<span class="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-sky-500/15 text-sky-300 border border-sky-500/25">Rallied +${s.overplayedCount}g after ${escapeHtml(s.triggerReason)}</span>`
            : `<span class="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-rose-500/15 text-rose-300 border border-rose-500/25">Overplayed +${s.overplayedCount}g past ${escapeHtml(s.triggerReason)}</span>`;
      const postEloTxt =
        s.overplayedCount === 0
          ? '<span class="text-slate-600">—</span>'
          : zen
            ? `<span class="text-slate-300">${s.postStats.w}W–${s.postStats.l}L</span>`
            : `<span class="font-mono font-semibold ${s.postStats.netElo < 0 ? 'text-rose-400' : 'text-emerald-400'}">${formatSignedElo(s.postStats.netElo)}</span> <span class="text-slate-500 text-[10px]">(${s.postStats.w}W-${s.postStats.l}L)</span>`;
      const netEloTxt = zen
        ? '—'
        : `<span class="font-mono ${s.netElo > 0 ? 'text-emerald-400' : s.netElo < 0 ? 'text-rose-400' : 'text-slate-400'}">${formatSignedElo(s.netElo)}</span>`;

      return `
        <tr data-stop-sess-idx="${idx}" class="hover:bg-slate-800/50 transition cursor-pointer">
          <td class="py-2 px-3 text-slate-300 whitespace-nowrap">${escapeHtml(dateTxt)}</td>
          <td class="py-2 px-3 text-slate-200 font-medium whitespace-nowrap">${s.items.length}g <span class="text-slate-500 font-normal">(${durMin}m)</span></td>
          <td class="py-2 px-3 whitespace-nowrap text-slate-200">${s.w}W–${s.d}D–${s.l}L</td>
          <td class="py-2 px-3 whitespace-nowrap">${statusPill}</td>
          <td class="py-2 px-3 text-right whitespace-nowrap">${postEloTxt}</td>
          <td class="py-2 px-3 text-right whitespace-nowrap">${netEloTxt}</td>
        </tr>
      `;
    })
    .join('');

  root.innerHTML = `
    <div class="glass-card rounded-2xl p-4 sm:p-5 border border-emerald-500/25 space-y-5">
      <!-- Header -->
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 class="text-sm sm:text-base font-bold text-white flex items-center gap-2">
            <i data-lucide="shield-alert" class="w-4 h-4 text-emerald-400"></i>
            <span>When to Stop — Personal Tilt &amp; Fatigue Rules</span>
          </h3>
          <p class="text-xs text-slate-400 mt-0.5">
            Automatically scoped to your active Date Range &amp; Time Control filters · ${ins.totalSessions} sessions (${ins.totalLiveGames} live games)
          </p>
        </div>
        <span class="px-2.5 py-1 rounded-full text-[11px] font-semibold border ${badge.cls}">${escapeHtml(badge.label)}</span>
      </div>

      <!-- 3 Personal Rule Cards -->
      <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div class="rounded-xl bg-board-950/75 border border-slate-800 p-3.5">
          <div class="text-[11px] uppercase tracking-wider text-rose-400 font-semibold mb-1">Stop-Loss Rule (Tilt)</div>
          <div class="text-lg font-bold text-white">${escapeHtml(stopLossCardVal)}</div>
          <div class="text-[11px] text-slate-400 mt-1">${escapeHtml(stopLossCardSub)}</div>
        </div>
        <div class="rounded-xl bg-board-950/75 border border-slate-800 p-3.5">
          <div class="text-[11px] uppercase tracking-wider text-amber-400 font-semibold mb-1">Session Cap (Fatigue)</div>
          <div class="text-lg font-bold text-white">${escapeHtml(fatigueCardVal)}</div>
          <div class="text-[11px] text-slate-400 mt-1">${escapeHtml(fatigueCardSub)}</div>
        </div>
        <div class="rounded-xl bg-board-950/75 border border-slate-800 p-3.5">
          <div class="text-[11px] uppercase tracking-wider text-sky-400 font-semibold mb-1">Rage-Queue Check</div>
          <div class="text-lg font-bold text-white">${escapeHtml(requeueCardVal)}</div>
          <div class="text-[11px] text-slate-400 mt-1">${escapeHtml(requeueCardSub)}</div>
        </div>
      </div>

      ${
        diagNotes.length > 0
          ? `<div class="rounded-xl bg-board-950/60 border border-slate-800/80 px-3.5 py-2.5 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-slate-300">
              ${diagNotes.map((n) => `<span class="inline-flex items-center gap-1.5"><span class="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0"></span><span>${n}</span></span>`).join('')}
            </div>`
          : ''
      }

      <!-- Loss-Streak Cliff + Re-Queue Speed Side-by-Side -->
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div class="space-y-2">
          <div class="flex items-center justify-between">
            <h4 class="text-xs font-semibold uppercase tracking-wider text-slate-400">Performance by Session Loss Streak</h4>
            <span class="text-[11px] text-slate-500">Click any row to inspect</span>
          </div>
          <div class="space-y-1.5">${lossStreakHtml}</div>
        </div>
        <div class="space-y-2">
          <div class="flex items-center justify-between">
            <h4 class="text-xs font-semibold uppercase tracking-wider text-slate-400">Break Length After a Loss (Rage-Queueing)</h4>
            <span class="text-[11px] text-slate-500">Same session (&lt;45m)</span>
          </div>
          <div class="space-y-1.5">${requeueHtml}</div>
        </div>
      </div>

      <!-- Counterfactual Simulator -->
      <div class="space-y-2.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 class="text-xs font-semibold uppercase tracking-wider text-emerald-400">What If You Had Stopped? (Historical Simulation)</h4>
            <p class="text-[11px] text-slate-400">Net Elo you would have saved in this date window by stopping early · Click any rule to inspect skipped games</p>
          </div>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">${cfHtml}</div>
      </div>

      <!-- Historical Session Audit Table -->
      <div class="space-y-2.5 pt-2 border-t border-slate-800/80">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 class="text-xs font-semibold uppercase tracking-wider text-slate-300">Historical Session Audit (Recent ${shownSessions.length} of ${auditedSessions.length})</h4>
            <p class="text-[11px] text-slate-400">
              ${auditSummary.costlySessionCount} costly overplay${auditSummary.costlySessionCount === 1 ? '' : 's'} · ${auditSummary.ralliedSessionCount} bounce-back${auditSummary.ralliedSessionCount === 1 ? '' : 's'} out of ${auditedSessions.length} sessions (${auditSummary.overplayedGameCount} post-trigger games${!zen && auditSummary.overplayedGameCount > 0 ? `, ${formatSignedElo(auditSummary.overplayedElo)} Elo net` : ''})
            </p>
          </div>
          ${
            auditSummary.overplayedGameCount > 0
              ? `<button type="button" id="stop-inspect-overplayed-btn" class="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 transition cursor-pointer">
                  Inspect ${auditSummary.overplayedGameCount} Overplayed Games ↗
                </button>`
              : ''
          }
        </div>
        <div class="overflow-x-auto scrollbar-thin rounded-xl border border-slate-800/80">
          <table class="w-full text-left border-collapse text-xs">
            <thead>
              <tr class="border-b border-slate-800 text-slate-400 text-[10px] uppercase tracking-wider bg-board-950/60">
                <th class="py-2 px-3 font-medium">Session</th>
                <th class="py-2 px-3 font-medium">Volume</th>
                <th class="py-2 px-3 font-medium">Record</th>
                <th class="py-2 px-3 font-medium">Stop-Rule Check</th>
                <th class="py-2 px-3 font-medium text-right">After Stop</th>
                <th class="py-2 px-3 font-medium text-right">Total Elo</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-800/60">${sessRowsHtml}</tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  // Bind click drilldowns
  root.querySelectorAll('[data-stop-streak-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const b = lossStreakBuckets[Number(btn.getAttribute('data-stop-streak-idx'))];
      if (b && b.games.length > 0) openDrilldown(`Session State: ${b.label}`, b.games, 'all');
    });
  });

  root.querySelectorAll('[data-stop-requeue-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const b = requeueBuckets[Number(btn.getAttribute('data-stop-requeue-idx'))];
      if (b && b.games.length > 0) openDrilldown(`Re-Queue After Loss: ${b.label}`, b.games, 'all');
    });
  });

  root.querySelectorAll('[data-stop-cf-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cf = counterfactuals[Number(btn.getAttribute('data-stop-cf-idx'))];
      if (cf && cf.avoidedGames.length > 0) {
        openDrilldown(`Games Avoided by Rule: ${cf.title}`, cf.avoidedGames, 'all');
      }
    });
  });

  root.querySelectorAll('[data-stop-sess-idx]').forEach((tr) => {
    tr.addEventListener('click', () => {
      const s = shownSessions[Number(tr.getAttribute('data-stop-sess-idx'))];
      if (s && s.games.length > 0) {
        openDrilldown(`Session on ${formatDateShort(s.startMs)} (${s.w}W–${s.d}D–${s.l}L)`, s.games, 'all');
      }
    });
  });

  root.querySelector('#stop-inspect-overplayed-btn')?.addEventListener('click', () => {
    if (auditSummary.allOverplayedGames.length > 0) {
      openDrilldown('All Overplayed Games (Past Stop-Signal)', auditSummary.allOverplayedGames, 'all');
    }
  });

  refreshIcons();
}

export function renderDailyStopSignalBanner(containerEl, dayGames, allBaseGames, deltaMap, isToday) {
  if (!containerEl) return;
  if (!dayGames || dayGames.length === 0) {
    containerEl.classList.add('hidden');
    containerEl.innerHTML = '';
    return;
  }

  const historicalInsights = analyzeStopInsights(allBaseGames, deltaMap);
  const sig = evaluateDayStopSignal(dayGames, historicalInsights, deltaMap, isToday);
  if (sig.mode === 'empty') {
    containerEl.classList.add('hidden');
    containerEl.innerHTML = '';
    return;
  }

  const toneStyles = {
    green: {
      wrap: 'border-emerald-500/35 bg-emerald-950/20',
      badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/35',
      icon: 'check-circle-2',
      iconCls: 'text-emerald-400',
      tag:
        sig.mode === 'live'
          ? 'LIVE SESSION · GREEN'
          : sig.outcomeKind === 'rallied'
            ? 'BOUNCE-BACK'
            : 'STOP-RULE CHECK'
    },
    amber: {
      wrap: 'border-amber-500/35 bg-amber-950/20',
      badge: 'bg-amber-500/20 text-amber-300 border-amber-500/35',
      icon: 'alert-triangle',
      iconCls: 'text-amber-400',
      tag: sig.mode === 'live' ? 'LIVE SESSION · CAUTION' : 'STOP-RULE CHECK'
    },
    red: {
      wrap: 'border-rose-500/40 bg-rose-950/25',
      badge: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
      icon: 'octagon-alert',
      iconCls: 'text-rose-400',
      tag: sig.mode === 'live' ? 'LIVE SESSION · STOP SIGNAL' : 'OVERPLAYED PAST STOP'
    }
  };
  const st = toneStyles[sig.status] || toneStyles.green;

  const reasonsHtml =
    sig.reasons && sig.reasons.length > 0
      ? `<ul class="mt-2 space-y-1 text-xs text-slate-200">
          ${sig.reasons.map((r) => `<li class="flex items-start gap-1.5"><span class="text-slate-500">•</span><span>${escapeHtml(r)}</span></li>`).join('')}
        </ul>`
      : '';

  const inspectGames = sig.mode === 'live' ? sig.sessionGames : sig.overplayedGames;
  const inspectBtnLabel =
    sig.mode === 'live'
      ? `Session Games (${inspectGames?.length || 0})`
      : sig.outcomeKind === 'rallied'
        ? `View ${inspectGames?.length || 0} Comeback Games`
        : `Inspect ${inspectGames?.length || 0} Overplayed`;
  const inspectBtnHtml =
    inspectGames && inspectGames.length > 0
      ? `<button type="button" id="daily-stop-inspect-btn" class="shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold bg-board-950/80 hover:bg-slate-800 text-slate-200 border border-slate-700 transition cursor-pointer">
          ${inspectBtnLabel} ↗
        </button>`
      : '';

  containerEl.className = `glass-card rounded-2xl p-4 border ${st.wrap}`;
  containerEl.innerHTML = `
    <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
      <div class="space-y-1 min-w-0">
        <div class="flex flex-wrap items-center gap-2">
          <i data-lucide="${st.icon}" class="w-4 h-4 ${st.iconCls} shrink-0"></i>
          <span class="text-sm font-bold text-white">${escapeHtml(sig.headline)}</span>
          <span class="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${st.badge}">${st.tag}</span>
        </div>
        <p class="text-xs text-slate-300">${escapeHtml(sig.subline || '')}</p>
        ${reasonsHtml}
      </div>
      ${inspectBtnHtml}
    </div>
  `;
  containerEl.classList.remove('hidden');

  containerEl.querySelector('#daily-stop-inspect-btn')?.addEventListener('click', () => {
    openDrilldown(
      sig.mode === 'live' ? 'Active Session Games' : 'Games Played Past Stop-Signal',
      inspectGames,
      'all'
    );
  });
}
