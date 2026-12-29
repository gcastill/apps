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
    avgPoe: poeCount > 0 ? Math.round((poeSum / poeCount) * 1000) / 10 : null,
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
  let runningSessionElo = 0;
  let runningSessionNetWins = 0;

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
      runningSessionElo = 0;
      runningSessionNetWins = 0;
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
      sessionEloBefore: runningSessionElo,
      sessionNetWinsBefore: runningSessionNetWins,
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
    if (g.result === 'win') {
      curSession.w++;
      runningSessionNetWins++;
    } else if (g.result === 'draw') {
      curSession.d++;
    } else {
      curSession.l++;
      runningSessionNetWins--;
    }
    curSession.netElo += eloDelta;
    runningSessionElo += eloDelta;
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
  let costlySessions = 0;
  let ralliedSessions = 0;

  for (const sess of sessions) {
    let trigIdx = -1;
    for (let i = 0; i < sess.items.length; i++) {
      if (predicate(sess.items[i], sess)) {
        trigIdx = i;
        break;
      }
    }
    if (trigIdx !== -1) {
      sessionsTriggered++;
      const post = sess.items.slice(trigIdx);
      const postElo = post.reduce((s, x) => s + x.eloDelta, 0);
      const postW = post.filter((x) => x.game.result === 'win').length;
      const postL = post.filter((x) => x.game.result === 'loss').length;
      if (postElo < 0 || (postElo === 0 && postL > postW)) costlySessions++;
      else if (postElo > 0 || (postElo === 0 && postW > postL)) ralliedSessions++;
      for (const item of post) avoided.push(item);
    }
  }

  const summary = summarizeAnnotatedGames(avoided);
  const eloSaved = -summary.netElo;
  return {
    sessionsTriggered,
    costlySessions,
    ralliedSessions,
    hitRatePct: sessionsTriggered > 0 ? pct(costlySessions, sessionsTriggered) : 0,
    gamesAvoided: summary.n,
    w: summary.w,
    d: summary.d,
    l: summary.l,
    winPct: summary.winPct,
    avgPoe: summary.avgPoe,
    eloSaved,
    eloSavedPerGame: summary.n > 0 ? Math.round((eloSaved / summary.n) * 10) / 10 : 0,
    avoidedGames: summary.games
  };
}

function pickBestCandidate(candidates, minSessions = 2) {
  const qualified = candidates.filter((c) => c.sessionsTriggered >= minSessions && c.gamesAvoided >= 3);
  const pool = qualified.length > 0 ? qualified : candidates.filter((c) => c.sessionsTriggered >= 1);
  if (pool.length === 0) return candidates[0] || null;
  return [...pool].sort(
    (a, b) =>
      b.eloSaved - a.eloSaved ||
      b.hitRatePct - a.hitRatePct ||
      b.eloSavedPerGame - a.eloSavedPerGame
  )[0];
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

  // 2. Extended Session Volume Fatigue Buckets (covers normal AND marathon sessions)
  const gameVolumeBuckets = [
    { key: '1-4', minIdx: 1, label: 'Games 1–4', test: (x) => x.gameIndex >= 1 && x.gameIndex <= 4 },
    { key: '5-8', minIdx: 5, label: 'Games 5–8', test: (x) => x.gameIndex >= 5 && x.gameIndex <= 8 },
    { key: '9-12', minIdx: 9, label: 'Games 9–12', test: (x) => x.gameIndex >= 9 && x.gameIndex <= 12 },
    { key: '13+', minIdx: 13, label: 'Games 13+ (Marathon)', test: (x) => x.gameIndex >= 13 }
  ].map((b) => ({
    ...b,
    ...summarizeAnnotatedGames(allItems.filter(b.test))
  }));

  // 3. Extended Elapsed Session Time Buckets
  const elapsedBuckets = [
    { minStart: 0, label: '0–30 min', test: (x) => x.elapsedMinBefore < 30 },
    { minStart: 30, label: '30–60 min', test: (x) => x.elapsedMinBefore >= 30 && x.elapsedMinBefore < 60 },
    { minStart: 60, label: '60–90 min', test: (x) => x.elapsedMinBefore >= 60 && x.elapsedMinBefore < 90 },
    { minStart: 90, label: '90–120 min', test: (x) => x.elapsedMinBefore >= 90 && x.elapsedMinBefore < 120 },
    { minStart: 120, label: '120+ min', test: (x) => x.elapsedMinBefore >= 120 }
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

  // 5. Time-of-Day Cliff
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

  const baseWin = baseline.winPct;
  const isUnderperforming = (b, minN = 4) => {
    if (!b || b.n < minN) return false;
    const poeBad = b.avgPoe !== null && b.avgPoe <= -5;
    const eloBad = b.avgElo <= -1.2;
    const winBad = b.winPct <= baseWin - 7;
    return poeBad || eloBad || winBad;
  };

  // 6. Auto-Search Candidate Stop Rules across Drawdown, Marathon Caps, and Loss Streaks
  const drawdownDefs = [15, 20, 25, 30].map((dd) => ({
    id: `drawdown_${dd}`,
    kind: 'drawdown',
    threshold: dd,
    shortLabel: `down −${dd} Elo`,
    title: `Stop if down −${dd} Elo in a session`,
    tag: 'Drawdown Stop',
    predicate: (x) => x.sessionEloBefore <= -dd
  }));

  const marathonGameDefs = [6, 8, 10, 12].map((cap) => ({
    id: `cap_games_${cap}`,
    kind: 'game_cap',
    threshold: cap,
    shortLabel: `>${cap} games`,
    title: `Cap sessions at ${cap} games`,
    tag: 'Marathon Cap',
    predicate: (x) => x.gameIndex > cap
  }));

  const marathonTimeDefs = [60, 90, 120].map((mins) => ({
    id: `cap_time_${mins}`,
    kind: 'time_cap',
    threshold: mins,
    shortLabel: `>${mins}m session`,
    title: `Cap sessions at ${mins} min`,
    tag: 'Duration Cap',
    predicate: (x) => x.elapsedMinBefore >= mins
  }));

  const streakDefs = [2, 3].map((k) => ({
    id: `streak_${k}`,
    kind: 'loss_streak',
    threshold: k,
    shortLabel: `${k}-loss streak`,
    title: `Stop after ${k} straight losses`,
    tag: 'Loss Streak',
    predicate: (x) => x.prevLossStreak >= k
  }));

  const evalDef = (def) => ({ ...def, ...simulateStopRule(sessions, def.predicate) });

  const bestDrawdown = pickBestCandidate(drawdownDefs.map(evalDef), 2);
  const bestMarathon = pickBestCandidate([...marathonGameDefs, ...marathonTimeDefs].map(evalDef), 2);
  const bestStreak = pickBestCandidate(streakDefs.map(evalDef), 2);

  // Build Best Combined Rule from the strongest tilt rule (drawdown vs streak) + strongest marathon cap
  const bestTiltRule =
    bestDrawdown && bestStreak
      ? bestDrawdown.eloSaved >= bestStreak.eloSaved
        ? bestDrawdown
        : bestStreak
      : bestDrawdown || bestStreak;

  const combinedPredicate = (x, s) =>
    Boolean(bestTiltRule && bestTiltRule.eloSaved > 0 && bestTiltRule.predicate(x, s)) ||
    Boolean(bestMarathon && bestMarathon.eloSaved > 0 && bestMarathon.predicate(x, s));

  const bestCombined = {
    id: 'best_combined',
    kind: 'combined',
    shortLabel:
      bestTiltRule?.eloSaved > 0 && bestMarathon?.eloSaved > 0
        ? `${bestTiltRule.shortLabel} or ${bestMarathon.shortLabel}`
        : bestTiltRule?.eloSaved > 0
          ? bestTiltRule.shortLabel
          : bestMarathon?.shortLabel || 'stop rule',
    title:
      bestTiltRule?.eloSaved > 0 && bestMarathon?.eloSaved > 0
        ? `${bestTiltRule.shortLabel} OR ${bestMarathon.shortLabel}`
        : bestTiltRule?.eloSaved > 0
          ? bestTiltRule.title
          : bestMarathon?.title || 'Stop after 2 straight losses',
    tag: 'Best Combined',
    predicate: combinedPredicate,
    ...simulateStopRule(sessions, combinedPredicate)
  };

  const counterfactuals = [bestDrawdown, bestMarathon, bestStreak, bestCombined]
    .filter(Boolean)
    .sort((a, b) => b.eloSaved - a.eloSaved || b.hitRatePct - a.hitRatePct);

  // Choose the Primary Audit Rule: highest-impact rule with genuine signal (hitRate >= 55% and eloSaved >= 15)
  const highSignalPool = [bestDrawdown, bestMarathon, bestStreak, bestCombined].filter(
    (r) => r && r.sessionsTriggered >= 2 && r.eloSaved >= 15 && r.hitRatePct >= 55
  );
  const primaryRule =
    highSignalPool.length > 0
      ? [...highSignalPool].sort((a, b) => b.eloSaved - a.eloSaved || b.hitRatePct - a.hitRatePct)[0]
      : counterfactuals[0] || bestStreak;

  const isPrimaryHighSignal = Boolean(
    primaryRule && primaryRule.sessionsTriggered >= 2 && primaryRule.eloSaved >= 15 && primaryRule.hitRatePct >= 55
  );

  // Fatigue cliff summary from extended buckets
  let fatigueVolumeCliff = null;
  for (let i = 1; i < gameVolumeBuckets.length; i++) {
    const b = gameVolumeBuckets[i];
    if (isUnderperforming(b, 5)) {
      fatigueVolumeCliff = b;
      break;
    }
  }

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

  // 7. Tilt vs. Fatigue Signature Breakdown
  const earlySess = summarizeAnnotatedGames(allItems.filter((x) => x.gameIndex <= 4));
  const lateSess = summarizeAnnotatedGames(allItems.filter((x) => x.gameIndex >= 9 || x.elapsedMinBefore >= 90));
  const afterLossStats = summarizeAnnotatedGames(afterLossAll);

  const paceDropAfterLossPct =
    baseline.avgSecPerMove && afterLossStats.avgSecPerMove
      ? Math.round(((baseline.avgSecPerMove - afterLossStats.avgSecPerMove) / baseline.avgSecPerMove) * 100)
      : null;
  const lateTimeoutDelta =
    lateSess.n >= 4 && earlySess.n >= 4
      ? Math.round((lateSess.timeoutLossPct - earlySess.timeoutLossPct) * 10) / 10
      : null;
  const quickLossAfterLossDelta =
    afterLossStats.n >= 4
      ? Math.round((afterLossStats.quickLossPct - baseline.quickLossPct) * 10) / 10
      : null;

  let tiltSeverity = 0;
  if (bestDrawdown && bestDrawdown.eloSaved >= 20 && bestDrawdown.hitRatePct >= 55) tiltSeverity += 2;
  if (bestStreak && bestStreak.eloSaved >= 20 && bestStreak.hitRatePct >= 55) tiltSeverity += 2;
  if (paceDropAfterLossPct !== null && paceDropAfterLossPct >= 10) tiltSeverity += 1;
  if (quickLossAfterLossDelta !== null && quickLossAfterLossDelta >= 6) tiltSeverity += 1;

  let fatigueSeverity = 0;
  if (bestMarathon && bestMarathon.eloSaved >= 20 && bestMarathon.hitRatePct >= 55) fatigueSeverity += 3;
  if (fatigueVolumeCliff) fatigueSeverity += 1;
  if (fatigueTimeCapMin) fatigueSeverity += 1;
  if (lateTimeoutDelta !== null && lateTimeoutDelta >= 5) fatigueSeverity += 1;

  let primaryLeak = 'balanced';
  if (allItems.length < 12) primaryLeak = 'insufficient';
  else if (tiltSeverity >= 3 && fatigueSeverity >= 3) primaryLeak = 'both';
  else if (fatigueSeverity >= 2 && fatigueSeverity > tiltSeverity) primaryLeak = 'fatigue';
  else if (tiltSeverity >= 2) primaryLeak = 'tilt';

  // 8. Historical Session Audit using the discovered Primary Rule
  const auditPredicate = primaryRule?.predicate || ((x) => x.prevLossStreak >= 2);
  const auditLabel = primaryRule?.shortLabel || '2-loss streak';

  const auditedSessions = sessions
    .map((sess) => {
      let triggerIdx = -1;
      for (let i = 0; i < sess.items.length; i++) {
        if (auditPredicate(sess.items[i], sess)) {
          triggerIdx = i;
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
        triggerReason: triggerIdx === -1 ? '' : auditLabel,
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
    gameVolumeBuckets,
    elapsedBuckets,
    requeueBuckets,
    todBuckets,
    rules: {
      bestDrawdown,
      bestMarathon,
      bestStreak,
      bestCombined,
      primaryRule,
      isPrimaryHighSignal,
      stopLossThreshold: bestStreak?.eloSaved >= 15 ? bestStreak.threshold : null,
      fatigueGameCap: bestMarathon?.kind === 'game_cap' && bestMarathon.eloSaved >= 15 ? bestMarathon.threshold : null,
      fatigueTimeCapMin: bestMarathon?.kind === 'time_cap' && bestMarathon.eloSaved >= 15 ? bestMarathon.threshold : fatigueTimeCapMin,
      fatigueTimeEvidence,
      fatigueVolumeCliff,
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
      ruleLabel: auditLabel,
      overplayedSessionCount: triggeredSessions.length,
      costlySessionCount: costlySessions.length,
      ralliedSessionCount: ralliedSessions.length,
      hitRatePct: triggeredSessions.length > 0 ? pct(costlySessions.length, triggeredSessions.length) : 0,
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

  const rules = historicalInsights?.rules || {};
  const primaryRule = rules.primaryRule || null;
  const bestDrawdown = rules.bestDrawdown?.eloSaved >= 15 ? rules.bestDrawdown : null;
  const bestMarathon = rules.bestMarathon?.eloSaved >= 15 ? rules.bestMarathon : null;
  const bestStreak = rules.bestStreak?.eloSaved >= 15 ? rules.bestStreak : null;
  const baseline = historicalInsights?.baseline || null;

  const latestSess = sessions[sessions.length - 1];
  const minsSinceLast = Math.max(0, (Date.now() - latestSess.endMs) / 60000);
  const isActiveNow = isToday && minsSinceLast <= 45;

  if (isActiveNow) {
    const items = latestSess.items;
    const gameCount = items.length;
    const elapsedMin = Math.round((latestSess.endMs - latestSess.startMs) / 60000);
    const sessElo = latestSess.netElo;

    let curLossStreak = 0;
    for (let i = items.length - 1; i >= 0; i--) {
      if (items[i].game.result === 'loss') curLossStreak++;
      else break;
    }

    const sessSummary = summarizeAnnotatedGames(items);
    const paceFasterPct =
      baseline?.avgSecPerMove && sessSummary.avgSecPerMove
        ? Math.round(((baseline.avgSecPerMove - sessSummary.avgSecPerMove) / baseline.avgSecPerMove) * 100)
        : null;

    const redReasons = [];
    const amberReasons = [];

    if (bestDrawdown && sessElo <= -bestDrawdown.threshold) {
      redReasons.push(
        `Session down ${sessElo} Elo — hit your −${bestDrawdown.threshold} Elo drawdown stop (${bestDrawdown.hitRatePct}% historical hit rate)`
      );
    }

    if (bestMarathon) {
      if (bestMarathon.kind === 'game_cap' && gameCount >= bestMarathon.threshold) {
        redReasons.push(
          `Completed ${gameCount} games in this session — hit your ${bestMarathon.threshold}-game marathon cap (${bestMarathon.hitRatePct}% hit rate)`
        );
      } else if (bestMarathon.kind === 'time_cap' && elapsedMin >= bestMarathon.threshold) {
        redReasons.push(
          `Session at ${elapsedMin}m — hit your ${bestMarathon.threshold}m duration cap (${bestMarathon.hitRatePct}% hit rate)`
        );
      } else if (bestMarathon.kind === 'game_cap' && gameCount >= Math.max(4, bestMarathon.threshold - 2)) {
        amberReasons.push(`At game ${gameCount} of your ${bestMarathon.threshold}-game session cap (${elapsedMin}m)`);
      }
    }

    const streakLimit = bestStreak?.threshold || 2;
    if (curLossStreak >= streakLimit && bestStreak && bestStreak.hitRatePct >= 55) {
      redReasons.push(
        `On a ${curLossStreak}-game loss streak (${bestStreak.hitRatePct}% of past sessions bled Elo after this)`
      );
    } else if (curLossStreak >= 2) {
      amberReasons.push(`On a ${curLossStreak}-game loss streak — take a 5–10m breather before re-queueing`);
    }

    if (paceFasterPct !== null && paceFasterPct >= 18 && curLossStreak >= 1) {
      amberReasons.push(`Playing ${paceFasterPct}% faster than your normal pace — classic tilt sign`);
    }

    let status = 'green';
    let headline = 'Sharp — Good to Keep Playing';
    let subline = `Active session: Game ${gameCount} (${latestSess.w}W–${latestSess.d}D–${latestSess.l}L · ${elapsedMin}m)`;

    if (redReasons.length > 0) {
      status = 'red';
      headline = 'Stop Signal — Wrap Up This Session';
      subline = `Active session (${gameCount} games, ${elapsedMin}m) hit your personal stop rule`;
    } else if (amberReasons.length > 0) {
      status = 'amber';
      headline = 'Caution — Take a Short Break';
      subline = `Active session (${gameCount} games, ${elapsedMin}m) approaching a fatigue or tilt threshold`;
    }

    return {
      mode: 'live',
      status,
      headline,
      subline,
      reasons: [...redReasons, ...amberReasons],
      sessionGames: items.map((x) => x.game)
    };
  }

  // Historical / Completed Day Post-Mortem using the discovered Primary Rule
  const rulePred = primaryRule?.predicate || ((x) => x.prevLossStreak >= 2);
  const ruleLabel = primaryRule?.shortLabel || '2-loss streak';

  let overplayedGames = [];
  let overplayedElo = 0;
  let overplayedSessionsCount = 0;
  let postWins = 0;
  let postDraws = 0;
  let postLosses = 0;
  const sessionNotes = [];

  sessions.forEach((sess, idx) => {
    let trigIdx = -1;
    for (let i = 0; i < sess.items.length; i++) {
      if (rulePred(sess.items[i], sess)) {
        trigIdx = i;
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
        `Session ${idx + 1}: ${verb} ${post.length} game${post.length === 1 ? '' : 's'} after ${ruleLabel} (${postSum.w}W–${postSum.d}D–${postSum.l}L${!state.settings.zenMode ? `, ${postSum.netElo >= 0 ? '+' : ''}${postSum.netElo} Elo` : ''})`
      );
    }
  });

  if (overplayedGames.length === 0) {
    return {
      mode: 'postmortem',
      status: 'green',
      headline: isToday ? 'Disciplined Day So Far' : 'Respected Your Stop Rule',
      subline: `${sessions.length} session${sessions.length === 1 ? '' : 's'} · 0 games played past your top rule (${ruleLabel})`,
      reasons: [],
      overplayedGames: [],
      overplayedElo: 0
    };
  }

  const isCostly = overplayedElo < 0 || (overplayedElo === 0 && postLosses > postWins);
  const isBounceBack = overplayedElo > 0 || (overplayedElo === 0 && postWins > postLosses);

  if (isBounceBack) {
    return {
      mode: 'postmortem',
      status: 'green',
      outcomeKind: 'rallied',
      headline: 'Strong Bounce-Back After Stop Trigger',
      subline: !state.settings.zenMode
        ? `You played on after ${ruleLabel} and turned it around: ${postWins}W–${postDraws}D–${postLosses}L (+${overplayedElo} Elo)`
        : `You played on after ${ruleLabel} and turned it around: ${postWins}W–${postDraws}D–${postLosses}L`,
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
      ? 'Tilt/Fatigue Cost You After Stop Trigger'
      : `Broke Even After Stop Trigger (${overplayedGames.length} Game${overplayedGames.length === 1 ? '' : 's'})`,
    subline: !state.settings.zenMode
      ? `${overplayedSessionsCount} of ${sessions.length} session${sessions.length === 1 ? '' : 's'} went past ${ruleLabel} · ${overplayedElo >= 0 ? '+' : ''}${overplayedElo} Elo (${postWins}W–${postDraws}D–${postLosses}L)`
      : `${overplayedSessionsCount} of ${sessions.length} session${sessions.length === 1 ? '' : 's'} went past ${ruleLabel} (${postWins}W–${postDraws}D–${postLosses}L)`,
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
          Need at least 6 live games in the current filter window to detect your personal stop-loss and marathon fatigue cliffs. Try widening the Date Range filter above.
        </p>
      </div>
    `;
    refreshIcons();
    return;
  }

  const zen = Boolean(state.settings.zenMode);
  const {
    rules,
    profile,
    counterfactuals,
    auditedSessions,
    auditSummary,
    lossStreakBuckets,
    gameVolumeBuckets
  } = ins;

  const leakBadges = {
    tilt: { label: 'Primary Leak: Tilt', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/35' },
    fatigue: { label: 'Primary Leak: Marathon Fatigue', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35' },
    both: { label: 'Tilt + Marathon Fatigue', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/35' },
    balanced: { label: 'Well-Disciplined', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35' },
    insufficient: { label: 'Building Baseline', cls: 'bg-slate-800 text-slate-300 border-slate-700' }
  };
  const badge = leakBadges[profile.primaryLeak] || leakBadges.balanced;

  // Top 3 Auto-Discovered Rule Cards
  const pr = rules.primaryRule;
  const topRuleVal =
    pr && pr.eloSaved > 0
      ? pr.title
      : 'No costly stop trigger';
  const topRuleSub =
    pr && pr.sessionsTriggered > 0
      ? `${!zen ? `${formatSignedElo(pr.eloSaved)} Elo saved · ` : ''}${pr.hitRatePct}% hit rate (${pr.costlySessions}/${pr.sessionsTriggered} sess)`
      : `Across ${ins.totalSessions} sessions`;

  const dd = rules.bestDrawdown;
  const ddVal =
    dd && dd.eloSaved > 0
      ? `Stop at −${dd.threshold} Elo`
      : 'No drawdown cliff';
  const ddSub =
    dd && dd.sessionsTriggered > 0
      ? `${!zen ? `${formatSignedElo(dd.eloSaved)} Elo saved · ` : ''}${dd.hitRatePct}% hit rate (${dd.costlySessions}/${dd.sessionsTriggered} sess)`
      : 'No deep session drawdowns';

  const mc = rules.bestMarathon;
  const mcVal =
    mc && mc.eloSaved > 0
      ? mc.kind === 'game_cap'
        ? `Cap at ${mc.threshold} games`
        : `Cap at ${mc.threshold} min`
      : 'Stamina holds up';
  const mcSub =
    mc && mc.sessionsTriggered > 0
      ? `${!zen ? `${formatSignedElo(mc.eloSaved)} Elo saved · ` : ''}${mc.hitRatePct}% hit rate (${mc.costlySessions}/${mc.sessionsTriggered} sess)`
      : `Across ${ins.totalSessions} sessions`;

  // Session Volume Fatigue Bars (1-4, 5-8, 9-12, 13+)
  const volumeHtml = gameVolumeBuckets
    .map((b, i) => {
      const barColor =
        b.n === 0
          ? 'bg-slate-700'
          : b.winPct >= 52
            ? 'bg-emerald-500'
            : b.winPct >= 46
              ? 'bg-sky-500'
              : 'bg-rose-500';
      return `
        <button type="button" data-stop-vol-idx="${i}" class="w-full text-left rounded-lg bg-board-950/70 hover:bg-slate-800/80 border border-slate-800/90 px-3 py-2 transition cursor-pointer">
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

  // Tilt vs Fatigue diagnostic notes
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
    diagNotes.push(`Timeout losses rise <strong class="text-amber-300">+${profile.lateTimeoutDelta}%</strong> in 9+ game / 90m+ marathons.`);
  }
  if (rules.curfewSlot) {
    diagNotes.push(`Weakest clock window: <strong class="text-amber-300">${escapeHtml(rules.curfewSlot.label)}</strong> (${rules.curfewSlot.winPct}% win across ${rules.curfewSlot.n} games).`);
  }

  // Auto-Ranked Counterfactual Cards (with Hit Rate!)
  const cfHtml = counterfactuals
    .map((cf, i) => {
      const savedPositive = cf.eloSaved > 0;
      const isStrong = cf.eloSaved >= 15 && cf.hitRatePct >= 55;
      const eloCls = savedPositive ? 'text-emerald-400' : cf.eloSaved < 0 ? 'text-rose-400' : 'text-slate-400';
      const eloLabel = zen
        ? `${cf.gamesAvoided} games`
        : cf.gamesAvoided === 0
          ? 'Never hit'
          : `${cf.eloSaved > 0 ? '+' : ''}${cf.eloSaved} Elo`;
      const hitBadgeCls =
        cf.sessionsTriggered === 0
          ? 'text-slate-500'
          : cf.hitRatePct >= 65
            ? 'text-emerald-300'
            : cf.hitRatePct >= 50
              ? 'text-amber-300'
              : 'text-slate-400';

      return `
        <button type="button" data-stop-cf-idx="${i}" class="rounded-xl bg-board-950/75 hover:bg-slate-800/80 border ${isStrong ? 'border-emerald-500/35' : 'border-slate-800'} hover:border-slate-600 p-3 text-left transition cursor-pointer flex flex-col justify-between gap-2">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded ${isStrong ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-800 text-slate-300'}">${escapeHtml(cf.tag)}</span>
            <span class="text-[10px] font-medium ${hitBadgeCls}">${cf.sessionsTriggered ? `${cf.hitRatePct}% hit (${cf.costlySessions}/${cf.sessionsTriggered})` : '0 sess'}</span>
          </div>
          <div class="text-xs font-semibold text-white leading-snug">${escapeHtml(cf.title)}</div>
          <div class="pt-1 border-t border-slate-800/80 flex items-baseline justify-between gap-2">
            <span class="text-base font-bold ${eloCls}">${eloLabel}</span>
            <span class="text-[11px] text-slate-400">${cf.gamesAvoided ? `${cf.w}W–${cf.d}D–${cf.l}L (${cf.winPct}%)` : '—'}</span>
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
            <span>When to Stop — Personal Tilt &amp; Marathon Fatigue Rules</span>
          </h3>
          <p class="text-xs text-slate-400 mt-0.5">
            Auto-ranked by Elo saved &amp; hit rate across your active filters · ${ins.totalSessions} sessions (${ins.totalLiveGames} live games)
          </p>
        </div>
        <span class="px-2.5 py-1 rounded-full text-[11px] font-semibold border ${badge.cls}">${escapeHtml(badge.label)}</span>
      </div>

      <!-- 3 Auto-Discovered Rule Cards -->
      <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div class="rounded-xl bg-board-950/75 border ${rules.isPrimaryHighSignal ? 'border-emerald-500/40' : 'border-slate-800'} p-3.5">
          <div class="text-[11px] uppercase tracking-wider text-emerald-400 font-semibold mb-1">#1 Recommended Stop Rule</div>
          <div class="text-base sm:text-lg font-bold text-white leading-snug">${escapeHtml(topRuleVal)}</div>
          <div class="text-[11px] text-slate-400 mt-1">${escapeHtml(topRuleSub)}</div>
        </div>
        <div class="rounded-xl bg-board-950/75 border border-slate-800 p-3.5">
          <div class="text-[11px] uppercase tracking-wider text-rose-400 font-semibold mb-1">Best Drawdown Stop</div>
          <div class="text-base sm:text-lg font-bold text-white leading-snug">${escapeHtml(ddVal)}</div>
          <div class="text-[11px] text-slate-400 mt-1">${escapeHtml(ddSub)}</div>
        </div>
        <div class="rounded-xl bg-board-950/75 border border-slate-800 p-3.5">
          <div class="text-[11px] uppercase tracking-wider text-amber-400 font-semibold mb-1">Best Marathon Cap</div>
          <div class="text-base sm:text-lg font-bold text-white leading-snug">${escapeHtml(mcVal)}</div>
          <div class="text-[11px] text-slate-400 mt-1">${escapeHtml(mcSub)}</div>
        </div>
      </div>

      ${
        diagNotes.length > 0
          ? `<div class="rounded-xl bg-board-950/60 border border-slate-800/80 px-3.5 py-2.5 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-slate-300">
              ${diagNotes.map((n) => `<span class="inline-flex items-center gap-1.5"><span class="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0"></span><span>${n}</span></span>`).join('')}
            </div>`
          : ''
      }

      <!-- Session Volume Fatigue (1-4, 5-8, 9-12, 13+) + Loss-Streak Cliff Side-by-Side -->
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div class="space-y-2">
          <div class="flex items-center justify-between">
            <h4 class="text-xs font-semibold uppercase tracking-wider text-slate-400">Session Fatigue by Volume (Games 1–13+)</h4>
            <span class="text-[11px] text-slate-500">Click any tier to inspect</span>
          </div>
          <div class="space-y-1.5">${volumeHtml}</div>
        </div>
        <div class="space-y-2">
          <div class="flex items-center justify-between">
            <h4 class="text-xs font-semibold uppercase tracking-wider text-slate-400">Performance by Session Loss Streak</h4>
            <span class="text-[11px] text-slate-500">Click any row to inspect</span>
          </div>
          <div class="space-y-1.5">${lossStreakHtml}</div>
        </div>
      </div>

      <!-- Auto-Ranked Counterfactual Simulator -->
      <div class="space-y-2.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 class="text-xs font-semibold uppercase tracking-wider text-emerald-400">What If You Had Stopped? (Ranked by Elo Saved &amp; Hit Rate)</h4>
            <p class="text-[11px] text-slate-400">Hit rate = % of triggered sessions where stopping actually saved Elo · Click any rule to inspect skipped games</p>
          </div>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">${cfHtml}</div>
      </div>

      <!-- Historical Session Audit Table -->
      <div class="space-y-2.5 pt-2 border-t border-slate-800/80">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 class="text-xs font-semibold uppercase tracking-wider text-slate-300">Historical Session Audit — Using "${escapeHtml(auditSummary.ruleLabel)}" (Recent ${shownSessions.length} of ${auditedSessions.length})</h4>
            <p class="text-[11px] text-slate-400">
              ${auditSummary.costlySessionCount} costly overplay${auditSummary.costlySessionCount === 1 ? '' : 's'} · ${auditSummary.ralliedSessionCount} bounce-back${auditSummary.ralliedSessionCount === 1 ? '' : 's'} (${auditSummary.hitRatePct}% hit rate · ${auditSummary.overplayedGameCount} post-trigger games${!zen && auditSummary.overplayedGameCount > 0 ? `, ${formatSignedElo(auditSummary.overplayedElo)} Elo net` : ''})
            </p>
          </div>
          ${
            auditSummary.overplayedGameCount > 0
              ? `<button type="button" id="stop-inspect-overplayed-btn" class="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 transition cursor-pointer">
                  Inspect ${auditSummary.overplayedGameCount} Post-Trigger Games ↗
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
  root.querySelectorAll('[data-stop-vol-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const b = gameVolumeBuckets[Number(btn.getAttribute('data-stop-vol-idx'))];
      if (b && b.games.length > 0) openDrilldown(`Session Volume: ${b.label}`, b.games, 'all');
    });
  });

  root.querySelectorAll('[data-stop-streak-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const b = lossStreakBuckets[Number(btn.getAttribute('data-stop-streak-idx'))];
      if (b && b.games.length > 0) openDrilldown(`Session State: ${b.label}`, b.games, 'all');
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
      openDrilldown(`Post-Trigger Games (${auditSummary.ruleLabel})`, auditSummary.allOverplayedGames, 'all');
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
